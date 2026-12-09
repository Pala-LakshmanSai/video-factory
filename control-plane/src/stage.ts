// Style "stage" from the CLI (`vf stage`, docs/KIT_WORKFLOW.md "Pod stages"): one call rents a pod for a skill's
// compute stage, the CLI polls it and downloads the returned files. Behind /sync auth (owner GitHub token or access key).
//   POST /sync/stage {bundle, skill, title, minutes?, compute?, warm?, project?} -> {job_id, state}
//   GET  /sync/stage/<job | task>                                          -> {state, stage, pct, cost_usd, error?, result?}
//   POST /sync/stage/<job | task>/cancel                                   -> {state}
// Warm workbench (warm: true with a project, the CLI's default since 2026-12-07): the stage runs as a task (t_<hex>) on
// a pod kept for that job folder. The next `vf stage` of the same folder (same person, same compute) that finds the
// pod idle runs on it at once instead of renting and booting another (~2-4 min each); the pod ends after WARM_IDLE_MIN
// without a task (the pod agent asks GET /next-task; the reaper closes a bench whose pod went quiet). A busy bench is
// never queued behind: that call rents its own pod. The final video is never a stage (one GPU job per video, pref #3).
// An older pod agent (no `warm` in its /result) ends the job after the first task, exactly as before.
import { waitUntil } from "cloudflare:workers";
import type { ScenePlan } from "../../packages/contract/src/index";
import { b2 } from "./blobs";
import { activePod, getJob, jobCost, logEvent, now, randomId, updateJob, type JobRow } from "./db";
import { acquireGpu, release, submitJob } from "./mcp";
import { retirePod, SELECT_BUDGET_MS, selectAndCreate } from "./selector";
import { isTerminal } from "./state";

const bad = (msg: string, status = 400) => Response.json({ error: msg }, { status });
const JOB = /^j_[0-9a-f]{16}$/;
const TASK = /^t_[0-9a-f]{16}$/;
export const WARM_IDLE_MIN = 10;

/** The scene_plan of a stage job: one scene whose duration is the command's time limit. */
export const stagePlan = (bundle: string, skill: string, minutes: number, warm = false): ScenePlan => ({
	style: "stage", fps: 30, resolution: "1920x1080",
	scenes: [{ n: 1, template: "bundle", props: { bundle, skill, ...(warm ? { warm: true, idle_min: WARM_IDLE_MIN } : {}) }, duration_s: minutes * 60, narration: "", transition: "cut" }],
});

export interface TaskRow {
	id: string; job_id: string; seq: number; bundle: string; skill: string; title: string; minutes: number; request_key: string | null;
	state: "queued" | "running" | "done" | "failed" | "cancelled"; result_json: string | null; error: string | null;
	created_at: number; started_at: number | null; ended_at: number | null;
}
const getTask = (db: D1Database, id: string) => db.prepare("SELECT * FROM stage_tasks WHERE id = ?").bind(id).first<TaskRow>();
const taskByKey = (db: D1Database, key: string) => db.prepare("SELECT * FROM stage_tasks WHERE request_key = ?").bind(key).first<TaskRow>();
const OPEN = "('queued','running')";

/** The idle warm benches for this folder/person/compute (live pod, no task queued or running), newest first. Concurrent
 *  `vf stage` calls of one folder (4 source ranges at once) each try them in turn, so a call that loses the newest bench
 *  to another still takes the next idle one instead of renting a new pod. */
async function idleBenches(db: D1Database, project: string, by: string, compute: string | null) {
	return db
		.prepare(
			`SELECT j.* FROM jobs j WHERE j.style = 'stage' AND j.warm = 1 AND j.state = 'rendering' AND j.project = ? AND j.created_by IS ? AND j.compute IS ?
			 AND j.stage = 'warm_idle' AND EXISTS (SELECT 1 FROM pods p WHERE p.job_id = j.id AND p.deleted_at IS NULL AND p.delete_reason IS NULL)
			 AND NOT EXISTS (SELECT 1 FROM stage_tasks t WHERE t.job_id = j.id AND t.state IN ${OPEN}) ORDER BY j.updated_at DESC LIMIT 8`,
		)
		.bind(project, by, compute)
		.all<JobRow>()
		.then((r) => r.results);
}

/** The task's share of the pod: from its start (the first task: from the job's creation, boot included) to its end. */
async function taskCost(db: D1Database, t: TaskRow, job: JobRow) {
	const pod = await db.prepare("SELECT cost_per_hr FROM pods WHERE job_id = ? ORDER BY created_at DESC LIMIT 1").bind(job.id).first<{ cost_per_hr: number }>();
	const from = t.seq === 1 ? job.created_at : (t.started_at ?? now());
	const s = Math.max(0, ((t.ended_at ?? now()) - from) / 1000);
	return Math.round(((s * (pod?.cost_per_hr ?? 0)) / 3600) * 10000) / 10000;
}

/**
 * End a bench whose pod has nothing to do: done (fenced: still rendering, no open task), cost recorded, pod deleted
 * last. Returns false when a task arrived meanwhile (the bench stays).
 */
export async function closeBench(env: Env, db: D1Database, jobId: string, reason: string, defer: (p: Promise<unknown>) => void = () => {}) {
	const won = await db
		.prepare(`UPDATE jobs SET state = 'done', updated_at = ? WHERE id = ? AND style = 'stage' AND warm = 1 AND state = 'rendering' AND NOT EXISTS (SELECT 1 FROM stage_tasks WHERE job_id = ? AND state IN ${OPEN})`)
		.bind(now(), jobId, jobId)
		.run();
	if (!won.meta.changes) return false;
	await logEvent(db, jobId, "state", { from: "rendering", to: "done", reason });
	await updateJob(db, jobId, await jobCost(db, jobId));
	const pod = await activePod(db, jobId);
	if (pod) {
		const retire = retirePod(env, db, jobId, pod.id, `bench_${reason}`).then(async () => updateJob(db, jobId, await jobCost(db, jobId)));
		defer(retire);
		await retire;
	}
	return true;
}

/** Reaper: benches idle past WARM_IDLE_MIN + 5 (their pod stopped asking for work) are closed. */
export async function closeIdleBenches(env: Env, db: D1Database) {
	const cutoff = now() - (WARM_IDLE_MIN + 5) * 60_000;
	const rows = (
		await db
			.prepare(
				`SELECT j.id FROM jobs j WHERE j.style = 'stage' AND j.warm = 1 AND j.state = 'rendering' AND j.stage = 'warm_idle'
				 AND NOT EXISTS (SELECT 1 FROM stage_tasks t WHERE t.job_id = j.id AND (t.state IN ${OPEN} OR t.ended_at > ?)) LIMIT 10`,
			)
			.bind(cutoff)
			.all<{ id: string }>()
	).results;
	for (const r of rows) await closeBench(env, db, r.id, "idle");
}

/** Queue a task on an idle bench; null when none (or the bench closed under us). */
async function onBench(db: D1Database, bench: JobRow, b: { bundle: string; skill: string; title: string; minutes: number; key: string | null }) {
	const id = randomId("t_");
	const seq = ((await db.prepare("SELECT MAX(seq) AS n FROM stage_tasks WHERE job_id = ?").bind(bench.id).first<{ n: number | null }>())?.n ?? 0) + 1;
	// Inserted only while the bench is still open and idle (one statement), so a closing bench never takes a task.
	const r = await db
		.prepare(
			`INSERT INTO stage_tasks (id, job_id, seq, bundle, skill, title, minutes, request_key, state, created_at)
			 SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ? WHERE EXISTS (SELECT 1 FROM jobs WHERE id = ? AND state = 'rendering')
			 AND NOT EXISTS (SELECT 1 FROM stage_tasks WHERE job_id = ? AND state IN ${OPEN})`,
		)
		.bind(id, bench.id, seq, b.bundle, b.skill, b.title, b.minutes, b.key, now(), bench.id, bench.id)
		.run()
		.catch(() => ({ meta: { changes: 0 } }));
	if (!r.meta.changes) return null;
	await logEvent(db, bench.id, "stage_task", { task: id, seq, skill: b.skill });
	return id;
}

export async function stageRoute(req: Request, e: Env, parts: string[], defer: (p: Promise<unknown>) => void = waitUntil, by = "unknown", client: string | null = null): Promise<Response> {
	const [id, action] = parts;
	if (!id && req.method === "POST") {
		const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
		const minutes = Number(b.minutes ?? 30);
		if (!(minutes >= 1 && minutes <= 180)) return bad("minutes must be 1..180 (the command's time limit)");
		if (b.compute !== undefined && b.compute !== "gpu") return bad('compute must be "gpu" or left out');
		const title = String(b.title ?? `stage ${b.skill}`).slice(0, 200);
		const rk = typeof b.request_key === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(b.request_key) ? b.request_key : null;
		const project = typeof b.project === "string" && b.project ? b.project.slice(0, 300) : null;
		const warm = b.warm === true && !!project;
		const bundle = String(b.bundle ?? ""), skill = String(b.skill ?? "");
		if (warm) {
			// A retried POST (response lost) finds its task; else an idle bench of this folder takes it with no new pod.
			const prev = rk ? await taskByKey(e.DB, rk) : null;
			if (prev) return Response.json({ job_id: prev.id, state: "rendering", warm: true, bench: prev.job_id });
			if (/^[0-9a-f]{64}$/.test(bundle)) {
				for (const bench of await idleBenches(e.DB, project!, by, b.compute === "gpu" ? "gpu" : null)) {
					const t = await onBench(e.DB, bench, { bundle, skill, title, minutes, key: rk });
					if (t) return Response.json({ job_id: t, state: "rendering", warm: true, bench: bench.id, reused: true });
				}
			}
		}
		let job;
		try {
			// The client's request key makes a retried POST (response lost) find the same job instead of renting a second pod.
			const key = rk ? `stage_${rk}` : randomId("stage_");
			job = await acquireGpu(e, e.DB, { style: "stage", title, voiceover: { none: true }, chat_key: key, by, client, brief: typeof b.brief === "string" ? b.brief.slice(0, 1000) : undefined, project: project ?? undefined, ...(b.compute ? { compute: "gpu" as const } : {}) });
		} catch (err) {
			return bad((err as Error).message, 409);
		}
		// Warm: the job is a bench and this call its first task (the plan's bundle). The task id is what the CLI follows.
		let task: string | null = null;
		if (warm) {
			await e.DB.prepare("UPDATE jobs SET warm = 1 WHERE id = ?").bind(job.job_id).run();
			const have = await e.DB.prepare("SELECT id FROM stage_tasks WHERE job_id = ? AND seq = 1").bind(job.job_id).first<{ id: string }>();
			task = have?.id ?? randomId("t_");
			if (!have)
				await e.DB.prepare("INSERT INTO stage_tasks (id, job_id, seq, bundle, skill, title, minutes, request_key, state, created_at, started_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, 'running', ?, ?) ON CONFLICT DO NOTHING")
					.bind(task, job.job_id, bundle, skill, title, minutes, rk, now(), now()).run();
		}
		const out = (state: string) => Response.json(task ? { job_id: task, state, warm: true, bench: job.job_id } : { job_id: job.job_id, state });
		if (!job.created) {
			// The retry of a request that already got this far: report the job if its plan is in; a released one (missing
			// bundle) fails again with the reason; one whose submit failed goes on to submit (compare-and-set safe).
			const prev = await getJob(e.DB, job.job_id);
			if (prev?.state === "cancelled" || prev?.state === "failed") return bad(`stage job ${job.job_id} already ${prev.state}; check the bundle and run vf stage again`);
			if (prev?.plan_json) return out(prev.state);
		}
		const sub = await submitJob(e.DB, job.job_id, stagePlan(bundle, skill, minutes, warm), e.OAUTH_KV, b2(e));
		if ("error" in sub) {
			await release(e, e.DB, job.job_id, defer);
			if (task) await e.DB.prepare("UPDATE stage_tasks SET state = 'cancelled', error = ?, ended_at = ? WHERE id = ?").bind(String(sub.error), now(), task).run();
			return bad(String(sub.error));
		}
		if (job.state === "provisioning") defer(selectAndCreate(e, e.DB, job.job_id, { budgetMs: SELECT_BUDGET_MS }).then(() => undefined)); // watchdog retries a lost one
		return out(sub.state);
	}
	if (TASK.test(id ?? "")) return taskRoute(req, e, id, action, defer);
	if (!JOB.test(id ?? "")) return bad("not found", 404);
	const job = await getJob(e.DB, id);
	if (!job || job.style !== "stage") return bad(`no stage job ${id}`, 404);
	if (action === "cancel" && req.method === "POST") return Response.json(await release(e, e.DB, id, defer));
	if (!action && req.method === "GET") {
		const err = job.error_json ? (JSON.parse(job.error_json) as { code: string; message: string }) : null;
		return Response.json({
			state: job.state, stage: job.stage, pct: job.pct, cost_usd: job.cost_usd, gpu: job.gpu_label, ...(job.eta_s != null ? { eta_s: job.eta_s } : {}),
			...(err ? { error: `${err.code}: ${err.message}` } : {}),
			...(job.result_json ? { result: JSON.parse(job.result_json) } : {}),
		});
	}
	return bad("not found", 404);
}

/** GET/cancel a warm task: its own state once it ended; before that the bench's (booting, rendering) or, if the bench
 *  ended first, failed with the bench's reason. */
async function taskRoute(req: Request, e: Env, id: string, action: string | undefined, defer: (p: Promise<unknown>) => void) {
	const t = await getTask(e.DB, id);
	const job = t ? await getJob(e.DB, t.job_id) : null;
	if (!t || !job) return bad(`no stage task ${id}`, 404);
	if (action === "cancel" && req.method === "POST") {
		if (t.state === "queued") await e.DB.prepare("UPDATE stage_tasks SET state = 'cancelled', ended_at = ? WHERE id = ? AND state = 'queued'").bind(now(), id).run();
		else if (t.state === "running") {
			// a running command is stopped the only safe way: the bench's pod is deleted
			await e.DB.prepare("UPDATE stage_tasks SET state = 'cancelled', ended_at = ? WHERE id = ? AND state = 'running'").bind(now(), id).run();
			await release(e, e.DB, job.id, defer);
		}
		return Response.json({ state: (await getTask(e.DB, id))!.state });
	}
	if (action || req.method !== "GET") return bad("not found", 404);
	const base = { gpu: job.gpu_label, warm: true, bench: job.id, seq: t.seq };
	if (["done", "failed", "cancelled"].includes(t.state))
		return Response.json({ ...base, state: t.state, stage: null, pct: 100, cost_usd: await taskCost(e.DB, t, job), ...(t.error ? { error: `stage_failed: ${t.error}` } : {}), ...(t.result_json ? { result: JSON.parse(t.result_json) } : {}) });
	if (isTerminal(job.state)) {
		const err = job.error_json ? (JSON.parse(job.error_json) as { code: string; message: string }) : null;
		return Response.json({ ...base, state: job.state === "cancelled" ? "cancelled" : "failed", pct: 0, cost_usd: await taskCost(e.DB, t, job), error: err ? `${err.code}: ${err.message}` : `the workbench pod ended (${job.state}) before this task finished; run vf stage again` });
	}
	const live = t.state === "running";
	return Response.json({ ...base, state: live ? (job.state === "rendering" ? "rendering" : job.state) : "rendering", stage: live ? job.stage : "waiting for the workbench", pct: live ? job.pct : 0, cost_usd: await taskCost(e.DB, t, job), ...(live && job.eta_s != null ? { eta_s: job.eta_s } : {}) });
}
