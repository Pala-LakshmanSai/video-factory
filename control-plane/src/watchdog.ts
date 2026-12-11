// Every-minute cron (Prompt 4a): queue, boot timeout, heartbeat loss, stranded jobs, budget, dev pods.
import { CONSTANTS, MAX_COST_PER_JOB_USD, MAX_PODS_AT_ONCE, MAX_REPLACEMENTS } from "./config";
import { getJob, jobCost, logEvent, markPodDeleted, now, plan, writeCost, type JobRow, type PodRow } from "./db";
import { costCapFor } from "../../packages/contract/src/index";
import { alert } from "./alerts";
import { WARM_IDLE_MIN } from "./stage";
import { busySlots } from "./mcp";
import { deletePod, podAbsent } from "./runpod";
import { hasFault } from "./faults";
import { failJob, retirePod, selectAndCreate } from "./selector";
import { canTransition, cancelJob, isTerminal, transition } from "./state";
import { verify } from "./agent";

const DELETE_STUCK_ALERT_MS = 10 * 60_000;
const LIVE_STATES = ["waiting_for_plan", "rendering", "preview_ready", "rerendering", "final_render", "uploading", "verifying"];
const POD_STATES = ["booting", ...LIVE_STATES];
// Only for a verifying job whose pod is gone or heartbeat-dead (a heartbeating verifier is never touched here):
const DONE_IN_FLIGHT_MS = 2 * 60_000; // since entering verifying: the pod's own /done may still be running -> wait
const VERIFY_GIVE_UP_MS = 15 * 60_000; // since entering verifying: persisted upload still unverifiable -> replace (re-render)

/** One bad row must not stop the tick: log it and move on to the next job/pod. */
async function each<T extends { id: string }>(items: T[], what: string, fn: (x: T) => Promise<unknown>) {
	for (const x of items) {
		try {
			await fn(x);
		} catch (e) {
			console.error(`watchdog ${what} ${x.id}:`, e);
		}
	}
}

/** Selector runs (admissions + queue promotions) per watchdog tick. */
export const ADMISSIONS_PER_TICK = 6;

export async function watchdog(env: Env, db: D1Database) {
	const t = now();

	// 0. Deletes RunPod never confirmed: retry until it does (pod stays tracked meanwhile).
	const pending = (await db.prepare("SELECT * FROM pods WHERE deleted_at IS NULL AND delete_reason IS NOT NULL").all<PodRow>()).results;
	await each(pending, "pending_delete", async (p) => {
		await deletePod(env, p.id).catch(() => false);
		// Cleared only on direct provider absence (GET -> 404 / TERMINATED), never on a 204 or a list omission.
		if (await podAbsent(env, p.id)) {
			await markPodDeleted(db, p.id, p.delete_reason!);
			return;
		}
		// Still billing. Alert once when it has been failing for 10 min (e.g. a cluster pod: v2 409).
		const first = await db
			.prepare("SELECT MIN(ts) AS ts, SUM(kind = 'delete_stuck') AS alerted FROM events WHERE job_id = ? AND kind IN ('delete_failed','delete_stuck') AND data_json LIKE ?")
			.bind(p.job_id, `%"pod":"${p.id}"%`)
			.first<{ ts: number | null; alerted: number | null }>();
		if (first?.ts && t - first.ts > DELETE_STUCK_ALERT_MS && !first.alerted) {
			await logEvent(db, p.job_id, "delete_stuck", { pod: p.id, reason: p.delete_reason });
			await alert(env, db, `pod ${p.id} could not be deleted for ${Math.round((t - first.ts) / 60000)} min and may still be billing: delete it in the RunPod console`, p.job_id);
		}
	});

	// 1. Live pods: dev cleanup, boot timeout, heartbeat loss.
	const pods = (await db.prepare("SELECT * FROM pods WHERE deleted_at IS NULL AND delete_reason IS NULL").all<PodRow>()).results;
	await each(pods, "pod", async (pod) => {
		const job = await getJob(db, pod.job_id);
		if (!job || isTerminal(job.state)) return; // reaper's job
		if (job.dev_mode === "dummy" && t - pod.created_at > 60_000) {
			// Terminal first, pod last (same order as failJob/release): a deleted pod must never back a live job.
			await cancelJob(db, job.id, { reason: "dev_dummy_done" });
			await retirePod(env, db, job.id, pod.id, "dev_dummy_60s");
			return;
		}
		if (!pod.hello_at && t - pod.created_at > CONSTANTS.BOOT_TIMEOUT_S * 1000) {
			await replacePod(env, db, job, pod, "boot_timeout");
			return;
		}
		const last = pod.last_heartbeat_at ?? pod.hello_at;
		if (last && LIVE_STATES.includes(job.state) && t - last > CONSTANTS.HEARTBEAT_DEAD_S * 1000) {
			await replacePod(env, db, job, pod, "heartbeat_lost");
		}
	});

	// 1b. Stranded jobs: in a pod state with no undeleted pod (the reaper marked it gone or TTL-deleted it, or a
	//     replacement lost a race). Delete-pending pods count as undeleted, so nothing starts while one may bill.
	//     No create can be in flight here (a claim is only taken in provisioning/retrying); checked anyway.
	const stranded = (
		await db
			.prepare(
				`SELECT * FROM jobs j WHERE state IN (${POD_STATES.map(() => "?").join(",")}) AND create_claim IS NULL
				 AND NOT EXISTS (SELECT 1 FROM pods p WHERE p.job_id = j.id AND p.deleted_at IS NULL)`,
			)
			.bind(...POD_STATES)
			.all<JobRow>()
	).results;
	await each(stranded, "stranded", async (job) => {
		// recover() resumes verification first for a verifying job whose upload is recorded.
		await logEvent(db, job.id, "pod_missing", { state: job.state });
		await recover(env, db, job.id, "pod_missing");
	});

	// 2. Budget (cost so far, live pods billed to now).
	// IN over the open states (jobs_state index), never NOT IN: the table only grows and this runs every minute.
	const open = ["provisioning", "retrying", ...POD_STATES];
	const active = (await db.prepare(`SELECT * FROM jobs WHERE state IN (${open.map(() => "?").join(",")})`).bind(...open).all<JobRow>()).results;
	await each(active, "budget", async (job) => {
		const c = await jobCost(db, job.id);
		await writeCost(db, job.id, c);
		const p = plan(job);
		let limitS = p?.scenes ? p.scenes.reduce((a, s) => a + s.duration_s, 0) : null;
		// warm workbench (vf stage): every task's own time limit plus an idle wait after each counts, not just the first's
		if (job.warm) {
			const t = await db.prepare("SELECT COALESCE(SUM(minutes), 0) AS m, COUNT(*) AS n FROM stage_tasks WHERE job_id = ?").bind(job.id).first<{ m: number; n: number }>();
			if (t?.n) limitS = (t.m + t.n * WARM_IDLE_MIN) * 60;
		}
		const cap = limitS !== null ? costCapFor(limitS) : MAX_COST_PER_JOB_USD;
		// time spent waiting at preview_ready (review, approve) is not render work: it does not count against the cap
		// (doomsday j_da776324 failed "$4.7518 > $4.75" at preview_ready, 2026-12-09). The job's TTL still ends an idle wait.
		const waited = c.cost_usd > cap ? await previewWaitCost(db, job) : 0;
		const counted = Math.round((c.cost_usd - waited) * 10000) / 10000;
		if (counted > cap) await failJob(env, db, job, "budget", `$${counted} > $${cap}${waited ? ` (not counting $${Math.round(waited * 10000) / 10000} at preview_ready)` : ""}`);
	});

	// 3. Admissions: held jobs (create claim set) are re-checked every minute; unclaimed ones are retried 90 s after
	//    their last selector attempt (admission_at), never judged by updated_at, which cost writes bump.
	const stuck = (
		await db
			.prepare(
				"SELECT id FROM jobs WHERE state IN ('provisioning','retrying') AND (create_claim IS NOT NULL OR COALESCE(admission_at, created_at) < ?) ORDER BY COALESCE(admission_at, created_at) LIMIT ?",
			)
			.bind(t - 90_000, ADMISSIONS_PER_TICK)
			.all<{ id: string }>()
	).results;
	// Capped per tick, oldest first: each selection makes several RunPod calls, and one Worker run has a subrequest
	// cap (16 jobs at once overran it). The rest wait a minute; every job keeps getting its turn.
	// Every attempt moves the job to the back of the line: a held job (pending delete, unknown create) must not take
	// a slot every tick ahead of jobs that could start.
	await each(stuck, "admission", async (j) => {
		await db.prepare("UPDATE jobs SET admission_at = ? WHERE id = ?").bind(t, j.id).run();
		return selectAndCreate(env, db, j.id);
	});
	let budget = ADMISSIONS_PER_TICK - stuck.length;

	// 4. Queue: promote oldest queued jobs while there are free slots.
	const queued = (await db.prepare("SELECT * FROM jobs WHERE state = 'queued' ORDER BY created_at").all<JobRow>()).results;
	for (const job of queued) {
		if (budget-- <= 0 || (await busySlots(db)) >= MAX_PODS_AT_ONCE) break;
		try {
			await transition(db, job, "provisioning", { reason: "slot_free" });
			await selectAndCreate(env, db, job.id);
		} catch (e) {
			console.error(`watchdog queue ${job.id}:`, e);
		}
	}
}

/**
 * Boot timeout: DELETE, skip that data center for this job, select again (does not count as a replacement).
 * Heartbeat loss: DELETE, new pod with the same plan; more than MAX_REPLACEMENTS -> failed (pod_replacements).
 */
async function replacePod(env: Env, db: D1Database, job: JobRow, pod: PodRow, reason: "boot_timeout" | "heartbeat_lost") {
	// Upload recorded: finish verifying it instead of paying for a re-render.
	if (await resumeVerify(env, db, job, now())) return;
	// Not confirmed deleted -> leave the pod tracked and active, and do NOT start a replacement: two live pods
	// for one job is worse than a minute's delay. The next tick sees the same condition and tries again.
	if (!(await deletePod(env, pod.id).catch(() => false))) {
		await logEvent(db, job.id, "delete_failed", { pod: pod.id, reason });
		return;
	}
	await markPodDeleted(db, pod.id, reason);
	await logEvent(db, job.id, reason, { pod: pod.id, dc: pod.data_center_id });
	await recover(env, db, job.id, reason, pod);
}

/**
 * The job's pod is confirmed gone: send it to retrying and select again. ONE conditional UPDATE, fenced on the row
 * as read (state, drive_file_id, attempts, skip_dcs) + no undeleted pod + no create claim, publishes the state AND
 * every recovery constraint together: the failed data center appended to skip_dcs (boot timeout), attempts + 1 (a
 * lost pod), admission_at = now, and, when attempts would exceed MAX_REPLACEMENTS, state 'failed' instead of
 * 'retrying'. So no overlapping admission can see 'retrying' without the constraints, and a stale caller (another
 * tick already got a replacement accepted) changes nothing.
 */
async function recover(env: Env, db: D1Database, jobId: string, reason: "boot_timeout" | "heartbeat_lost" | "pod_missing", pod?: PodRow) {
	const lost = reason === "boot_timeout" ? 0 : 1;
	for (let i = 0; i < 20; i++) {
		const cur = await getJob(db, jobId);
		if (!cur || !canTransition(cur.state, "retrying")) return; // terminal, or already retrying/provisioning
		// A /done may have claimed the upload (uploading -> verifying) while the pod was being deleted: re-checked
		// on every fresh read, and the UPDATE is fenced on the same state + drive_file_id, so a claim landing after
		// this check makes it lose and loop back here.
		if (await resumeVerify(env, db, cur, now())) return;
		if (cur.dev_mode === "bench") {
			if (await hasLivePod(db, jobId)) return;
			await cancelJob(db, jobId, { reason });
			return;
		}
		const skip = JSON.parse(cur.skip_dcs) as string[];
		if (!lost && pod?.data_center_id && !skip.includes(pod.data_center_id)) skip.push(pod.data_center_id);
		const attempts = cur.attempts + lost;
		// A stage pod lost after its command started is not re-run: the command may have paid side effects (Kie, Suno).
		// A warm workbench (vf stage) that already ran a task is never re-run either: a replacement would start its first task again.
		const benchRan = cur.style === "stage" && !!cur.warm && !!(await db.prepare("SELECT 1 FROM stage_tasks WHERE job_id = ? AND state IN ('done','failed')").bind(jobId).first().catch(() => null));
		const stageRan = cur.style === "stage" && lost === 1 && (["stage_run", "stage_upload", "warm_idle"].includes(cur.stage ?? "") || benchRan);
		const fail = attempts > MAX_REPLACEMENTS || stageRan;
		const to = fail ? "failed" : "retrying";
		const error = stageRan
			? JSON.stringify({ code: "stage_failed", message: `pod lost while the stage ran (${reason}); not re-run, since the command may have paid side effects. Run it again with vf stage.` })
			: fail ? JSON.stringify({ code: "pod_replacements", message: `${attempts} pods lost` }) : cur.error_json;
		const r = await db
			.prepare(
				`UPDATE jobs SET state = ?, attempts = ?, skip_dcs = ?, admission_at = ?, error_json = ?, updated_at = ?
				 WHERE id = ? AND state = ? AND drive_file_id IS ? AND attempts = ? AND skip_dcs = ? AND create_claim IS NULL
				 AND NOT EXISTS (SELECT 1 FROM pods WHERE job_id = ? AND deleted_at IS NULL)`,
			)
			.bind(to, attempts, JSON.stringify(skip), now(), error, now(), jobId, cur.state, cur.drive_file_id, cur.attempts, cur.skip_dcs, jobId)
			.run();
		if (!r.meta.changes) {
			const again = await getJob(db, jobId);
			const same = again && again.state === cur.state && again.drive_file_id === cur.drive_file_id && again.attempts === cur.attempts && again.skip_dcs === cur.skip_dcs;
			if (same) return; // fenced: a pod or a create claim exists -> nothing to recover
			continue;
		}
		await logEvent(db, jobId, "state", { from: cur.state, to, reason, ...(fail ? { code: stageRan ? "stage_failed" : "pod_replacements" } : {}) });
		if (fail) {
			await writeCost(db, jobId, await jobCost(db, jobId)); // no undeleted pod (fenced): nothing to retire
			await alert(env, db, `job failed: ${JSON.parse(error!).code}: ${JSON.parse(error!).message}`, jobId);
			return;
		}
		// Phase 9 faults are consumed by the winner only. silence_heartbeat: the replacement must neither inherit the
		// fault nor receive its stale command. slow_boot: one boot timeout proves the path.
		if (lost) {
			const silence = await hasFault(db, jobId, "silence_heartbeat", true);
			if (silence) {
				await db.prepare("UPDATE jobs SET pending_cmd = NULL WHERE id = ? AND pending_cmd = ?").bind(jobId, `fault:${silence}`).run();
			}
			if (attempts >= 2) await alert(env, db, `job has needed ${attempts} pod replacements`, jobId);
		} else {
			await hasFault(db, jobId, "slow_boot", true);
		}
		await selectAndCreate(env, db, jobId);
		return;
	}
}

const lastPodActivity = async (db: D1Database, jobId: string) =>
	(await db.prepare("SELECT MAX(COALESCE(last_heartbeat_at, hello_at, created_at)) AS ts FROM pods WHERE job_id = ?").bind(jobId).first<{ ts: number | null }>())?.ts ?? null;

const hasLivePod = async (db: D1Database, jobId: string) =>
	!!(await db.prepare("SELECT 1 FROM pods WHERE job_id = ? AND deleted_at IS NULL").bind(jobId).first());

/**
 * Called only when a verifying job's pod is missing or heartbeat-dead (never for a pod still heartbeating). Its upload
 * claim is persisted (drive_file_id), so the file is already in Drive: verify it rather than re-render.
 * Returns true when the caller must NOT replace/recover the pod.
 * - entered verifying < DONE_IN_FLIGHT_MS ago: the pod's own /done may still be running -> wait;
 * - then: run the server-side verify for the persisted claim (fenced on that claim; done / re-upload / md5 fail);
 * - still unresolved after VERIFY_GIVE_UP_MS (e.g. Drive keeps erroring): fall through to a normal replacement,
 *   so the job is never stranded.
 */
async function resumeVerify(env: Env, db: D1Database, job: JobRow, t: number): Promise<boolean> {
	if (job.state !== "verifying" || !job.drive_file_id) return false;
	const ev = await db
		.prepare("SELECT MAX(ts) AS ts FROM events WHERE job_id = ? AND kind = 'state' AND data_json LIKE '%\"to\":\"verifying\"%'")
		.bind(job.id)
		.first<{ ts: number | null }>();
	// No state event (claim committed, event insert lost): fall back to the pod's last sign of life, which cost
	// writes never touch (updated_at would be refreshed every tick and hold the job forever).
	const since = ev?.ts ?? (await lastPodActivity(db, job.id)) ?? 0;
	if (t - since < DONE_IN_FLIGHT_MS) return true;
	await logEvent(db, job.id, "verify_resume", { file: job.drive_file_id });
	try {
		await verify(env, job, { file_id: job.drive_file_id, md5: job.md5 ?? "", size: job.size ?? 0 });
	} catch (e) {
		console.error(`watchdog verify_resume ${job.id}:`, e);
	}
	const after = await getJob(db, job.id);
	if (!after || after.state !== "verifying" || after.drive_file_id !== job.drive_file_id) return true; // resolved
	return t - since < VERIFY_GIVE_UP_MS;
}

/** [start, end) ms intervals a job spent in preview_ready, from its state events (open one ends at `t`, or at the job's
 *  last update when the job has left preview_ready without an event). */
export function previewIntervals(events: { ts: number; to?: string }[], job: { state: string; updated_at: number }, t = now()): [number, number][] {
	const out: [number, number][] = [];
	let from: number | null = null;
	for (const e of events) {
		if (from !== null && e.to !== "preview_ready") out.push([from, e.ts]), (from = null);
		else if (from === null && e.to === "preview_ready") from = e.ts;
	}
	if (from !== null) out.push([from, job.state === "preview_ready" ? t : Math.max(from, job.updated_at)]);
	return out;
}

/** $ the job's pods billed while it sat in those intervals. */
export function overlapCost(intervals: [number, number][], pods: { created_at: number; deleted_at: number | null; cost_per_hr: number }[], t = now()): number {
	let usd = 0;
	for (const [a, b] of intervals)
		for (const p of pods) {
			const s = Math.max(a, p.created_at), e = Math.min(b, p.deleted_at ?? t);
			if (e > s) usd += ((e - s) / 3_600_000) * p.cost_per_hr;
		}
	return usd;
}

async function previewWaitCost(db: D1Database, job: JobRow): Promise<number> {
	const ev = (await db.prepare("SELECT ts, data_json FROM events WHERE job_id = ? AND kind = 'state' ORDER BY id").bind(job.id).all<{ ts: number; data_json: string | null }>()).results;
	const events = ev.map((e) => ({ ts: e.ts, to: (() => { try { return (JSON.parse(e.data_json ?? "{}") as { to?: string }).to; } catch { return undefined; } })() }));
	const pods = (await db.prepare("SELECT created_at, deleted_at, cost_per_hr FROM pods WHERE job_id = ?").bind(job.id).all<{ created_at: number; deleted_at: number | null; cost_per_hr: number }>()).results;
	return overlapCost(previewIntervals(events, job), pods);
}
