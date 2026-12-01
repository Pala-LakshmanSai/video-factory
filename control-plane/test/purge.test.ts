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
