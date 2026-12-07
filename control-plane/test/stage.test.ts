// Style "stage" (vf stage): POST /sync/stage rents a job for a bundle -> pod POST /output (PUT links) -> POST /result
// -> done with result_json (or failed stage_failed, files still recorded) -> GET /sync/stage/<job> returns them.
import { beforeEach, describe, expect, it } from "vitest";
import { agentApp } from "../src/agent";
import { sha256Hex } from "../src/db";
import { acquireGpu } from "../src/mcp";
import { stageRoute } from "../src/stage";
import { watchdog } from "../src/watchdog";
import { makeEnv, mockFetch } from "./helpers";

const R2 = "https://acct.r2.cloudflarestorage.com/bucket";
const SHA = "a".repeat(64);
const OUT = "c".repeat(64);
let env: Env;
let calls: { url: string; method: string }[];

const call = (method: string, parts: string[], body?: unknown) =>
	stageRoute(new Request("https://cp.test/sync/stage", { method, ...(body ? { body: JSON.stringify(body) } : {}) }), env, parts, () => {});
const agent = (job: string, path: string, body: unknown) =>
	agentApp.fetch(new Request(`https://cp.test/agent/${job}${path}`, { method: "POST", headers: { Authorization: "Bearer tok", "Content-Type": "application/json" }, body: JSON.stringify(body) }), env);

/** A stage job the pod has booted into (rendering, token "tok", one live pod). */
async function booted() {
	const r = (await (await call("POST", [], { bundle: SHA, skill: "fathom", title: "voice", minutes: 20 })).json()) as { job_id: string; state: string };
	await env.DB.prepare("UPDATE jobs SET state = 'rendering', job_token_sha256 = ?, token_expires_at = ? WHERE id = ?").bind(await sha256Hex("tok"), Date.now() + 3_600_000, r.job_id).run();
	await env.DB.prepare("INSERT INTO pods (id, job_id, gpu_type_id, data_center_id, cost_per_hr, created_at) VALUES ('pod1', ?, 'cpu5c', 'EU-RO-1', 0.5, ?)").bind(r.job_id, Date.now() - 60_000).run();
	return r.job_id;
}

beforeEach(() => {
	env = Object.assign(makeEnv(), { R2_ENDPOINT: R2, R2_KEY_ID: "id", R2_SECRET: "secret", ADMISSION_ENABLED: "0" });
	calls = mockFetch(
		(url, init) => (url === `${R2}/footage/${SHA}` && init.method === "HEAD" ? new Response(null, { status: 200 }) : url.startsWith(`${R2}/footage/`) ? new Response(null, { status: 404 }) : undefined),
		(url, init) => (/runpod\.io\/v[12]\/pods\//.test(url) && init.method === "DELETE" ? Response.json({}) : undefined),
	);
});

describe("style stage", () => {
	it("POST /sync/stage: validates, stores a one-scene plan whose duration is the time limit; TTL follows it", async () => {
		expect((await call("POST", [], { bundle: SHA, skill: "fathom", minutes: 500 })).status).toBe(400);
		expect((await call("POST", [], { bundle: SHA, skill: "fathom", compute: "cpu" })).status).toBe(400);
		const missing = await call("POST", [], { bundle: OUT, skill: "fathom" });
		expect(missing.status).toBe(400);
		expect(await missing.json()).toMatchObject({ error: expect.stringMatching(/not found; run `vf stage`/) });
		const r = (await (await call("POST", [], { bundle: SHA, skill: "fathom", minutes: 20, compute: "gpu" })).json()) as { job_id: string; state: string };
		expect(r.state).toBe("provisioning");
		const row = (await env.DB.prepare("SELECT style, compute, ttl_min, plan_json FROM jobs WHERE id = ?").bind(r.job_id).first<{ style: string; compute: string; ttl_min: number; plan_json: string }>())!;
		expect(row).toMatchObject({ style: "stage", compute: "gpu" });
		expect(row.ttl_min).toBeLessThanOrEqual(41); // 20 min + 20 margin (+ elapsed), not the video formula
		expect(JSON.parse(row.plan_json).scenes[0]).toMatchObject({ template: "bundle", props: { bundle: SHA, skill: "fathom" }, duration_s: 1200 });
	});

	it("the missing bundle's job is released, not left queued for a pod", async () => {
		await call("POST", [], { bundle: OUT, skill: "fathom" });
		expect((await env.DB.prepare("SELECT state FROM jobs").first<{ state: string }>())!.state).toBe("cancelled");
	});

	it("pod: /output signs a PUT link per sha; /result -> done, pod deleted, files readable from GET", async () => {
		const id = await booted();
		expect((await agent(id, "/output", { sha256s: ["nope"] })).status).toBe(400);
		const links = (await (await agent(id, "/output", { sha256s: [OUT, OUT] })).json()) as { links: Record<string, string> };
		expect(Object.keys(links.links)).toEqual([OUT]);
		expect(links.links[OUT]).toMatch(new RegExp(`^${R2}/footage/${OUT}\\?X-Amz-Expires=3600.*X-Amz-Signature=`));
		const files = { "audio/words.json": { sha256: OUT, size: 12 } };
		expect((await agent(id, "/result", { files, seconds: 42 })).status).toBe(200);
		expect(calls.some((c) => /\/pods\/pod1$/.test(c.url) && c.method === "DELETE")).toBe(true);
		const got = (await (await call("GET", [id])).json()) as Record<string, unknown>;
		expect(got).toMatchObject({ state: "done", result: { files, seconds: 42 } });
		expect((await agent(id, "/result", { files, seconds: 42 })).status).toBe(410); // terminal: retry is answered, not re-run
	});

	it("a /result the control plane cannot store fails the job with the reason (never a silent re-run)", async () => {
		const id = await booted();
		await agent(id, "/result", { files: { x: { sha256: "bad", size: 1 } }, seconds: 1 });
		const got = (await (await call("GET", [id])).json()) as Record<string, unknown>;
		expect(got).toMatchObject({ state: "failed", error: expect.stringMatching(/^stage_failed: the stage returned files/) });
	});

	it("a retried POST with the same request_key returns the same job (no second pod)", async () => {
		const a = (await (await call("POST", [], { bundle: SHA, skill: "fathom", request_key: "abcdef123456" })).json()) as { job_id: string };
		const b = (await (await call("POST", [], { bundle: SHA, skill: "fathom", request_key: "abcdef123456" })).json()) as { job_id: string };
		expect(b.job_id).toBe(a.job_id);
		expect((await env.DB.prepare("SELECT COUNT(*) n FROM jobs").first<{ n: number }>())!.n).toBe(1);
	});

	it("a retry after a failed submit submits (never a planless job); a released job's retry still errors", async () => {
		await acquireGpu(env, env.DB, { style: "stage", title: "t", voiceover: { none: true }, chat_key: "stage_retrykey0001" }); // 1st try died before submit
		const r = (await (await call("POST", [], { bundle: SHA, skill: "fathom", request_key: "retrykey0001" })).json()) as { job_id: string };
		expect((await env.DB.prepare("SELECT plan_json FROM jobs WHERE id = ?").bind(r.job_id).first<{ plan_json: string | null }>())!.plan_json).toBeTruthy();
		await call("POST", [], { bundle: OUT, skill: "fathom", request_key: "missing00001" }); // missing bundle -> released
		expect((await call("POST", [], { bundle: OUT, skill: "fathom", request_key: "missing00001" })).status).toBe(400);
	});

	it("the first stage_run heartbeat renews the lease from the command's start", async () => {
		const id = await booted();
		await env.DB.prepare("UPDATE jobs SET token_expires_at = ? WHERE id = ?").bind(Date.now() + 60_000, id).run();
		await agent(id, "/heartbeat", { stage: "stage_run", pct: 0 });
		const j = (await env.DB.prepare("SELECT token_expires_at FROM jobs WHERE id = ?").bind(id).first<{ token_expires_at: number }>())!;
		expect(j.token_expires_at - Date.now()).toBeGreaterThan(39 * 60_000); // 20 min limit + 20 margin
	});

	it("a stage pod lost while its command ran fails the job instead of re-running it (paid side effects)", async () => {
		const id = await booted();
		await env.DB.prepare("UPDATE jobs SET stage = 'stage_run' WHERE id = ?").bind(id).run();
		await env.DB.prepare("UPDATE pods SET hello_at = ?, last_heartbeat_at = ? WHERE id = 'pod1'").bind(Date.now() - 120_000, Date.now() - 120_000).run();
		await watchdog(env, env.DB);
		const j = (await env.DB.prepare("SELECT state, error_json FROM jobs WHERE id = ?").bind(id).first<{ state: string; error_json: string }>())!;
		expect([j.state, JSON.parse(j.error_json).code]).toEqual(["failed", "stage_failed"]);
		expect((await env.DB.prepare("SELECT COUNT(*) n FROM pods").first<{ n: number }>())!.n).toBe(1); // no replacement rented
	});

	it("pod: /result with an error -> failed stage_failed, partial files still returned", async () => {
		const id = await booted();
		const files = { "kie/shot1.png": { sha256: OUT, size: 5 } };
		await agent(id, "/result", { files, seconds: 3, error: "exited 1", log_tail: "kie: 402 out of credits" });
		const got = (await (await call("GET", [id])).json()) as Record<string, unknown>;
		expect(got).toMatchObject({ state: "failed", result: { files }, error: expect.stringMatching(/^stage_failed: exited 1\n.*402 out of credits/) });
	});

	it("only stage jobs post a result (footage jobs may store files); cancel releases a stage job; other jobs are not visible", async () => {
		const id = await booted();
		const v = await acquireGpu(env, env.DB, { style: "footage", title: "t", voiceover: { none: true }, chat_key: "foot1" });
		await env.DB.prepare("UPDATE jobs SET state = 'rendering', job_token_sha256 = ?, token_expires_at = ? WHERE id = ?").bind(await sha256Hex("tok"), Date.now() + 3_600_000, v.job_id).run();
		expect((await agent(v.job_id, "/output", { sha256s: [OUT] })).status).toBe(200); // footage: a host video's style render is stored for reuse
		expect((await agent(v.job_id, "/result", { files: {}, seconds: 1 })).status).toBe(409);
		expect((await call("GET", [v.job_id])).status).toBe(404);
		expect(await (await call("POST", [id, "cancel"])).json()).toEqual({ state: "cancelled" });
	});
});
