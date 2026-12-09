// Speed round 2 (2026-12-07): ETA in heartbeats, the footage preview video + checks in wait_job, chunk-cache links,
// and the warm `vf stage` workbench (one pod per job folder, tasks t_<hex>, closed when idle).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentApp, deps } from "../src/agent";
import { sha256Hex } from "../src/db";
import { acquireGpu, waitJob } from "../src/mcp";

import { closeIdleBenches, stageRoute, WARM_IDLE_MIN } from "../src/stage";
import { watchdog } from "../src/watchdog";
import { b2 } from "../src/blobs";
import { makeEnv, mockFetch } from "./helpers";

const R2 = "https://acct.r2.cloudflarestorage.com/bucket";
const SHA = "a".repeat(64), SHA2 = "b".repeat(64), OUT = "c".repeat(64), KEY = "d".repeat(64);
const MANIFEST = { v: 1, skill: "fathom", cwd: "job", cmd: ["true"], out: "", returns: ["x"], files: { "job/x.txt": { sha256: OUT, size: 1 } } };
let env: Env;
let calls: { url: string; method: string }[];
const poll = { ...deps };

const call = (method: string, parts: string[], body?: unknown, by = "key:ana") =>
	stageRoute(new Request("https://cp.test/sync/stage", { method, ...(body ? { body: JSON.stringify(body) } : {}) }), env, parts, () => {}, by);
const agent = (job: string, path: string, body?: unknown, method = body === undefined ? "GET" : "POST") =>
	agentApp.fetch(new Request(`https://cp.test/agent/${job}${path}`, { method, headers: { Authorization: "Bearer tok", "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);
const row = <T>(sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).first<T>() as Promise<T>;

/** The job behind a stage call, booted (rendering, token "tok", one live pod). */
async function boot(jobId: string) {
	await env.DB.prepare("UPDATE jobs SET state = 'rendering', job_token_sha256 = ?, token_expires_at = ? WHERE id = ?").bind(await sha256Hex("tok"), Date.now() + 3_600_000, jobId).run();
	await env.DB.prepare("INSERT INTO pods (id, job_id, gpu_type_id, data_center_id, cost_per_hr, created_at) VALUES (?, ?, 'cpu5c', 'EU-RO-1', 0.5, ?)").bind(`pod-${jobId}`, jobId, Date.now() - 60_000).run();
}
const warmPost = async (bundle = SHA, extra: Record<string, unknown> = {}) =>
	(await (await call("POST", [], { bundle, skill: "fathom", minutes: 10, project: "/jobs/v1", warm: true, ...extra })).json()) as { job_id: string; bench: string; reused?: boolean; state: string };

beforeEach(() => {
	env = Object.assign(makeEnv(), { R2_ENDPOINT: R2, R2_KEY_ID: "id", R2_SECRET: "secret", ADMISSION_ENABLED: "0" });
	Object.assign(deps, { sleep: async () => {}, pollMs: 60_000 }); // long polls answer at once
	calls = mockFetch(
		(url, init) => (/\/footage\/[ab]{64}$/.test(url) && init.method === "HEAD" ? new Response(null, { status: 200 }) : undefined),
		(url, init) => (/\/footage\/[ab]{64}$/.test(url) && (init.method ?? "GET") === "GET" ? Response.json(MANIFEST) : undefined),
		(url, init) => (/runpod\.io\/v[12]\/pods\//.test(url) && init.method === "DELETE" ? Response.json({}) : undefined),
		(url) => (url.startsWith(`${R2}?list-type=2`) ? new Response("<ListBucketResult></ListBucketResult>") : undefined),
		(url) => (/runpod\.io/.test(url) ? Response.json([]) : undefined),
	);
});
afterEach(() => Object.assign(deps, poll));

describe("progress, preview video, chunk links", () => {
	it("heartbeat eta_s is stored and shown by GET /sync/stage and wait_job", async () => {
		const r = (await (await call("POST", [], { bundle: SHA, skill: "fathom" })).json()) as { job_id: string };
		await boot(r.job_id);
		await agent(r.job_id, "/heartbeat", { stage: "stage_run", pct: 42.5, eta_s: 95.4 });
		expect(await (await call("GET", [r.job_id])).json()).toMatchObject({ stage: "stage_run", pct: 42.5, eta_s: 95 });
		const w = await waitJob(env.DB, r.job_id, "done", 0);
		expect(w.out).toMatchObject({ stage: "stage_run", eta_s: 95 });
		await agent(r.job_id, "/heartbeat", { stage: "stage_upload", pct: 0, eta_s: -1 });
		expect(await (await call("GET", [r.job_id])).json()).not.toHaveProperty("eta_s");
	});

	it("footage: /preview-video is stored; wait_job gives a signed link and the checks", async () => {
		const v = await acquireGpu(env, env.DB, { style: "footage", title: "t", voiceover: { none: true }, chat_key: "foot1" });
		await boot(v.job_id);
		expect((await agent(v.job_id, "/preview-video", { sha256: "nope", size: 1 })).status).toBe(400);
		const checks = { v: 1, seconds: 60, flashes: [12.4], cut_pairs: [], black: [], problems: ["1 one-frame flash(es) at 12.4 s"] };
		expect((await agent(v.job_id, "/preview-video", { sha256: OUT, size: 1234, checks })).status).toBe(200);
		const w = await waitJob(env.DB, v.job_id, "preview", 0, b2(env));
		expect(w.out!.preview_video).toMatch(new RegExp(`^${R2}/footage/${OUT}\\?X-Amz-Expires=3600`));
		expect(w.out!.checks).toEqual(checks);
		const s = (await acquireGpu(env, env.DB, { style: "stage", title: "t", voiceover: { none: true }, chat_key: "st1" })).job_id;
		await boot(s);
		expect((await agent(s, "/preview-video", { sha256: OUT, size: 1 })).status).toBe(409);
	});

	it("/chunks: signed GET + PUT links per key under footage/chunks/, bad keys refused", async () => {
		const v = await acquireGpu(env, env.DB, { style: "footage", title: "t", voiceover: { none: true }, chat_key: "foot2" });
		await boot(v.job_id);
		expect((await agent(v.job_id, "/chunks", { keys: ["x"] })).status).toBe(400);
		const r = (await (await agent(v.job_id, "/chunks", { keys: [KEY, KEY] })).json()) as { get: Record<string, string>; put: Record<string, string> };
		expect(Object.keys(r.get)).toEqual([KEY]);
		expect(r.get[KEY]).toMatch(new RegExp(`^${R2}/footage/chunks/${KEY}\\.mp4\\?X-Amz-Expires=3600`));
		expect(r.put[KEY]).toMatch(/X-Amz-Signature=/);
		expect(r.put[KEY]).not.toBe(r.get[KEY]);
		expect(calls.some((c) => c.method === "HEAD" && c.url.includes("/chunks/"))).toBe(false); // no subrequest per key
	});
});

describe("warm workbench (vf stage)", () => {
	it("first call: a bench job + task 1; the pod's warm /result keeps it; the next call of the folder reuses it", async () => {
		const a = await warmPost();
		expect(a.job_id).toMatch(/^t_[0-9a-f]{16}$/);
		expect(await row("SELECT warm, project FROM jobs WHERE id = ?", a.bench)).toEqual({ warm: 1, project: "/jobs/v1" });
		expect(JSON.parse((await row<{ plan_json: string }>("SELECT plan_json FROM jobs WHERE id = ?", a.bench)).plan_json).scenes[0].props).toMatchObject({ bundle: SHA, warm: true, idle_min: WARM_IDLE_MIN });
		await boot(a.bench);
		expect(await (await call("GET", [a.job_id])).json()).toMatchObject({ state: "rendering", warm: true, bench: a.bench });
		// busy bench: another call rents its own pod (never queued behind a running stage)
		const busy = await warmPost(SHA2, { request_key: "busy00000001" });
		expect(busy.bench).not.toBe(a.bench);
		await env.DB.prepare("UPDATE jobs SET state = 'cancelled' WHERE id = ?").bind(busy.bench).run();

		const files = { "x.txt": { sha256: OUT, size: 1 } };
		expect(await (await agent(a.bench, "/result", { files, seconds: 5, warm: true })).json()).toEqual({ ok: true, warm: true });
		expect(await row("SELECT state, stage FROM jobs WHERE id = ?", a.bench)).toEqual({ state: "rendering", stage: "warm_idle" });
		expect(calls.some((c) => c.method === "DELETE" && c.url.includes(`pod-${a.bench}`))).toBe(false);
		expect(await (await call("GET", [a.job_id])).json()).toMatchObject({ state: "done", result: { files, seconds: 5 } });

		const b = await warmPost(SHA2, { request_key: "second000001" });
		expect(b).toMatchObject({ bench: a.bench, reused: true });
		expect((await warmPost(SHA2, { request_key: "second000001" })).job_id).toBe(b.job_id); // retried POST: same task
		expect(await (await call("GET", [b.job_id])).json()).toMatchObject({ state: "rendering", stage: "waiting for the workbench" });
		// other person / other folder: never this bench
		expect((await (await call("POST", [], { bundle: SHA, skill: "fathom", project: "/jobs/v1", warm: true }, "key:bob")).json() as { bench: string }).bench).not.toBe(a.bench);

		const nt = (await (await agent(a.bench, "/next-task")).json()) as { task: string; minutes: number; manifest: unknown; links: Record<string, string> };
		expect(nt).toMatchObject({ task: b.job_id, minutes: 10, manifest: MANIFEST });
		expect(nt.links[OUT]).toMatch(`/footage/${OUT}`);
		expect((await agent(a.bench, `/input/bundle?task=${b.job_id}`)).status).toBe(200);
		expect(await (await call("GET", [b.job_id])).json()).toMatchObject({ state: "rendering", stage: "stage_download" });
		await agent(a.bench, "/result", { files: {}, seconds: 2, error: "exited 1", log_tail: "boom", task: b.job_id, warm: true });
		expect(await (await call("GET", [b.job_id])).json()).toMatchObject({ state: "failed", error: expect.stringMatching(/^stage_failed: exited 1\nboom/) });
		expect((await row<{ state: string }>("SELECT state FROM jobs WHERE id = ?", a.bench)).state).toBe("rendering"); // a failed task keeps the bench
		expect((await agent(a.bench, "/next-task")).status).toBe(204);
	});

	it("concurrent calls of one folder (source ranges) each take a different idle bench, no new pod", async () => {
		const a = await warmPost(), b = await warmPost(SHA, { request_key: "secondbench1" });
		expect(b.bench).not.toBe(a.bench); // a was busy: its own bench
		for (const j of [a.bench, b.bench]) (await boot(j), await agent(j, "/result", { files: {}, seconds: 1, warm: true }));
		const [x, y] = await Promise.all([warmPost(SHA2, { request_key: "concurrent01" }), warmPost(SHA2, { request_key: "concurrent02" })]);
		expect(x.reused && y.reused).toBe(true);
		expect(new Set([x.bench, y.bench])).toEqual(new Set([a.bench, b.bench]));
	});

	it("idle: /next-task closes the bench (410, done, pod deleted); a new call then rents a new bench", async () => {
		const a = await warmPost();
		await boot(a.bench);
		await agent(a.bench, "/result", { files: {}, seconds: 1, warm: true });
		await env.DB.prepare("UPDATE stage_tasks SET ended_at = ? WHERE job_id = ?").bind(Date.now() - (WARM_IDLE_MIN + 1) * 60_000, a.bench).run();
		expect((await agent(a.bench, "/next-task")).status).toBe(410);
		expect((await row<{ state: string }>("SELECT state FROM jobs WHERE id = ?", a.bench)).state).toBe("done");
		expect(calls.some((c) => c.method === "DELETE" && c.url.includes(`pod-${a.bench}`))).toBe(true);
		expect((await warmPost(SHA2)).bench).not.toBe(a.bench);
	});

	it("reaper closes a bench whose pod stopped asking; an older agent's /result ends the job as before", async () => {
		const a = await warmPost();
		await boot(a.bench);
		await agent(a.bench, "/result", { files: {}, seconds: 1, warm: true });
		await env.DB.prepare("UPDATE stage_tasks SET ended_at = ? WHERE job_id = ?").bind(Date.now() - (WARM_IDLE_MIN + 6) * 60_000, a.bench).run();
		await closeIdleBenches(env, env.DB); // what the reaper runs every 5 min
		expect((await row<{ state: string }>("SELECT state FROM jobs WHERE id = ?", a.bench)).state).toBe("done");

		const old = await warmPost(SHA2, { request_key: "oldagent0001", project: "/jobs/v2" });
		await boot(old.bench);
		await agent(old.bench, "/result", { files: {}, seconds: 1 }); // no warm: an image from before the workbench
		expect((await row<{ state: string }>("SELECT state FROM jobs WHERE id = ?", old.bench)).state).toBe("done");
		expect(await (await call("GET", [old.job_id])).json()).toMatchObject({ state: "done" });
	});

	it("a bench pod lost after a task is never replaced (it would run task 1 again); queued task reports failed", async () => {
		const a = await warmPost();
		await boot(a.bench);
		await agent(a.bench, "/result", { files: {}, seconds: 1, warm: true });
		const b = await warmPost(SHA2, { request_key: "lostbench001" });
		await env.DB.prepare("UPDATE jobs SET stage = 'stage_download' WHERE id = ?").bind(a.bench).run();
		await env.DB.prepare("UPDATE pods SET hello_at = ?, last_heartbeat_at = ? WHERE job_id = ?").bind(Date.now() - 120_000, Date.now() - 120_000, a.bench).run();
		await watchdog(env, env.DB);
		expect((await row<{ state: string }>("SELECT state FROM jobs WHERE id = ?", a.bench)).state).toBe("failed");
		expect(await (await call("GET", [b.job_id])).json()).toMatchObject({ state: "failed", error: expect.stringMatching(/stage_failed/) });
	});

	it("cancel: a queued task only; a running one stops the bench's pod; --cold (no warm) works as before", async () => {
		const a = await warmPost();
		await boot(a.bench);
		await agent(a.bench, "/result", { files: {}, seconds: 1, warm: true });
		const b = await warmPost(SHA2, { request_key: "cancelq00001" });
		expect(await (await call("POST", [b.job_id, "cancel"])).json()).toEqual({ state: "cancelled" });
		expect((await row<{ state: string }>("SELECT state FROM jobs WHERE id = ?", a.bench)).state).toBe("rendering");
		const c = await warmPost(SHA2, { request_key: "cancelr00001" });
		await agent(a.bench, "/next-task");
		expect(await (await call("POST", [c.job_id, "cancel"])).json()).toEqual({ state: "cancelled" });
		expect((await row<{ state: string }>("SELECT state FROM jobs WHERE id = ?", a.bench)).state).toBe("cancelled");
		const cold = (await (await call("POST", [], { bundle: SHA, skill: "fathom", project: "/jobs/v1" })).json()) as { job_id: string };
		expect(cold.job_id).toMatch(/^j_/);
	});
});
