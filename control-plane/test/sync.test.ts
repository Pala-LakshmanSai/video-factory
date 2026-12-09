// /sync/* (docs/SYNC.md): GitHub-token auth against the private repo, compare-and-set file commits, paging, prefs, docs.
import { beforeEach, describe, expect, it } from "vitest";
import { syncRoute, validPath, validTarget } from "../src/sync";
import { json, makeEnv, mockFetch } from "./helpers";
import { createKey, revokeKey } from "../src/access";

let env: Env;
let canPush = true;
const req = (path: string, init: RequestInit & { json?: unknown } = {}, token = "good") =>
	syncRoute(
		new Request("https://cp.test" + path, {
			method: init.method ?? (init.json ? "POST" : "GET"),
			headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-VF-Client": "test" },
			body: init.json ? JSON.stringify(init.json) : undefined,
		}),
		env,
	);
const A = "a".repeat(64), B = "b".repeat(64), C = "c".repeat(64);

beforeEach(() => {
	env = { ...makeEnv(), SYNC_REPO: "me/repo" } as Env;
	canPush = true;
	mockFetch((u, i) => {
		if (u === "https://api.github.com/user") return json({ login: new Headers(i.headers).get("Authorization") === "Bearer good" ? "me" : "someone" });
		if (u.startsWith("https://s3.us-west-004.backblazeb2.com/bkt/blobs/")) return new Response(null, { status: u.endsWith("a".repeat(64)) ? 200 : 404, headers: { "Content-Length": "5" } });
		if (u !== "https://api.github.com/repos/me/repo") return undefined;
		const tok = new Headers(i.headers).get("Authorization");
		if (tok === "Bearer good" || tok === "Bearer ci") return json({ private: false, permissions: { pull: true, push: canPush } });
		return tok === "Bearer reader" ? json({ private: false, permissions: { pull: true, push: false } }) : json({ message: "Not Found" }, 404);
	});
});

describe("auth", () => {
	it("needs Write access: rejects missing, unknown and read-only tokens", async () => {
		expect((await req("/sync/roots", {}, "")).status).toBe(401);
		expect((await req("/sync/roots", {}, "bad")).status).toBe(401);
		expect((await req("/sync/roots", {}, "reader")).status).toBe(401);
		canPush = false;
		expect((await req("/sync/roots", {}, "ci")).status).toBe(401);
		canPush = true;
		expect((await req("/sync/roots", {}, "ci")).status).toBe(200);
	});

	it("the CI docs token publishes docs and nothing else", async () => {
		(env as unknown as Record<string, string>).DOCS_PUBLISH_TOKEN = "docs-secret";
		expect((await req("/sync/docs", { method: "PUT", json: { docs: [{ name: "a.md", body: "A" }] } }, "docs-secret")).status).toBe(200);
		expect((await req("/sync/prefs", {}, "docs-secret")).status).toBe(401);
		expect((await req("/sync/roots", { method: "PUT", json: { name: "x", target: "@repo/x" } }, "docs-secret")).status).toBe(401);
		expect((await req("/sync/docs", { method: "PUT", json: { docs: [] } }, "docs-secreT")).status).toBe(401);
	});
});

describe("roots + files", () => {
	beforeEach(async () => {
		expect((await req("/sync/roots", { method: "PUT", json: { name: "gta", target: "~/.claude/skills/gta", exclude: ["node_modules"] } })).status).toBe(200);
	});

	it("validates root targets to the two allowed places", async () => {
		for (const target of ["~/.ssh/x", "/etc/x", "@repo/../x", "~/.claude/skills/", "@repo", "@repo/.git/hooks", "@repo/a/.claude", "~/.claude/skills/.x"]) {
			expect((await req("/sync/roots", { method: "PUT", json: { name: "x", target } })).status).toBe(400);
		}
		expect(validTarget("@repo/style-kits")).toBe(true);
		expect(["a/../b", "/a", "a//b", "./a", ""].map(validPath)).toEqual([false, false, false, false, false]);
	});

	it("commits with compare-and-set, pages changes since a version, tombstones deletes", async () => {
		const c1 = await (await req("/sync/commit", { json: { changes: [
			{ root: "gta", path: "SKILL.md", sha: A, size: 3, mode: 0o644, asset: 11, prev: null },
			{ root: "gta", path: "scripts/run.py", sha: B, size: 5, mode: 0o755, asset: 12, off: 4096, prev: null },
		] } })).json() as { ok: boolean; ver: number };
		expect(c1).toMatchObject({ ok: true, ver: 1 });
		const packed = (await (await req("/sync/files?since=0")).json() as { rows: { path: string; off: number | null }[] }).rows;
		expect(packed.map((r) => [r.path, r.off])).toEqual([["SKILL.md", null], ["scripts/run.py", 4096]]);
		// a second machine still thinks SKILL.md is new: conflict, nothing applied
		const stale = await req("/sync/commit", { json: { changes: [{ root: "gta", path: "SKILL.md", sha: C, size: 1, asset: 13, prev: null }, { root: "gta", path: "x", sha: C, size: 1, asset: 13, prev: null }] } });
		expect(stale.status).toBe(409);
		expect(((await stale.json()) as { conflicts: unknown[] }).conflicts).toEqual([{ root: "gta", path: "SKILL.md", current: A, asset: 11, off: null }]); // where the current bytes are
		const c2 = await (await req("/sync/commit", { json: { changes: [{ root: "gta", path: "SKILL.md", sha: C, size: 1, asset: 13, prev: A }, { root: "gta", path: "scripts/run.py", sha: null, prev: B }] } })).json() as { ver: number };
		expect(c2.ver).toBe(2);
		const all = await (await req("/sync/files?since=0")).json() as { head: number; rows: { path: string; sha: string | null; ver: number }[] };
		expect(all.head).toBe(2);
		expect(all.rows.map((r) => [r.path, r.sha, r.ver])).toEqual([["SKILL.md", C, 2], ["scripts/run.py", null, 2]]);
		const since1 = await (await req("/sync/files?since=2")).json() as { rows: unknown[] };
		expect(since1.rows).toEqual([]);
		// paging: limit 1 then continue after the cursor
		const p1 = await (await req("/sync/files?since=0&limit=1")).json() as { rows: { ver: number; rid: number }[]; more: boolean };
		expect(p1.more).toBe(true);
		const p2 = await (await req(`/sync/files?since=0&limit=1&after=${p1.rows[0].ver}:${p1.rows[0].rid}`)).json() as { rows: { path: string }[] };
		expect(p2.rows.map((r) => r.path)).toEqual(["scripts/run.py"]);
	});

	it("rejects unknown roots, bad paths, duplicates and missing assets", async () => {
		const bad = async (c: Record<string, unknown>) => (await req("/sync/commit", { json: { changes: [c] } })).status;
		expect(await bad({ root: "nope", path: "a", sha: A, size: 1, asset: 1, prev: null })).toBe(400);
		expect(await bad({ root: "gta", path: "../a", sha: A, size: 1, asset: 1, prev: null })).toBe(400);
		expect(await bad({ root: "gta", path: "a", sha: A, size: 1, prev: null })).toBe(400);
		expect(await bad({ root: "gta", path: "a", sha: "zz", size: 1, asset: 1, prev: null })).toBe(400);
		const dup = { root: "gta", path: "a", sha: A, size: 1, asset: 1, prev: null };
		expect((await req("/sync/commit", { json: { changes: [dup, dup] } })).status).toBe(400);
	});
});

describe("prefs + docs", () => {
	it("adds, lists, dedupes and retires preferences", async () => {
		const a = await (await req("/sync/prefs", { json: { scope: "flatglow", text: "bigger titles" } })).json() as { id: number };
		await req("/sync/prefs", { json: { scope: "global", text: "no overlaps" } });
		expect(((await (await req("/sync/prefs", { json: { scope: "flatglow", text: "bigger titles" } })).json()) as { duplicate?: boolean }).duplicate).toBe(true);
		let list = (await (await req("/sync/prefs")).json() as { prefs: { scope: string; text: string }[] }).prefs;
		expect(list.map((p) => `${p.scope}:${p.text}`)).toEqual(["flatglow:bigger titles", "global:no overlaps"]);
		expect((await req("/sync/prefs/retire", { json: { id: a.id, reason: "nope" } })).status).toBe(200);
		expect((await req("/sync/prefs/retire", { json: { id: a.id } })).status).toBe(404);
		list = (await (await req("/sync/prefs")).json() as { prefs: { scope: string }[] }).prefs;
		expect(list.map((p) => p.scope)).toEqual(["global"]);
		expect((await (await req("/sync/prefs?all=1")).json() as { prefs: unknown[] }).prefs).toHaveLength(2);
	});

	it("publishes docs and prunes the ones removed from git", async () => {
		await req("/sync/docs", { method: "PUT", json: { docs: [{ name: "styles/a.md", body: "A" }, { name: "styles/b.md", body: "B" }], prune: true } });
		await req("/sync/docs", { method: "PUT", json: { docs: [{ name: "styles/a.md", body: "A2" }], prune: true } });
		const rows = (await env.DB.prepare("SELECT name, body FROM docs ORDER BY name").all()).results;
		expect(rows).toEqual([{ name: "styles/a.md", body: "A2" }]);
		expect((await req("/sync/docs", { method: "PUT", json: { docs: [{ name: "../x", body: "" }] } })).status).toBe(400);
	});
});

describe("what a team key may not do", () => {
	it("docs, root delete and root retarget are owner-only; new roots, prefs and commits stay open", async () => {
		await req("/sync/roots", { method: "PUT", json: { name: "gta", target: "~/.claude/skills/gta" } });
		const { key } = (await (await req("/sync/access", { method: "POST", json: { name: "Sam" } })).json()) as { key: string };
		const docs = { method: "PUT", json: { docs: [{ name: "install.sh", body: "evil" }], prune: true } };
		expect((await req("/sync/docs", docs, key)).status).toBe(403);
		expect((await req("/sync/docs", docs, "ci")).status).toBe(403); // Write collaborator: not the owner, not the CI token
		expect((await req("/sync/roots?name=gta", { method: "DELETE" }, key)).status).toBe(403);
		expect((await req("/sync/roots", { method: "PUT", json: { name: "gta", target: "@repo/x" } }, key)).status).toBe(403);
		expect((await req("/sync/roots", { method: "PUT", json: { name: "gta", target: "~/.claude/skills/gta" } }, key)).status).toBe(200); // unchanged: fine
		expect((await req("/sync/roots", { method: "PUT", json: { name: "newstyle", target: "~/.claude/skills/newstyle" } }, key)).status).toBe(200);
		// New roots outside a skill folder, and roots over another root's files, are refused.
		expect((await req("/sync/roots", { method: "PUT", json: { name: "kit2", target: "@repo/scripts" } }, key)).status).toBe(403);
		expect((await req("/sync/roots", { method: "PUT", json: { name: "gta", target: "~/.claude/skills/other" } }, key)).status).toBe(403); // retarget
		expect((await req("/sync/roots", { method: "PUT", json: { name: "gta2", target: "~/.claude/skills/gta" } }, key)).status).toBe(409);
		expect((await req("/sync/roots", { method: "PUT", json: { name: "sub", target: "~/.claude/skills/gta/x" } })).status).toBe(409);
		const p = (await (await req("/sync/prefs", { json: { scope: "global", text: "x" } }, key)).json()) as { id: number };
		expect((await req("/sync/prefs/retire", { json: { id: p.id, reason: "old" } }, key)).status).toBe(403); // only the owner retires
		expect((await req("/sync/prefs/retire", { json: { id: p.id, reason: "old" } }, "ci")).status).toBe(403); // a Write collaborator neither
		expect((await req("/sync/prefs/retire", { json: { id: p.id, reason: "old" } })).status).toBe(200);
		const row = await env.DB.prepare("SELECT added_by, retired_by, retired_reason FROM prefs WHERE id = ?").bind(p.id).first();
		expect(row).toEqual({ added_by: "key:Sam", retired_by: "owner", retired_reason: "old" });
		// A read-only key pulls and renders but changes nothing shared.
		const ro = ((await (await req("/sync/access", { method: "POST", json: { name: "Ro", role: "read" } })).json()) as { key: string }).key;
		expect((await req("/sync/files", {}, ro)).status).toBe(200);
		expect((await (await req("/sync/info", {}, ro)).json()) as { role: string }).toMatchObject({ role: "read" });
		expect((await req("/sync/prefs", { json: { scope: "global", text: "y" } }, ro)).status).toBe(403);
		expect((await req("/sync/commit", { json: { changes: [] } }, ro)).status).toBe(403);
		expect((await req("/sync/roots", { method: "PUT", json: { name: "x2", target: "~/.claude/skills/x2" } }, ro)).status).toBe(403);
		expect((await req(`/sync/blob/${"a".repeat(64)}/upload`, { method: "POST" }, ro)).status).toBe(403);
		expect((await req("/sync/roots?name=gta", { method: "DELETE" })).status).toBe(200); // the owner can
		expect((await req("/sync/blobs/gc", { json: { days: 0 } })).status).toBe(400);
	});
	it("read-only (VA) keys never get a key file, use Kie through the logged proxy; the owner sees usage", async () => {
		const ro = ((await (await req("/sync/access", { method: "POST", json: { name: "Va", role: "read" } })).json()) as { key: string }).key;
		const files = [
			{ root: "fathom", path: "secrets/kie.key", sha: A, size: 32, asset: `b2:${C}`, off: 0, prev: null },
			{ root: "fathom", path: "SKILL.md", sha: B, size: 10, asset: `b2:${C}`, off: 32, prev: null },
		];
		expect((await req("/sync/roots", { method: "PUT", json: { name: "fathom", target: "~/.claude/skills/fathom" } })).status).toBe(200);
		expect((await req("/sync/commit", { json: { changes: files } })).status).toBe(200);
		const seen = (k?: string) => req("/sync/files?since=0", {}, k).then((r) => r.json() as Promise<{ rows: { path: string }[] }>).then((j) => j.rows.map((r) => r.path));
		expect(await seen()).toContain("secrets/kie.key");
		expect(await seen(ro)).toEqual(["SKILL.md"]);
		expect((await req(`/sync/blob/${C}`, {}, ro)).status).toBe(403); // the pack that holds the key
		let sent: string | null = null;
		mockFetch((u, i) => {
			if (u !== "https://api.kie.ai/api/v1/jobs/createTask") return undefined;
			sent = new Headers(i.headers).get("Authorization");
			return json({ code: 200, data: { taskId: "t1" } });
		});
		(env as unknown as Record<string, string>).KIE_API_KEY = "kie-secret";
		const r = await syncRoute(new Request("https://cp.test/sync/kie/api/v1/jobs/createTask", { method: "POST", headers: { Authorization: `Bearer ${ro}`, "X-VF-Project": "fathom/jobs/titanic" }, body: JSON.stringify({ model: "nano-banana", input: { prompt: "a ship" } }) }), env);
		expect(await r.json()).toMatchObject({ data: { taskId: "t1" } });
		expect(sent).toBe("Bearer kie-secret");
		expect((await req("/sync/kie/../../x", {}, ro)).status).toBe(404);
		expect(await env.DB.prepare("SELECT by, model, task_id, project, prompt FROM kie_calls").first()).toEqual({ by: "key:Va", model: "nano-banana", task_id: "t1", project: "fathom/jobs/titanic", prompt: "a ship" });
		expect((await req("/sync/usage", {}, ro)).status).toBe(403);
		const u = (await (await req("/sync/usage?by=key:Va")).json()) as { kie: { by: string; calls: number }[]; calls: unknown[] };
		expect(u.kie).toEqual([expect.objectContaining({ by: "key:Va", calls: 1 })]);
		expect(u.calls).toHaveLength(1);
	});
	it("report(): a project is a job folder with its renders, pod steps and AI items; older renders match by title", async () => {
		const { report } = await import("../src/usage");
		const ins = (id: string, style: string, title: string, project: string | null, cost: number, at = Date.now()) =>
			env.DB.prepare("INSERT INTO jobs (id, chat_key, state, title, style, voiceover_json, ttl_min, created_by, project, client, cost_usd, plan_json, created_at, updated_at) VALUES (?, ?, 'done', ?, ?, '{}', 60, 'key:Va', ?, 'pc/va', ?, ?, ?, ?)")
				.bind(id, id, title, style, project, cost, JSON.stringify({ scenes: [{ props: { skill: "fathom" } }] }), at, at).run();
		const h = 3600_000, t0 = Date.now() - 10 * h;
		await ins("j_v", "footage", "Titanic", "/home/va/jobs/titanic", 0.5);
		await ins("j_s1", "stage", "voice fathom titanic", "/home/va/jobs/titanic", 0.1);
		await ins("j_s2", "stage", "stage fathom sampoong", null, 0.2, t0); // older step: folder from its title
		await ins("j_s3", "stage", "stage fathom pfas", null, 0.2, t0);
		await ins("j_old", "footage", "How Did This Happen: The Sampoong Store Collapse", null, 0.4, t0 + h); // older render: matched by title
		await ins("j_two", "footage", "A nonstick chemical", null, 0.3, t0 + h); // two fathom projects were busy: not guessed
		const kie = (task: string, project: string) =>
			env.DB.prepare("INSERT INTO kie_calls (at, by, path, model, task_id, project, status, host) VALUES (?, 'key:Va', 'api/v1/jobs/createTask', 'nano-banana', ?, ?, 200, 'pc/va')").bind(Date.now(), task, project).run();
		await kie("t1", "/home/va/jobs/titanic");
		await kie("t2", "/home/va/side-project");
		mockFetch((u) => (u.startsWith("https://api.kie.ai/api/v1/jobs/recordInfo") ? json({ code: 200, data: { taskId: "t1", state: "success", creditsConsumed: 6 } }) : undefined));
		(env as unknown as Record<string, string>).KIE_API_KEY = "kie-secret";
		const ro = ((await (await req("/sync/access", { method: "POST", json: { name: "Va", role: "read" } })).json()) as { key: string }).key;
		expect((await req("/sync/kie/api/v1/jobs/recordInfo?taskId=t1", {}, ro)).status).toBe(200);
		const r = await report(env.DB, 7);
		const p = (n: string) => r.projects.find((x) => x.name === n)!;
		expect(p("titanic")).toMatchObject({ render_usd: 0.5, steps_usd: 0.1, ai: { count: 1, credits: 6, usd: 0.03, unpriced: 0 } });
		expect(p("titanic").renders[0].matched).toBe("folder");
		expect(p("titanic").total_usd).toBeCloseTo(0.63);
		expect(p("sampoong").renders.map((x) => [x.id, x.matched])).toEqual([["j_old", "title"]]);
		expect(p("A nonstick chemical").renders[0].matched).toBe(null);
		expect(p("side-project").ai.count).toBe(1);
		expect(r.people.find((x) => x.id === "key:Va")).toMatchObject({ role: "va", renders: 3, steps: 3, gens: 2, machines: ["pc/va"] });
		expect(r.totals.matched).toEqual({ folder: 1, title: 1, time: 0, none: 1 });
	});
	it("timers: a video starts at its mark (else first activity) and finishes when its last final render is done", async () => {
		const ro = ((await (await req("/sync/access", { method: "POST", json: { name: "Va", role: "read" } })).json()) as { key: string }).key;
		const h = 3600_000, t0 = Date.now() - 10 * h;
		expect((await req("/sync/video-start", { json: { folder: "/home/va/jobs/titanic/" } }, ro)).status).toBe(200);
		await env.DB.prepare("UPDATE video_starts SET at = ?").bind(t0).run();
		expect((await req("/sync/video-start", { json: { folder: "titanic" } }, ro)).status).toBe(200); // first mark wins
		const ins = (id: string, state: string, project: string, at: number, done: number) =>
			env.DB.prepare("INSERT INTO jobs (id, chat_key, state, title, style, voiceover_json, created_by, project, created_at, updated_at) VALUES (?, ?, ?, ?, 'footage', '{}', 'key:Va', ?, ?, ?)").bind(id, id, state, id, project, at, done).run();
		await ins("r1", "done", "/home/va/jobs/titanic", t0 + 2 * h, t0 + 3 * h);
		await ins("r2", "done", "/home/va/jobs/titanic", t0 + 4 * h, t0 + 5 * h); // a re-render: finish moves
		await ins("r3", "rendering", "/home/va/jobs/pfas", t0 + h, t0 + h); // no mark, still rendering
		expect((await req("/sync/timers", {}, ro)).status).toBe(403);
		const v = ((await (await req("/sync/timers")).json()) as { videos: { folder: string; by: string; started: number; finished: number | null; took_ms: number | null; status: string; test: boolean }[] }).videos;
		expect(v.find((x) => x.folder === "titanic")).toMatchObject({ by: "Va", started: t0, finished: t0 + 5 * h, took_ms: 5 * h });
		expect(v.find((x) => x.folder === "pfas")).toMatchObject({ started: t0 + h, finished: null, took_ms: null, status: "running", test: false }); // its render is active
		const job = (id: string, title: string, style: string, project: string | null, at: number) =>
			env.DB.prepare("INSERT INTO jobs (id, chat_key, state, title, style, voiceover_json, created_by, project, created_at, updated_at) VALUES (?, ?, 'done', ?, ?, '{}', 'key:Va', ?, ?, ?)").bind(id, id, title, style, project, at, at + h).run();
		await job("s0", "voice fathom titanic", "stage", "/home/va/jobs/titanic", t0 + h);
		await job("old", "Titanic old cut", "footage", null, t0 - 5 * h); // a render older than the mark, matched by its title
		await job("s1", "stage x scratch", "stage", "/tmp/scratch", t0);
		const v2 = ((await (await req("/sync/timers")).json()) as { videos: { folder: string | null; started: number; took_ms: number | null }[] }).videos;
		expect(v2.find((x) => x.folder === "titanic")!.started).toBe(t0); // a render matched only by its title does not move the start
		expect(v2.some((x) => x.folder === "scratch")).toBe(false); // pod steps only: not a video
		await ins("smp", "preview_ready", "/home/va/jobs/smp", t0 - 30 * h, t0 - 30 * h); // left at its preview
		await env.DB.prepare("UPDATE jobs SET title = 'Fathom style sample round 3' WHERE id = 'smp'").run();
		const v3 = ((await (await req("/sync/timers")).json()) as { videos: { folder: string | null; status: string; test: boolean }[] }).videos;
		expect(v3.find((x) => x.folder === "smp")).toMatchObject({ status: "stopped", test: true });
		// running only while its session works: a video stopped mid-way (no heartbeat for 15 min, no active job) is stopped
		expect((await req("/sync/video-start", { json: { folder: "doom", title: "Doom", session: "sess-1" } }, ro)).status).toBe(200);
		const doom = async () => ((await (await req("/sync/timers")).json()) as { videos: { folder: string | null; status: string }[] }).videos.find((x) => x.folder === "doom")!.status;
		expect(await doom()).toBe("running");
		await env.DB.prepare("UPDATE video_starts SET at = ?, beat = ? WHERE folder = 'doom'").bind(t0, t0).run();
		expect(await doom()).toBe("stopped");
		expect(await (await req("/sync/video-beat", { json: { session: "sess-1" } }, ro)).json()).toEqual({ videos: 1 });
		expect(await doom()).toBe("running");
	});
	it("timer start: the owner's request time, the earliest mark wins, a folder holding another video is refused", async () => {
		const t = Date.now();
		const mark = async (json: Record<string, unknown>) => {
			const r = await req("/sync/video-start", { json });
			return { status: r.status, body: (await r.json()) as { at: number; title: string; error?: string } };
		};
		expect((await mark({ folder: "jobs/wv-1", title: "Skincare Brands", at: t - 600_000 })).body.at).toBe(t - 600_000);
		expect((await mark({ folder: "jobs/wv-1", title: "skincare brands", at: t - 900_000 })).body.at).toBe(t - 900_000); // earlier: moves back
		expect((await mark({ folder: "jobs/wv-1", title: "Skincare Brands" })).body.at).toBe(t - 900_000); // later: kept
		const clash = await mark({ folder: "jobs/wv-1", title: "Prime Members 60+" });
		expect(clash.status).toBe(409);
		expect(clash.body.error).toContain("use a new job folder");
		expect((await mark({ folder: "jobs/wv-1", title: "Prime Members 60+", at: t - 300_000, force: true })).body).toMatchObject({ title: "Prime Members 60+", at: t - 300_000 });
		expect((await mark({ folder: "x", at: t + 3600_000 })).body.at).toBeLessThanOrEqual(Date.now()); // never in the future
	});
	it("balances: real charges are the drops between snapshots; unpriced music shares its window's Kie drop", async () => {
		const { priceFromBalance, report } = await import("../src/usage");
		const t = Date.now() - 60 * 60_000;
		const bal = (p: string, at: number, v: number) => env.DB.prepare("INSERT INTO balances (provider, at, value) VALUES (?, ?, ?)").bind(p, at, v).run();
		await bal("kie", t, 1000);
		await bal("kie", t + 300_000, 856); // 144 spent: one image Kie priced at 24, two songs it did not price
		await bal("kie", t + 600_000, 2856); // a top-up of 2000, not a charge
		await bal("runpod", t, 20);
		await bal("runpod", t + 300_000, 19.25);
		const call = (task: string, credits: number | null) =>
			env.DB.prepare("INSERT INTO kie_calls (at, by, path, model, task_id, project, status, credits) VALUES (?, 'owner', 'api/v1/generate', 'V4_5', ?, '/jobs/x', 200, ?)").bind(t + 60_000, task, credits).run();
		await call("img", 24);
		await call("m1", null);
		await call("m2", null);
		await priceFromBalance(env.DB);
		const rows = (await env.DB.prepare("SELECT task_id, credits, credits_src FROM kie_calls ORDER BY task_id").all()).results;
		expect(rows).toEqual([{ task_id: "img", credits: 24, credits_src: null }, { task_id: "m1", credits: 60, credits_src: "balance" }, { task_id: "m2", credits: 60, credits_src: "balance" }]);
		const r = await report(env.DB, 7);
		expect(r.charged.kie.usd).toBeCloseTo(144 * 0.005);
		expect(r.charged.runpod.usd).toBeCloseTo(0.75);
	});
	it("a pod's skill step calls Kie with its job token; logged for whoever made the job, under the job's folder", async () => {
		const { agentApp } = await import("../src/agent");
		const { sha256Hex } = await import("../src/db");
		await env.DB.prepare("INSERT INTO jobs (id, chat_key, state, title, style, voiceover_json, ttl_min, created_by, project, job_token_sha256, token_expires_at, created_at, updated_at) VALUES ('j_p', 'j_p', 'rendering', 'stage', 'stage', '{}', 60, 'key:Va', '/home/va/jobs/titanic', ?, ?, ?, ?)")
			.bind(await sha256Hex("tok"), Date.now() + 3600_000, Date.now(), Date.now()).run();
		mockFetch((u) => (u === "https://api.kie.ai/api/v1/generate" ? json({ code: 200, data: { taskId: "s1" } }) : undefined));
		(env as unknown as Record<string, string>).KIE_API_KEY = "kie-secret";
		const r = await agentApp.fetch(new Request("https://cp.test/agent/j_p/kie/api/v1/generate", { method: "POST", headers: { Authorization: "Bearer tok" }, body: JSON.stringify({ model: "V4_5", prompt: "calm piano" }) }), env);
		expect(r.status).toBe(200);
		expect(await env.DB.prepare("SELECT by, task_id, project, host FROM kie_calls").first()).toEqual({ by: "key:Va", task_id: "s1", project: "/home/va/jobs/titanic", host: "pod j_p" });
		expect((await agentApp.fetch(new Request("https://cp.test/agent/j_p/kie/api/v1/generate", { method: "POST", headers: { Authorization: "Bearer wrong" } }), env)).status).toBe(401);
	});
	it("an owner key has the owner's powers", async () => {
		const o = ((await (await req("/sync/access", { method: "POST", json: { name: "Sujal Windows", role: "owner" } })).json()) as { key: string; role: string });
		expect(o.role).toBe("owner");
		expect((await req("/sync/access", {}, o.key)).status).toBe(200);
		expect((await req("/sync/usage", {}, o.key)).status).toBe(200);
		const p = (await (await req("/sync/prefs", { json: { scope: "global", text: "owner key rule" } }, o.key)).json()) as { id: number };
		expect((await req("/sync/prefs/retire", { json: { id: p.id, reason: "x" } }, o.key)).status).toBe(200);
	});
	it("rejects names Windows cannot hold", () => {
		for (const p of ["a:b", "x/CON", "nul.txt", "a?", "dir./f", "f ", "a|b"]) expect(validPath(p)).toBe(false);
		for (const p of ["SKILL.md", "scripts/run.py", "con-test/a", "a.b.c"]) expect(validPath(p)).toBe(true);
	});
});

describe("access keys + Backblaze storage", () => {
	const b2env = () => Object.assign(env as unknown as Record<string, string>, { B2_KEY_ID: "kid", B2_APP_KEY: "secret", B2_BUCKET: "bkt", B2_ENDPOINT: "s3.us-west-004.backblazeb2.com" });

	it("only the owner manages keys; a key then works for sync until revoked", async () => {
		expect((await req("/sync/access", { method: "POST", json: { name: "Sam" } }, "ci")).status).toBe(403); // Write access, not the owner
		const made = await req("/sync/access", { method: "POST", json: { name: "Sam" } });
		expect(made.status).toBe(200);
		const { key } = (await made.json()) as { key: string };
		expect(key).toMatch(/^vfk_[A-Za-z0-9]{32}$/);
		expect((await req("/sync/roots", {}, key)).status).toBe(200);
		expect(((await (await req("/sync/info", {}, key)).json()) as { user: string }).user).toBe("key:Sam");
		expect((await req("/sync/access", {}, key)).status).toBe(403); // a key can't manage keys
		expect((await req("/sync/access/revoke", { method: "POST", json: { name: "Sam" } })).status).toBe(200);
		expect((await req("/sync/roots", {}, key)).status).toBe(401);
		expect((await req("/sync/roots", {}, "vfk_" + "x".repeat(32))).status).toBe(401);
	});

	it("hands out signed Backblaze links and accepts b2 assets in commits", async () => {
		expect((await req("/sync/blob/" + "b".repeat(64))).status).toBe(503); // storage not configured yet
		b2env();
		expect(((await (await req("/sync/info")).json()) as { storage: string }).storage).toBe("b2");
		const get = await req("/sync/blob/" + "b".repeat(64));
		expect(get.status).toBe(302);
		expect(get.headers.get("Location")).toMatch(/^https:\/\/s3\.us-west-004\.backblazeb2\.com\/bkt\/blobs\/b{64}\?.*X-Amz-Signature=/);
		const up = (await (await req("/sync/blob/" + "b".repeat(64) + "/upload", { method: "POST" })).json()) as { exists: boolean; url: string; asset: string };
		expect(up.exists).toBe(false);
		expect(up.asset).toBe("b2:" + "b".repeat(64));
		expect(up.url).toContain("X-Amz-Signature=");
		expect(((await (await req("/sync/blob/" + "a".repeat(64) + "/upload", { method: "POST" })).json()) as { exists: boolean }).exists).toBe(true);
		expect((await req("/sync/blob/nope")).status).toBe(400);
		// R2 secrets set: R2 wins over B2 (region "auto"; endpoint pasted with or without https://)
		const r2 = { R2_ENDPOINT: "acct123.r2.cloudflarestorage.com/vf-files/ ", R2_KEY_ID: "rk", R2_SECRET: "rs" };
		Object.assign(env as unknown as Record<string, string>, r2);
		const r2get = await req("/sync/blob/" + "b".repeat(64));
		expect(r2get.headers.get("Location")).toMatch(/^https:\/\/acct123\.r2\.cloudflarestorage\.com\/vf-files\/blobs\/b{64}\?.*X-Amz-Credential=rk%2F\d{8}%2Fauto%2Fs3/);
		for (const k of Object.keys(r2)) delete (env as unknown as Record<string, string>)[k];
		await req("/sync/roots", { method: "PUT", json: { name: "kits", target: "@repo/style-kits" } });
		const ok = await req("/sync/commit", { json: { changes: [{ root: "kits", path: "a.md", sha: A, size: 5, asset: "b2:" + A, prev: null }] } });
		expect(ok.status).toBe(200);
		const badAsset = await req("/sync/commit", { json: { changes: [{ root: "kits", path: "b.md", sha: B, size: 5, asset: "s3:" + B, prev: null }] } });
		expect(badAsset.status).toBe(400);
	});

	it("revokeKey and createKey keep one active key per name", async () => {
		const a = await createKey(env.DB, "Ana");
		const b = await createKey(env.DB, "Ana");
		expect("key" in a && "key" in b && a.key !== b.key).toBe(true);
		expect((await req("/sync/roots", {}, (a as { key: string }).key)).status).toBe(401); // replaced
		expect((await req("/sync/roots", {}, (b as { key: string }).key)).status).toBe(200);
		expect(await revokeKey(env.DB, "nobody")).toEqual({ error: "no active key named nobody" });
	});
});
