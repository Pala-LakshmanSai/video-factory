// Worker entry (src/index.ts): path routing, the OAuth gate on /mcp (401 + RFC 9728 metadata), and the full
// GitHub OAuth dance (register -> authorize -> consent -> GitHub callback -> token) ending in an MCP call.
import { env as stubEnv } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createKey, revokeKey } from "../src/access";
import { json, makeEnv, mockFetch } from "./helpers";

const ORIGIN = "https://cp.test";
const ctx = { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
let worker: typeof import("../src/index").default;
let e: Env;
let ghLogin = "me";

beforeAll(async () => {
	// index.ts reads env.MCP_RESOURCE at import time (resourceMetadata), so set the stub env first.
	Object.assign(stubEnv, makeEnv());
	worker = (await import("../src/index")).default;
});
beforeEach(() => {
	e = { ...makeEnv(), OAUTH_KV: memKv() } as Env;
	Object.assign(stubEnv, e); // github-handler reads secrets from the cloudflare:workers env
	ghLogin = "me";
	mockFetch(
		(u) => (u === "https://github.com/login/oauth/access_token" ? new Response("access_token=gho_x&token_type=bearer", { headers: { "Content-Type": "application/x-www-form-urlencoded" } }) : undefined),
		(u) => (u === "https://api.github.com/user" ? json({ login: ghLogin, name: "Me", email: null }) : undefined),
		(u) => (u === "https://api.github.com/user/emails" ? json([{ email: "Friend@Example.com", verified: true }, { email: "x@unverified.test", verified: false }]) : undefined),
	);
});

/** KV over a Map with the bits OAuthProvider uses (get type:"json", list by prefix). */
function memKv() {
	const m = new Map<string, string>();
	return {
		get: async (k: string, o?: { type?: string } | string) => {
			const v = m.get(k) ?? null;
			return v !== null && (o === "json" || (typeof o === "object" && o?.type === "json")) ? JSON.parse(v) : v;
		},
		put: async (k: string, v: string) => void m.set(k, v),
		delete: async (k: string) => void m.delete(k),
		list: async ({ prefix = "" }: { prefix?: string } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
	} as unknown as KVNamespace;
}

const req = (path: string, init: RequestInit = {}) => worker.fetch(new Request(ORIGIN + path, init), e, ctx);

describe("connector allow-list (MCP_USERS)", () => {
	it("lets in listed logins and verified emails, nobody else", async () => {
		ghLogin = "friend";
		expect((await oauthDance()).cb.status).toBe(403);
		for (const list of ["Friend", "someone, friend@example.com"]) {
			(e as unknown as Record<string, string>).MCP_USERS = list;
			expect((await oauthDance()).cb.status).toBe(302);
		}
		(e as unknown as Record<string, string>).MCP_USERS = "x@unverified.test";
		expect((await oauthDance()).cb.status).toBe(403);
	});
});

describe("routing", () => {
	it("a personal install link fills the key placeholder; a bad key is ignored", async () => {
		await e.DB.prepare("INSERT INTO docs (name, body, sha, updated_at) VALUES ('install.sh', 'VF_KEY_FROM_LINK=\"\"\nmain', 'x', 1)").run();
		await e.DB.prepare("INSERT INTO docs (name, body, sha, updated_at) VALUES ('install.ps1', '$VfKeyFromLink = \"\"', 'y', 1)").run();
		const k = "vfk_" + "A1".repeat(16);
		expect(await (await req(`/install?key=${k}`)).text()).toBe(`VF_KEY_FROM_LINK="${k}"\nmain`);
		expect(await (await req(`/install.ps1?key=${k}`)).text()).toBe(`$VfKeyFromLink = "${k}"`);
		expect(await (await req(`/install?key=$(rm%20-rf)`)).text()).toBe('VF_KEY_FROM_LINK=""\nmain');
	});

	it("/mcp accepts an access key as a Bearer header (Claude Code on a team PC)", async () => {
		const made = await createKey(e.DB, "Sam");
		const key = (made as { key: string }).key;
		const init = { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }) };
		expect((await req("/mcp", init)).status).toBe(200);
		await revokeKey(e.DB, "Sam");
		expect((await req("/mcp", init)).status).toBe(401);
	});

	it("GET /install serves the published setup script without auth", async () => {
		expect((await req("/install")).status).toBe(503);
		await e.DB.prepare("INSERT INTO docs (name, body, sha, updated_at) VALUES ('install.sh', '#!/bin/bash\necho hi', 'x', 1)").run();
		const r = await req("/install");
		expect(r.status).toBe(200);
		expect(await r.text()).toBe("#!/bin/bash\necho hi");
	});
	it("GET /team serves the published team guide as HTML without auth", async () => {
		expect((await req("/team")).status).toBe(503);
		await e.DB.prepare("INSERT INTO docs (name, body, sha, updated_at) VALUES ('team-setup.html', '<h1>Guide</h1>', 'x', 1)").run();
		const r = await req("/team");
		expect(r.status).toBe(200);
		expect(r.headers.get("Content-Type")).toContain("text/html");
		expect(await r.text()).toBe("<h1>Guide</h1>");
	});
	it("/agent/* goes to the agent API (job token, not OAuth)", async () => {
		const r = await req("/agent/j1/spec");
		expect(r.status).toBe(401);
		expect(await r.json()).toEqual({ error: "unauthorized" });
	});

	it("/admin*, /callback/admin and /dev/* go to the admin app", async () => {
		for (const p of ["/admin", "/admin/status", "/admin/pods"]) {
			const r = await req(p);
			expect([p, r.status, r.headers.get("location")]).toEqual([p, 302, "/admin/login"]);
		}
		const login = await req("/admin/login");
		expect(login.headers.get("location")).toMatch(/^https:\/\/github\.com\/login\/oauth\/authorize\?.*redirect_uri=https%3A%2F%2Fcp\.test%2Fcallback%2Fadmin/);
		expect(await (await req("/callback/admin?code=c&state=s")).text()).toBe("bad state");
		e = { ...e, DEV_ROUTES: "0" } as Env;
		expect((await req("/dev/acquire", { method: "POST" })).status).not.toBe(200); // old unauthenticated path is gone
		const dev = await req("/admin/dev/acquire", { method: "POST" });
		expect(dev.status).toBe(302); // dev route sits behind the GitHub admin sign-in
		expect(dev.headers.get("location")).toContain("/admin/login");
	});

	it("/admin/usage: its own password (not GitHub), then shows who made what, escaped", async () => {
		// "pw-test" with salt 00..0f, 1000 iterations
		const salt = "000102030405060708090a0b0c0d0e0f";
		const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("pw-test"), "PBKDF2", false, ["deriveBits"]);
		const h = [...new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array([...Array(16).keys()]), iterations: 1000 }, k, 256))].map((b) => b.toString(16).padStart(2, "0")).join("");
		e = { ...e, USAGE_PASSWORD_HASH: `pbkdf2$1000$${salt}$${h}` } as Env;
		const page = await req("/admin/usage");
		expect([page.status, await page.text()]).toEqual([401, expect.stringContaining("type=password")]); // no GitHub redirect
		const form = (pw: string) => req("/admin/usage/login", { method: "POST", body: new URLSearchParams({ password: pw }) });
		expect((await form("wrong")).status).toBe(401);
		const ok = await form("pw-test");
		expect(ok.status).toBe(303);
		const cookie = ok.headers.get("set-cookie")!.split(";")[0];
		expect(ok.headers.get("set-cookie")).toMatch(/Path=\/admin\/usage; HttpOnly; Secure; SameSite=Strict/);
		expect((await req("/admin/status", { headers: { Cookie: cookie } })).status).toBe(302); // the password opens only this page
		await createKey(e.DB, "Va", "read");
		await e.DB.prepare("INSERT INTO jobs (id, chat_key, state, title, style, voiceover_json, ttl_min, created_by, brief, cost_usd, created_at, updated_at) VALUES ('j_u1', 'u1', 'done', 'Titanic <b>', 'footage', '{}', 60, 'key:Va', 'Why the ship sank', 0.42, ?, ?)").bind(Date.now(), Date.now()).run();
		await e.DB.prepare("INSERT INTO kie_calls (at, by, path, model, project, status) VALUES (?, 'key:Va', 'api/v1/jobs/createTask', 'nano-banana', 'jobs/titanic', 200)").bind(Date.now()).run();
		const html = await (await req("/admin/usage", { headers: { Cookie: cookie } })).text();
		for (const x of ['"key:Va"', '"role":"va"', "Titanic \\u003cb>", "Why the ship sank", "0.42", '"folder":"titanic"', "nano-banana"]) expect(html).toContain(x);
		expect(html).not.toContain("Titanic <b>"); // data is embedded as JSON with < escaped
	});

	it("everything else goes to the OAuth provider / GitHub handler", async () => {
		const meta = await req("/.well-known/oauth-authorization-server");
		expect(meta.status).toBe(200);
		expect(await meta.json()).toMatchObject({ issuer: ORIGIN, authorization_endpoint: `${ORIGIN}/authorize`, token_endpoint: `${ORIGIN}/token`, registration_endpoint: `${ORIGIN}/register` });
		expect((await req("/nope")).status).toBe(404);
	});
});

describe("/mcp OAuth gate", () => {
	it("no token: 401 with a Bearer challenge pointing at the protected-resource metadata", async () => {
		const r = await req("/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
		expect(r.status).toBe(401);
		const www = r.headers.get("www-authenticate")!;
		expect(www).toMatch(/^Bearer /);
		const url = /resource_metadata="([^"]+)"/.exec(www)![1];
		expect(url).toBe(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`);
		const prm = await req(new URL(url).pathname);
		expect(prm.status).toBe(200);
		expect(await prm.json()).toMatchObject({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN] });
	});

	it("a made-up token: 401 invalid_token", async () => {
		const r = await req("/mcp", { method: "POST", headers: { Authorization: "Bearer a:b:c" }, body: "{}" });
		expect(r.status).toBe(401);
		expect(r.headers.get("www-authenticate")).toMatch(/invalid_token/);
	});
});

/** Minimal browser cookie jar. */
const jar = new Map<string, string>();
const keep = (r: Response) => {
	for (const c of r.headers.getSetCookie()) {
		const [kv] = c.split(";");
		const i = kv.indexOf("=");
		jar.set(kv.slice(0, i), kv.slice(i + 1));
	}
	return r;
};
const cookie = () => [...jar].filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join("; ");

/** Register a client and open the consent dialog; field(n) reads a hidden form value from it. */
async function startAuth() {
	jar.clear();
	const redirect_uri = "https://claude.ai/api/mcp/auth_callback";
	const reg = await req("/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ redirect_uris: [redirect_uri], token_endpoint_auth_method: "none", client_name: "Claude" }) });
	expect(reg.status).toBe(201);
	const { client_id } = (await reg.json()) as { client_id: string };

	const verifier = "v".repeat(50);
	const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
	const q = new URLSearchParams({ response_type: "code", client_id, redirect_uri, code_challenge: challenge, code_challenge_method: "S256", state: "claude-state", resource: `${ORIGIN}/mcp` });
	const dialog = keep(await req(`/authorize?${q}`));
	expect(dialog.status).toBe(200);
	const html = await dialog.text();
	const field = (n: string) => new RegExp(`name="${n}" value="([^"]+)"`).exec(html)![1];
	return { html, field, client_id, redirect_uri, verifier };
}

async function oauthDance() {
	const { field, client_id, redirect_uri, verifier } = await startAuth();
	const consent = keep(await req("/authorize", { method: "POST", headers: { Cookie: cookie() }, body: new URLSearchParams({ state: field("state"), csrf_token: field("csrf_token") }) }));
	expect(consent.status).toBe(302);
	const gh = new URL(consent.headers.get("location")!);
	expect(gh.origin + gh.pathname).toBe("https://github.com/login/oauth/authorize");

	const cb = keep(await req(`/callback?code=ghcode&state=${gh.searchParams.get("state")}`, { headers: { Cookie: cookie() } }));
	return { cb, consent, client_id, redirect_uri, verifier };
}

describe("GitHub OAuth flow", () => {
	it("the allowed login gets a token that opens /mcp; the consent remembers the client", async () => {
		const { cb, consent, client_id, redirect_uri, verifier } = await oauthDance();
		// Both cookies must survive (the approved-client one was lost to Object.fromEntries(headers)).
		expect(consent.headers.getSetCookie().map((c) => c.split("=")[0]).sort()).toEqual(["__Host-APPROVED_CLIENTS", "__Host-CONSENTED_STATE"]);
		expect(cb.status).toBe(302);
		const back = new URL(cb.headers.get("location")!);
		expect(back.origin + back.pathname).toBe(redirect_uri);
		expect(back.searchParams.get("state")).toBe("claude-state");

		const tok = await req("/token", {
			method: "POST",
			body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri, client_id, code_verifier: verifier, resource: `${ORIGIN}/mcp` }),
		});
		expect(tok.status).toBe(200);
		const { access_token } = (await tok.json()) as { access_token: string };

		const mcp = await req("/mcp", {
			method: "POST",
			headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "c", version: "1" } } }),
		});
		expect(mcp.status).toBe(200);
		expect(await mcp.text()).toContain('"serverInfo":{"name":"Video Factory"');

		// Remembered consent: the next /authorize from this client skips the dialog and goes straight to GitHub.
		const q = new URLSearchParams({ response_type: "code", client_id, redirect_uri, code_challenge: "x".repeat(43), code_challenge_method: "S256", state: "s2" });
		const again = await req(`/authorize?${q}`, { headers: { Cookie: cookie() } });
		expect(again.status).toBe(302);
		expect(again.headers.get("location")).toMatch(/^https:\/\/github\.com\/login\/oauth\/authorize/);
	});

	it("any other GitHub login is refused before a token is issued", async () => {
		ghLogin = "mallory";
		const { cb } = await oauthDance();
		expect(cb.status).toBe(403);
		expect(await cb.text()).toBe("GitHub user mallory is not allowed");
	});
});

/** Code from the client's redirect -> token -> MCP initialize; returns the /mcp status. */
async function tokenAndMcp(location: string, client_id: string, redirect_uri: string, verifier: string) {
	const back = new URL(location);
	expect(back.origin + back.pathname).toBe(redirect_uri);
	expect(back.searchParams.get("state")).toBe("claude-state");
	const tok = await req("/token", {
		method: "POST",
		body: new URLSearchParams({ grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri, client_id, code_verifier: verifier, resource: `${ORIGIN}/mcp` }),
	});
	expect(tok.status).toBe(200);
	const { access_token } = (await tok.json()) as { access_token: string };
	const mcp = () =>
		req("/mcp", {
			method: "POST",
			headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "c", version: "1" } } }),
		});
	return mcp;
}

describe("access-key sign-in", () => {
	const BAD = "That key isn&#039;t valid. Ask the owner for a new one.";
	const postKey = (field: (n: string) => string, access_key: string, csrf = field("csrf_token")) =>
		req("/authorize", { method: "POST", headers: { Cookie: cookie() }, body: new URLSearchParams({ state: field("state"), csrf_token: csrf, access_key }) });

	it("the consent page offers the key field next to GitHub", async () => {
		const { html } = await startAuth();
		expect(html).toContain("Sign in with GitHub");
		expect(html).toContain("Or paste your access key");
		expect(html).toContain('name="access_key"');
		expect(html).not.toContain(`role="alert"`);
	});

	it("a valid key completes authorization without GitHub; the token opens /mcp until the key is revoked", async () => {
		const { key } = (await createKey(e.DB, "Asha")) as { key: string };
		const { field, client_id, redirect_uri, verifier } = await startAuth();
		const r = keep(await postKey(field, `  ${key}\n`)); // pasted with stray whitespace
		expect(r.status).toBe(302);
		expect(r.headers.get("location")).not.toMatch(/github\.com/);
		expect(r.headers.getSetCookie().map((c) => c.split(";")[0])).toEqual(["__Host-CSRF_TOKEN="]); // one-time CSRF token cleared, no approved-client cookie
		const mcp = await tokenAndMcp(r.headers.get("location")!, client_id, redirect_uri, verifier);
		const ok = await mcp();
		expect(ok.status).toBe(200);
		expect(await ok.text()).toContain('"serverInfo":{"name":"Video Factory"');
		const grants = (await e.OAUTH_KV.list({ prefix: "grant:key_Asha:" })).keys;
		expect(grants).toHaveLength(1);

		await revokeKey(e.DB, "Asha");
		expect((await mcp()).status).toBe(401);
	});

	it("a revoked key and a garbage key are refused with the same message", async () => {
		const { key } = (await createKey(e.DB, "Ravi")) as { key: string };
		await revokeKey(e.DB, "Ravi");
		for (const bad of [key, "vfk_" + "A".repeat(32), "hello", ""]) {
			const { field } = await startAuth();
			const r = keep(await postKey(field, bad));
			expect(r.status).toBe(401);
			const html = await r.text();
			expect(html).toContain(BAD);
			expect(html).toContain('name="access_key"'); // page shown again, with a fresh CSRF token
			expect(new RegExp(`name="csrf_token" value="([^"]+)"`).exec(html)![1]).not.toBe(field("csrf_token"));
		}
		expect((await e.OAUTH_KV.list({ prefix: "grant:" })).keys).toHaveLength(0);
	});

	it("the key form still needs the CSRF cookie and a matching token, and the token is one-time", async () => {
		const { key } = (await createKey(e.DB, "Asha")) as { key: string };
		const { field } = await startAuth();
		expect((await postKey(field, key, "forged")).status).toBe(400);
		const noCookie = await req("/authorize", { method: "POST", body: new URLSearchParams({ state: field("state"), csrf_token: field("csrf_token"), access_key: key }) });
		expect(noCookie.status).toBe(400);
		expect((await req("/authorize", { method: "POST", headers: { Cookie: cookie() }, body: new URLSearchParams({ csrf_token: field("csrf_token"), access_key: key }) })).status).toBe(400); // no state
		// A wrong key re-renders with a new token; the old token no longer matches the cookie.
		keep(await postKey(field, "nope"));
		expect((await postKey(field, key)).status).toBe(400);
		expect((await e.OAUTH_KV.list({ prefix: "grant:" })).keys).toHaveLength(0);
	});
});
