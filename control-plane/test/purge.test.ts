import { expect, it } from "vitest";
import { purgePreviews } from "../src/reaper";
import { makeDb } from "./helpers";

it("purgePreviews drops frames of jobs ended over a day ago, keeps open and recent ones", async () => {
	const db = makeDb();
	const day = 24 * 3600_000;
	const jobs: [string, string, number][] = [["old", "done", Date.now() - 2 * day], ["recent", "failed", Date.now() - 3600_000], ["open", "preview_ready", Date.now() - 2 * day]];
	for (const [id, state, t] of jobs) {
		await db.prepare("INSERT INTO jobs (id, chat_key, state, title, style, voiceover_json, created_at, updated_at) VALUES (?, ?, ?, 't', 'explainer', '{}', ?, ?)").bind(id, id, state, t, t).run();
		await db.prepare("INSERT INTO previews (job_id, round, scene, idx, jpeg) VALUES (?, 1, 1, 0, x'ff')").bind(id).run();
	}
	await purgePreviews(db);
	const left = (await db.prepare("SELECT job_id FROM previews ORDER BY job_id").all<{ job_id: string }>()).results.map((r) => r.job_id);
	expect(left).toEqual(["open", "recent"]);
});

it("footage storage gc: objects unused for 14 days go, newer ones stay, at most `limit` per run; a re-used one is touched", async () => {
	const { blobGc, blobRoute } = await import("../src/blobs");
	const day = 86400_000;
	const sha = (c: string) => c.repeat(64);
	const obj = (k: string, ageDays: number) => `<Contents><Key>footage/${sha(k)}</Key><LastModified>${new Date(Date.now() - ageDays * day).toISOString()}</LastModified><Size>100</Size></Contents>`;
	const calls: { url: string; method: string; headers: Record<string, string> }[] = [];
	const store = {
		base: "https://acct.r2.cloudflarestorage.com/vf",
		client: {
			fetch: async (url: string, init: RequestInit = {}) => {
				calls.push({ url, method: init.method ?? "GET", headers: (init.headers ?? {}) as Record<string, string> });
				if (url.includes("list-type=2")) return new Response(`<ListBucketResult>${obj("a", 20)}${obj("b", 2)}${obj("c", 30)}</ListBucketResult>`);
				return new Response(null, { status: 200 });
			},
			sign: async (u: string) => ({ url: u }),
		},
	} as unknown as Parameters<typeof blobGc>[1];
	const r = await blobGc(makeDb(), store, 14, false, "footage", 1);
	expect(r).toMatchObject({ deleted: 1, kept: 2, complete: true });
	expect(calls.filter((c) => c.method === "DELETE").map((c) => c.url)).toEqual([`${store.base}/footage/${sha("a")}`]);

	calls.length = 0;
	const res = await blobRoute(new Request("https://x/sync/footage/up", { method: "POST" }), store, [sha("b"), "upload"], "footage");
	expect(await res.json()).toMatchObject({ exists: true });
	const put = calls.find((c) => c.method === "PUT")!;
	expect(put.headers["x-amz-copy-source"]).toBe(`/vf/footage/${sha("b")}`);
});

it("footage-batch: one request checks up to 20 objects (stored ones touched, missing ones get a PUT link)", async () => {
	const { footageBatch } = await import("../src/blobs");
	const sha = (c: string) => c.repeat(64);
	const calls: { url: string; method: string }[] = [];
	const store = {
		base: "https://acct.r2.cloudflarestorage.com/vf",
		client: {
			fetch: async (url: string, init: RequestInit = {}) => {
				calls.push({ url, method: init.method ?? "GET" });
				return new Response(null, { status: init.method === "HEAD" && url.endsWith(sha("b")) ? 404 : 200 });
			},
			sign: async (u: string) => ({ url: u }),
		},
	} as unknown as Parameters<typeof footageBatch>[0];
	const r = (await (await footageBatch(store, { shas: [sha("a"), sha("b")], checksum: true })).json()) as { results: Record<string, { exists: boolean; url?: string }> };
	expect(r.results[sha("a")]).toEqual({ exists: true });
	expect(r.results[sha("b")]).toMatchObject({ exists: false, checksum: true });
	expect(r.results[sha("b")].url).toContain(`/footage/${sha("b")}`);
	expect(calls.filter((c) => c.method === "PUT").map((c) => c.url)).toEqual([`${store.base}/footage/${sha("a")}`]); // the touch
	expect((await footageBatch(store, { shas: Array(21).fill(sha("a")) })).status).toBe(400);
});
