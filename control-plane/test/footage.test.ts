// Style "footage": vf footage uploads a bundle to footage/<sha> -> scene 1 props.bundle -> GET /agent/{job}/input/bundle.
import { beforeEach, describe, expect, it } from "vitest";
import { agentApp } from "../src/agent";
import { b2 } from "../src/blobs";
import { sha256Hex } from "../src/db";
import { acquireGpu, submitJob } from "../src/mcp";
import { makeEnv, mockFetch } from "./helpers";

const R2 = "https://acct.r2.cloudflarestorage.com/bucket";
const SHA = "a".repeat(64);
const CLIP = "b".repeat(64);
const manifest = { v: 1, skill: "doomsday", cwd: ".", cmd: ["python3", "skill/scripts/render_edit.py", "job/edit.json"], out: "job/out/final.mp4", files: { "job/footage/src/x.mp4": { sha256: CLIP, size: 9 }, "job/footage/src/y.mp4": { sha256: CLIP, size: 9 } } };
const planOf = (props: Record<string, unknown> = { bundle: SHA, skill: "doomsday" }, n = 1) => ({
	style: "footage", fps: 30, resolution: "1920x1080",
	scenes: Array.from({ length: n }, (_, i) => ({ n: i + 1, template: "bundle", props, duration_s: 1320, narration: "", transition: "cut" })),
});

let env: Env;
let stored: Set<string>;
async function seed(plan: unknown = null) {
	const cols = { id: "j1", chat_key: "k", state: "waiting_for_plan", title: "t", style: "footage", voiceover_json: '{"none":true}', plan_json: plan && JSON.stringify(plan),
		created_at: Date.now(), updated_at: Date.now(), job_token_sha256: await sha256Hex("tok"), token_expires_at: Date.now() + 3_600_000 };
	await env.DB.prepare(`INSERT INTO jobs (${Object.keys(cols).join(", ")}) VALUES (${Object.keys(cols).map(() => "?").join(", ")})`).bind(...Object.values(cols)).run();
}
const get = (path: string, tok = "tok") => agentApp.fetch(new Request(`https://cp.test/agent/j1${path}`, { headers: { Authorization: `Bearer ${tok}` } }), env);

beforeEach(() => {
	env = Object.assign(makeEnv(), { R2_ENDPOINT: R2, R2_KEY_ID: "id", R2_SECRET: "secret" });
	stored = new Set([SHA]);
	mockFetch((url, init) => {
		const m = /\/footage\/([0-9a-f]{64})$/.exec(new URL(url).pathname);
		if (!url.startsWith(R2) || !m) return undefined;
		if (!stored.has(m[1])) return new Response(null, { status: 404 });
		return new Response(init.method === "HEAD" ? null : JSON.stringify(manifest), { status: 200 });
	});
});

describe("style footage", () => {
	it("acquire needs voiceover {none: true}", async () => {
		await expect(acquireGpu(env, env.DB, { style: "footage", title: "t", voiceover: { text: "hi" }, chat_key: "abcd" })).rejects.toThrow(/none: true/);
		expect(await acquireGpu(env, env.DB, { style: "footage", title: "t", voiceover: { none: true }, chat_key: "abce" })).toHaveProperty("job_id");
	});

	it("acquire compute \"gpu\": footage only, stored on the job", async () => {
		await expect(acquireGpu(env, env.DB, { style: "explainer", title: "t", voiceover: { text: "hi" }, chat_key: "gpu1", compute: "gpu" })).rejects.toThrow(/only for style "footage"/);
		const r = await acquireGpu(env, env.DB, { style: "footage", title: "t", voiceover: { none: true }, chat_key: "gpu2", compute: "gpu" });
		expect((await env.DB.prepare("SELECT compute FROM jobs WHERE id = ?").bind(r.job_id).first<{ compute: string }>())!.compute).toBe("gpu");
	});

	it("submit_job: one scene, a bundle sha and a skill; the bundle must exist", async () => {
		await seed();
		const s = b2(env);
		expect(await submitJob(env.DB, "j1", planOf(undefined, 2), env.OAUTH_KV, s)).toMatchObject({ error: expect.stringMatching(/exactly one scene/) });
		expect(await submitJob(env.DB, "j1", planOf({ bundle: "x", skill: "Doom!" }), env.OAUTH_KV, s)).toMatchObject({ error: expect.stringMatching(/props\.bundle[\s\S]*props\.skill/) });
		expect(await submitJob(env.DB, "j1", planOf({ bundle: CLIP, skill: "doomsday" }), env.OAUTH_KV, s)).toMatchObject({ error: expect.stringMatching(/not found/) });
		expect(await submitJob(env.DB, "j1", planOf(), env.OAUTH_KV, s)).toMatchObject({ state: "rendering" });
	});

	it("GET /input/bundle: manifest + one signed link per distinct file sha; 404 when the bundle is gone", async () => {
		await seed(planOf());
		expect((await get("/input/bundle", "wrong")).status).toBe(401);
		const r = (await (await get("/input/bundle")).json()) as { manifest: typeof manifest; links: Record<string, string> };
		expect(r.manifest).toEqual(manifest);
		expect(Object.keys(r.links)).toEqual([CLIP]);
		expect(r.links[CLIP]).toMatch(new RegExp(`^${R2}/footage/${CLIP}\\?X-Amz-Expires=3600.*X-Amz-Signature=`));
		stored.clear();
		expect((await get("/input/bundle")).status).toBe(404);
	});

	it("style cache (vf footage --host): the pod records its stored style render; a lookup returns it while the object exists", async () => {
		await seed(planOf());
		const KEY = "c".repeat(64), MP4 = "d".repeat(64);
		const cache = new Map<string, string>();
		mockFetch((url, init) => {
			const u = new URL(url);
			const sc = /\/style-cache\/([0-9a-f]{64})$/.exec(u.pathname);
			if (url.startsWith(R2) && sc) {
				if (init.method === "PUT") { // aws4fetch sends a Request (its body is not visible here): record what was put where
					cache.set(sc[1], JSON.stringify({ sha256: MP4 }));
					return new Response(null, { status: 200 });
				}
				return cache.has(sc[1]) ? new Response(cache.get(sc[1]), { status: 200 }) : new Response(null, { status: 404 });
			}
			const m = /\/footage\/([0-9a-f]{64})$/.exec(u.pathname);
			if (!url.startsWith(R2) || !m) return undefined;
			return stored.has(m[1]) ? new Response(null, { status: 200, headers: { "Content-Length": "4242" } }) : new Response(null, { status: 404 });
		});
		const post = (path: string, body: unknown) => agentApp.fetch(new Request(`https://cp.test/agent/j1${path}`, { method: "POST", headers: { Authorization: "Bearer tok", "Content-Type": "application/json" }, body: JSON.stringify(body) }), env);
		const links = (await (await post("/output", { sha256s: [MP4] })).json()) as { links: Record<string, string> };
		expect(links.links[MP4]).toMatch(new RegExp(`^${R2}/footage/${MP4}\\?X-Amz-Expires=3600`));
		expect((await post("/style-cache", { key: KEY, sha256: MP4 })).status).toBe(400); // not uploaded yet
		stored.add(MP4);
		expect(await (await post("/style-cache", { key: KEY, sha256: MP4 })).json()).toEqual({ ok: true });
		const { styleCacheGet } = await import("../src/blobs");
		expect(await styleCacheGet(b2(env)!, KEY)).toEqual({ sha256: MP4, size: 4242 });
		expect(await styleCacheGet(b2(env)!, "e".repeat(64))).toBeNull();
		stored.delete(MP4); // the render was cleaned up: the pointer no longer counts
		expect(await styleCacheGet(b2(env)!, KEY)).toBeNull();
		// what styleCachePut writes: {sha256, size} at style-cache/<key> (a plain fake store, bodies visible)
		const { styleCachePut } = await import("../src/blobs");
		const puts: [string, string][] = [];
		const fake = { base: "https://s", client: { fetch: async (u: string, i: RequestInit = {}) => (i.method === "PUT" ? (puts.push([u, String(i.body)]), new Response(null)) : new Response(null, { headers: { "Content-Length": "7" } })) } };
		expect(await styleCachePut(fake as never, KEY, MP4)).toBeNull();
		expect(puts[0][0]).toBe(`https://s/style-cache/${KEY}`);
		expect(JSON.parse(puts[0][1])).toMatchObject({ sha256: MP4, size: 7 });
		expect(await styleCachePut(fake as never, "bad", MP4)).toMatch(/sha256 hex/);
	});
});

import { runMinFor } from "../src/mcp";
import { it as it2, expect as expect2 } from "vitest";
it2("footage renders get at least 2 h of pod lease; registry and stage leases are unchanged", () => {
	expect2(runMinFor("footage", 195)).toBe(120); // a 3-min skill video (+ host composite) took 33 min
	expect2(runMinFor("footage", 24 * 60)).toBe(3 * (30 + 10 * 21));
	expect2(runMinFor("flatglow", 195)).toBe(40);
	expect2(runMinFor("stage", 1200)).toBe(40);
});
