// Prompt 7.4 GET /admin/status and Prompt 9 POST /admin/fault, behind a GitHub sign-in limited to
// ALLOWED_GITHUB_LOGIN. Uses the same GitHub OAuth App; /callback/admin must be registered on it as a
// second exact callback URL next to /callback (docs/SETUP.md). Session = HMAC-signed cookie (COOKIE_ENCRYPTION_KEY), 12 h.
// Dev-only POST /admin/dev/acquire lives here too: behind the same sign-in, and only when DEV_ROUTES="1".
import { Hono } from "hono";
import { getUpstreamAuthorizeUrl, fetchUpstreamAuthToken } from "./utils";
import { selectAndCreate } from "./selector";
import { acquireGpu } from "./mcp";
import { PendingCmdBusy, armFault } from "./faults";
import { now, randomId } from "./db";
import { report, timers } from "./usage";
import { usagePage } from "./usage-page";
import { timersPage } from "./timers-page";

type Ctx = { Bindings: Env };
export const adminApp = new Hono<Ctx>();

const COOKIE = "vf_admin";
const enc = new TextEncoder();

async function hmac(key: string, msg: string) {
	const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
	const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
	return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sessionLogin(c: { req: { header: (n: string) => string | undefined }; env: Env }) {
	const m = /(?:^|;\s*)vf_admin=([^;]+)/.exec(c.req.header("Cookie") ?? "");
	if (!m) return null;
	const [login, exp, sig] = decodeURIComponent(m[1]).split("|");
	if (!login || Number(exp) < now() || sig !== (await hmac(c.env.COOKIE_ENCRYPTION_KEY, `${login}|${exp}`))) return null;
	return login === c.env.ALLOWED_GITHUB_LOGIN ? login : null;
}

adminApp.get("/admin/login", (c) => {
	const state = randomId("s_");
	return new Response(null, {
		status: 302,
		headers: {
			Location: getUpstreamAuthorizeUrl({
				upstream_url: "https://github.com/login/oauth/authorize",
				client_id: c.env.GITHUB_CLIENT_ID,
				redirect_uri: new URL("/callback/admin", c.req.url).href,
				scope: "read:user",
				state,
			}),
			"Set-Cookie": `vf_admin_state=${state}; Path=/callback/admin; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
		},
	});
});

adminApp.get("/callback/admin", async (c) => {
	const state = /(?:^|;\s*)vf_admin_state=([^;]+)/.exec(c.req.header("Cookie") ?? "")?.[1];
	if (!state || state !== c.req.query("state")) return c.text("bad state", 400);
	const [token, err] = await fetchUpstreamAuthToken({
		upstream_url: "https://github.com/login/oauth/access_token",
		client_id: c.env.GITHUB_CLIENT_ID,
		client_secret: c.env.GITHUB_CLIENT_SECRET,
		code: c.req.query("code"),
		redirect_uri: new URL("/callback/admin", c.req.url).href,
	});
	if (err) return err;
	const user = (await (await fetch("https://api.github.com/user", { headers: { Authorization: `Bearer ${token}`, "User-Agent": "video-factory" } })).json()) as { login?: string };
	if (user.login !== c.env.ALLOWED_GITHUB_LOGIN) return c.text("forbidden", 403);
	const exp = now() + 12 * 3600_000;
	const value = encodeURIComponent(`${user.login}|${exp}|${await hmac(c.env.COOKIE_ENCRYPTION_KEY, `${user.login}|${exp}`)}`);
	return new Response(null, {
		status: 302,
		headers: { Location: "/admin/status", "Set-Cookie": `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=43200` },
	});
});

adminApp.use("/admin/*", async (c, next) => {
	if (c.req.path === "/admin/login" || c.req.path === "/admin/usage" || c.req.path.startsWith("/admin/usage/")) return next(); // usage: own password (below)
	if (!(await sessionLogin(c))) return c.redirect("/admin/login");
	await next();
});

adminApp.get("/admin/status", async (c) => {
	const db = c.env.DB;
	const jobs = (await db.prepare("SELECT id, state, title, style, gpu_label, pct, cost_usd, created_at FROM jobs WHERE state NOT IN ('done','failed','cancelled') OR created_at > ? ORDER BY created_at DESC LIMIT 100").bind(now() - 86400_000).all()).results;
	const pods = (await db.prepare("SELECT id, job_id, gpu_type_id, data_center_id, cost_per_hr, created_at, last_heartbeat_at FROM pods WHERE deleted_at IS NULL").all()).results;
	const dayStart = new Date().setUTCHours(0, 0, 0, 0);
	const spend = await db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS usd FROM jobs WHERE created_at >= ?").bind(dayStart).first<{ usd: number }>();
	const table = (rows: Record<string, unknown>[]) =>
		rows.length
			? `<table><tr>${Object.keys(rows[0]).map((k) => `<th>${esc(k)}</th>`).join("")}</tr>${rows.map((r) => `<tr>${Object.values(r).map((v) => `<td>${esc(fmt(v))}</td>`).join("")}</tr>`).join("")}</table>`
			: "<p>none</p>";
	return c.html(`<!doctype html><meta charset=utf-8><meta http-equiv=refresh content=15><title>Video Factory status</title>
<style>body{font:14px system-ui;margin:24px}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px;text-align:left}</style>
<h1>Video Factory</h1><p>Spend today (UTC): <b>$${(spend?.usd ?? 0).toFixed(2)}</b></p>
<h2>Live pods (${pods.length})</h2>${table(pods)}<h2>Jobs (live + last 24 h)</h2>${table(jobs)}`);
});

// Who made what (owner, 2026-12-05): every video and pod step each person started, with its brief, and their Kie.ai
// generations by project folder. Live from D1 on every load (reloads itself every 5 min); ?days=N, ?steps=0 hides pod steps.
// The usage dashboard has its own password (owner, 2026-12-05), not the GitHub sign-in. Worker secret
// USAGE_PASSWORD_HASH = "pbkdf2$<iterations>$<salt hex>$<sha256 hex>" (docs/SYNC.md "VAs"); the session is a signed
// cookie for /admin/usage only (30 days) that a new password invalidates.
const USAGE_COOKIE = "vf_usage";
const pwHash = (e: Env) => String((e as unknown as Record<string, string | undefined>).USAGE_PASSWORD_HASH ?? "");
async function pbkdf2(password: string, saltHex: string, iter: number) {
	const k = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
	const salt = new Uint8Array(saltHex.match(/../g)!.map((h) => parseInt(h, 16)));
	const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, k, 256);
	return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function passwordOk(e: Env, password: string) {
	const [kind, iter, salt, want] = pwHash(e).split("$");
	if (kind !== "pbkdf2" || !want || !password) return false;
	const got = await pbkdf2(password, salt, Number(iter));
	let d = got.length ^ want.length;
	for (let i = 0; i < Math.min(got.length, want.length); i++) d |= got.charCodeAt(i) ^ want.charCodeAt(i);
	return d === 0;
}
async function usageSession(c: { req: { header: (n: string) => string | undefined }; env: Env }) {
	const m = new RegExp(`(?:^|;\\s*)${USAGE_COOKIE}=([^;]+)`).exec(c.req.header("Cookie") ?? "");
	if (!m || !pwHash(c.env)) return false;
	const [exp, sig] = decodeURIComponent(m[1]).split("|");
	return Number(exp) > now() && sig === (await hmac(c.env.COOKIE_ENCRYPTION_KEY, `usage|${exp}|${pwHash(c.env)}`));
}
const loginPage = (msg = "", next = "/admin/usage") => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Who made what - sign in</title>
<style>body{font:15px system-ui,sans-serif;background:#f6f7f9;display:grid;place-items:center;min-height:100vh;margin:0}form{background:#fff;border:1px solid #dfe3e8;border-radius:10px;padding:24px;width:300px}
h1{font-size:18px;margin:0 0 14px}input{width:100%;box-sizing:border-box;padding:9px 10px;font:inherit;border:1px solid #c5cbd3;border-radius:6px;margin-bottom:12px}button{width:100%;padding:9px;font:inherit;font-weight:600;border:0;border-radius:6px;background:#1b1f24;color:#fff;cursor:pointer}.err{color:#b3261e;font-size:13px;margin:-4px 0 10px}</style>
<form method=post action="/admin/usage/login"><h1>Who made what</h1>${msg ? `<div class=err>${esc(msg)}</div>` : ""}<input type=hidden name=next value="${esc(next)}"><input type=password name=password placeholder=Password autofocus required autocomplete=current-password><button>Open dashboard</button></form>`;

adminApp.post("/admin/usage/login", async (c) => {
	if (!pwHash(c.env)) return c.html(loginPage("No dashboard password is set yet."), 503);
	const form = await c.req.parseBody();
	if (!(await passwordOk(c.env, String(form.password ?? "")))) {
		await new Promise((r) => setTimeout(r, 800)); // slows guessing
		return c.html(loginPage("Wrong password.", String(form.next ?? "")), 401);
	}
	const exp = now() + 30 * 86400_000;
	const v = `${exp}|${await hmac(c.env.COOKIE_ENCRYPTION_KEY, `usage|${exp}|${pwHash(c.env)}`)}`;
	return new Response(null, { status: 303, headers: { Location: String(form.next) === "/admin/usage/timers" ? "/admin/usage/timers" : "/admin/usage", "Set-Cookie": `${USAGE_COOKIE}=${encodeURIComponent(v)}; Path=/admin/usage; HttpOnly; Secure; SameSite=Strict; Max-Age=${30 * 86400}` } });
});

adminApp.get("/admin/usage/logout", () => new Response(null, { status: 303, headers: { Location: "/admin/usage", "Set-Cookie": `${USAGE_COOKIE}=; Path=/admin/usage; HttpOnly; Secure; SameSite=Strict; Max-Age=0` } }));

adminApp.get("/admin/usage", async (c) => {
	if (!(await usageSession(c))) return c.html(loginPage(), 401);
	const days = [1, 7, 30, 90].includes(Number(c.req.query("days"))) ? Number(c.req.query("days")) : 7;
	return c.html(usagePage(await report(c.env.DB, days, String((c.env as unknown as Record<string, string | undefined>).OWNER_NAME ?? "Owner")), days));
});

// Live video timers: the page polls the JSON every 30 s (src/timers-page.ts).
const tDays = (q?: string) => ([7, 30, 90].includes(Number(q)) ? Number(q) : 30);
adminApp.get("/admin/usage/timers", async (c) => {
	if (!(await usageSession(c))) return c.html(loginPage("", "/admin/usage/timers"), 401);
	return c.html(timersPage(tDays(c.req.query("days"))));
});
adminApp.get("/admin/usage/timers.json", async (c) => {
	if (!(await usageSession(c))) return c.json({ error: "sign in" }, 401);
	return c.json(await timers(c.env.DB, tDays(c.req.query("days")), String((c.env as unknown as Record<string, string | undefined>).OWNER_NAME ?? "Owner")), 200, { "Cache-Control": "no-store" });
});

adminApp.post("/admin/fault", async (c) => {
	if (String(c.env.FAULTS_ENABLED) !== "1") return c.json({ error: "FAULTS_ENABLED is not 1" }, 403);
	const { job_id, fault } = await c.req.json<{ job_id: string; fault: string }>();
	try {
		return c.json({ ok: await armFault(c.env, job_id, fault) });
	} catch (e) {
		return c.json({ error: String((e as Error).message) }, e instanceof PendingCmdBusy ? 409 : 400);
	}
});

adminApp.get("/admin/pods", async (c) => {
	const rows = (await c.env.DB.prepare("SELECT id, job_id, created_at FROM pods WHERE deleted_at IS NULL").all()).results;
	return c.json(rows);
});

adminApp.get("/admin/job/:job", async (c) => c.json(await c.env.DB.prepare("SELECT id, state, error_json, drive_link, cost_usd, attempts FROM jobs WHERE id = ?").bind(c.req.param("job")).first()));

adminApp.get("/admin/events/:job", async (c) => {
	const rows = (await c.env.DB.prepare("SELECT ts, kind, data_json FROM events WHERE job_id = ? ORDER BY id").bind(c.req.param("job")).all()).results;
	return c.json(rows);
});

/** Dev only (Prompt 3b / 4b): rent a pod with the dummy CUDA image (deleted after 60 s) or RENDERER_IMAGE. */
adminApp.post("/admin/dev/acquire", async (c) => {
	if (String(c.env.DEV_ROUTES) !== "1") return c.notFound();
	const { image } = await c.req.json<{ image?: "dummy" | "renderer" }>().catch(() => ({ image: undefined }));
	const mode = image === "renderer" ? "renderer" : "dummy";
	const { job_id } = await acquireGpu(c.env, c.env.DB, { style: "explainer", title: `dev ${mode}`, voiceover: { text: "dev" }, chat_key: randomId("dev-") }, { dev_mode: mode });
	const result = await selectAndCreate(c.env, c.env.DB, job_id);
	const events = (await c.env.DB.prepare("SELECT ts, kind, data_json FROM events WHERE job_id = ? ORDER BY id").bind(job_id).all()).results;
	return c.json({ job_id, result, events });
});

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const fmt = (v: unknown) => (typeof v === "number" && v > 1e12 ? new Date(v).toISOString().replace("T", " ").slice(0, 19) : String(v ?? ""));
