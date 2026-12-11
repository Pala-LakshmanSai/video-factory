// SPEC §5 Contract B: agent API (pod -> control plane) at /agent/{job_id}/*.
// Auth: Bearer JOB_TOKEN, SHA-256 compared in constant time; rejected after TTL or once the job is terminal.
import { Hono } from "hono";
import type {
	ChunksIn, ChunksOut, DoneIn, ErrorCode, FootageManifest, ErrorIn, NextTaskOut, PreviewVideoIn, StageOutputIn, StageResultIn, HeartbeatIn, HelloIn, JobState, ScenePlan, SpecOut, UploadSessionIn,
} from "../../packages/contract/src/index";
import { CONSTANTS, MAX_REUPLOADS } from "./config";
import {
	activePod, constantTimeEqual, getJob, jobCost, logEvent, now, plan, sha256Hex, updateJob, voiceover, type JobRow,
} from "./db";
import { DriveAuthError, DriveFullError, createSession, fileMeta, shareAnyone, streamFile } from "./drive";
import { alert } from "./alerts";
import { kieProxy } from "./usage";
import { getPackage, packageSha256 } from "./packages";
import { b2, chunkLinks, footageLink, footagePutLink, footageText, styleCachePut, type Store } from "./blobs";
import { WARM_IDLE_MIN, closeBench, type TaskRow } from "./stage";
import { recordBench } from "./bench";
import { boundaryOf, parts } from "./multipart";
import { hasFault } from "./faults";
import { errorLine, repeatable } from "./errorline";
import { failJob, retirePod } from "./selector";
import { IllegalTransition, isTerminal, transition } from "./state";

type Ctx = { Bindings: Env; Variables: { job: JobRow } };

/** waitUntil of this request, so a pod delete survives the agent's connection dropping (no-op in tests). */
const deferOf = (c: { executionCtx: { waitUntil(p: Promise<unknown>): void } }) => (p: Promise<unknown>) => {
	try {
		c.executionCtx.waitUntil(p);
	} catch {
		// No ExecutionContext (local test harness): the awaited call still completes the work.
	}
};
const DRIVE_AUTH_GRACE_MS = 20 * 60_000; // the job lease is extended to cover it when a hold starts
export const agentApp = new Hono<Ctx>().basePath("/agent/:job");

export const deps = { sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)), pollMs: 2000 };

agentApp.use("*", async (c, next) => {
	const job = await getJob(c.env.DB, c.req.param("job")!);
	const token = c.req.header("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
	if (!job || !job.job_token_sha256 || !token) return c.json({ error: "unauthorized" }, 401);
	if (!constantTimeEqual(await sha256Hex(token), job.job_token_sha256)) return c.json({ error: "unauthorized" }, 401);
	if ((job.token_expires_at ?? 0) < now()) return c.json({ error: "token expired" }, 401);
	if (isTerminal(job.state)) return c.json({ error: `job ${job.state}`, cmd: "cancel" }, 410);
	c.set("job", job);
	await next();
});

// Kie calls from a skill step on this pod (vf stage): the skill's kie.mjs uses the job token, the factory's key does
// the call, and it is logged for whoever made the job, under the job's own folder.
agentApp.all("/kie/*", async (c) => {
	const job = c.get("job");
	const rest = new URL(c.req.url).pathname.replace(/^\/agent\/[^/]+\/kie\//, "");
	return kieProxy(c.req.raw, c.env, job.created_by ?? "unknown", rest, { project: job.project ?? job.title, client: `pod ${job.id}` });
});

agentApp.post("/hello", async (c) => {
	const job = c.get("job");
	const body = await c.req.json<HelloIn>();
	const pod = await activePod(c.env.DB, job.id);
	// No time limit: only the watchdog's boot_timeout replacement consumes slow_boot (watchdog.ts replacePod).
	if (pod && (await hasFault(c.env.DB, job.id, "slow_boot"))) {
		return c.json({ error: "slow_boot fault: try again" }, 503, { "X-VF-Hold": "slow_boot" }); // agent: reachable, keep retrying
	}
	// Fenced to the token this request authenticated with: a paused hello from a replaced pod must not mark the
	// replacement as booted (that would skip its boot timeout and leave a cold pod billed until TTL).
	if (pod) {
		await c.env.DB.prepare("UPDATE pods SET hello_at = ?, last_heartbeat_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM jobs WHERE id = ? AND job_token_sha256 = ?)")
			.bind(now(), now(), pod.id, job.id, job.job_token_sha256)
			.run();
	}
	await logEvent(c.env.DB, job.id, "hello", body);
	if (job.state === "booting") {
		// One CAS decides from the row's current plan_json, not the auth-time snapshot: a submit_job landing while
		// this request was in flight must start rendering, never leave a planned job parked in waiting_for_plan.
		const r = await c.env.DB.prepare(
			"UPDATE jobs SET state = CASE WHEN plan_json IS NULL THEN 'waiting_for_plan' ELSE 'rendering' END, updated_at = ? WHERE id = ? AND state = 'booting' AND job_token_sha256 = ? RETURNING state",
		)
			.bind(now(), job.id, job.job_token_sha256)
			.first<{ state: JobState }>();
		if (r) await logEvent(c.env.DB, job.id, "state", { from: "booting", to: r.state });
	}
	const cur = (await getJob(c.env.DB, job.id))!;
	return c.json({ state: cur.state === "rendering" ? "rendering" : "waiting_for_plan" });
});

agentApp.get("/spec", async (c) => {
	const deadline = now() + CONSTANTS.SPEC_LONG_POLL_S * 1000;
	let job = c.get("job");
	for (;;) {
		const p = plan(job);
		if (p && !isTerminal(job.state) && job.state !== "waiting_for_plan") {
			const out: SpecOut = { style: p.style, scenes: p.scenes, voiceover: voiceover(job), fps: p.fps, resolution: p.resolution, ...(p.package ? { package: p.package, package_sha256: await packageSha256(c.env.OAUTH_KV, p.package) } : {}) };
			return c.json(out);
		}
		if (now() + deps.pollMs > deadline) return c.body(null, 204);
		await deps.sleep(deps.pollMs);
		job = (await getJob(c.env.DB, job.id))!;
	}
});

agentApp.post("/heartbeat", async (c) => {
	const job = c.get("job");
	const hb = await c.req.json<HeartbeatIn>();
	// Upload-resume telemetry (Phase 9 evidence) is NOT a heartbeat: it never touches pending_cmd, progress or
	// liveness, so it can't swallow a command meant for the agent's regular heartbeat loop.
	if (typeof hb.stage === "string" && hb.stage.startsWith("upload_resumed:")) {
		const offset = Number(hb.stage.slice("upload_resumed:".length));
		if (Number.isSafeInteger(offset) && offset > 0) await logEvent(c.env.DB, job.id, "upload_resumed", { offset });
		return c.json({ cmd: "continue" });
	}
	const pod = await activePod(c.env.DB, job.id);
	if (pod && !(await hasFault(c.env.DB, job.id, "silence_heartbeat"))) {
		await c.env.DB.prepare("UPDATE pods SET last_heartbeat_at = ? WHERE id = ?").bind(now(), pod.id).run();
	}
	// Style "stage": the time limit runs from the command's start (the pod enforces it), so the lease is renewed then,
	// whatever boot and bundle download took; else a slow boot could end the token while returns upload.
	if (job.style === "stage" && hb.stage === "stage_run" && job.stage !== "stage_run") {
		const runMin = Math.ceil((plan(job)?.scenes ?? []).reduce((a, s) => a + s.duration_s, 0) / 60) + 20;
		await c.env.DB.prepare("UPDATE jobs SET token_expires_at = MAX(COALESCE(token_expires_at, 0), ?), ttl_min = MAX(ttl_min, ?) WHERE id = ?")
			.bind(now() + runMin * 60_000, Math.ceil((now() - job.created_at) / 60_000) + runMin, job.id).run();
	}
	if (hb.stage === "render_stalled" && job.stage !== "render_stalled") await logEvent(c.env.DB, job.id, "render_stalled", {}); // pod self-destructs next
	// Clear the command only if it is still the one we read (approve/revise may race).
	const cmd = job.pending_cmd ?? "continue";
	await c.env.DB
		.prepare("UPDATE jobs SET stage = ?, pct = ?, scene = ?, eta_s = ?, pending_cmd = CASE WHEN pending_cmd = ? THEN NULL ELSE pending_cmd END, updated_at = ? WHERE id = ?")
		.bind(hb.stage ?? null, hb.pct ?? 0, hb.scene ?? null, Number.isFinite(hb.eta_s) && hb.eta_s! >= 0 ? Math.round(hb.eta_s!) : null, job.pending_cmd, now(), job.id)
		.run();
	return c.json({ cmd });
});

agentApp.post("/previews", async (c) => {
	const job = c.get("job");
	const round = job.qa_rounds;
	// Streamed + batched: one part in memory at a time, one D1 round trip per 40 frames (~2 MB). formData() on a long
	// video's ~800 frames (~40 MB) blew the Worker's memory (503); row-by-row inserts outran the agent's 70 s timeout.
	const boundary = boundaryOf(c.req.header("Content-Type"));
	if (!boundary || !c.req.raw.body) return c.json({ error: "expected multipart/form-data" }, 400);
	const ins = c.env.DB.prepare("INSERT OR REPLACE INTO previews (job_id, round, scene, idx, jpeg) VALUES (?, ?, ?, ?, ?)");
	let rows: D1PreparedStatement[] = [];
	try {
		for await (const { name, bytes } of parts(c.req.raw.body, boundary, 500 * 1024)) {
			const m = /^scene-(\d+)-(\d+)$/.exec(name);
			if (!m) continue;
			rows.push(ins.bind(job.id, round, +m[1], +m[2], bytes));
			if (rows.length === 40) await c.env.DB.batch(rows), (rows = []);
		}
	} catch (e) {
		return c.json({ error: `${(e as Error).message} (max 500 KB per frame)` }, 413);
	}
	if (rows.length) await c.env.DB.batch(rows);
	// Round complete? rendering: every scene has 3 frames this round. rerendering: the revised scene does.
	const p = plan(job);
	const need = job.state === "rerendering" && job.rerender_scene ? [job.rerender_scene] : (p?.scenes ?? []).map((s) => s.n);
	const have = (
		await c.env.DB.prepare("SELECT scene, COUNT(*) AS k FROM previews WHERE job_id = ? AND round = ? GROUP BY scene").bind(job.id, round).all<{ scene: number; k: number }>()
	).results;
	const done = need.length > 0 && need.every((n) => (have.find((h) => h.scene === n)?.k ?? 0) >= 3);
	if (done && (job.state === "rendering" || job.state === "rerendering")) {
		const scene = job.rerender_scene;
		try {
			await transition(c.env.DB, job, "preview_ready", { round });
			// Clear only the scene we read: a concurrent revise_scene may already have set the next one.
			await c.env.DB.prepare("UPDATE jobs SET rerender_scene = NULL WHERE id = ? AND rerender_scene = ?").bind(job.id, scene).run();
			if (job.approved) {
				// Replacement pod after approve: Claude already approved, go straight on.
				await transition(c.env.DB, job, "final_render", { reason: "already_approved" });
				await updateJob(c.env.DB, job.id, { pending_cmd: "render_final" });
			}
		} catch (e) {
			// Lost the compare-and-set to revise_scene / approve: the previews are stored and the job moved on.
			if (!(e instanceof IllegalTransition) || (await getJob(c.env.DB, job.id))?.state === e.from) throw e;
		}
	}
	return c.body(null, 201);
});

agentApp.post("/upload-session", async (c) => {
	const job = c.get("job");
	const body = await c.req.json<UploadSessionIn>();
	let drill = false;
	try {
		if (await hasFault(c.env.DB, job.id, "revoke_drive", true)) {
			drill = true; // the Phase 9 drill checks the immediate drive_auth failure path
			throw new DriveAuthError("invalid_grant (revoke_drive fault)");
		}
		let uri = await createSession(c.env, `${job.title}.mp4`, body.size);
		// Phase 9: hand the pod a session URI whose upload_id Google no longer knows (-> 4xx -> new session).
		if (await hasFault(c.env.DB, job.id, "expire_upload_session", true)) uri = uri.replace(/upload_id=[^&]+/, "upload_id=expired-by-fault");
		if (job.state === "final_render") await transition(c.env.DB, job, "uploading");
		await c.env.OAUTH_KV.delete(`drive_auth_hold:${job.id}`); // Drive works again: a later expiry gets a fresh hold
		await logEvent(c.env.DB, job.id, "upload_session", { size: body.size, md5: body.md5 });
		return c.json({ session_uri: uri });
	} catch (e) {
		if (e instanceof DriveFullError) {
			await failJob(c.env, c.env.DB, job, "drive_full", "Google Drive is full: free space in the factory Drive (or switch Drive account), then render again", deferOf(c));
			return c.json({ error: "drive_full", cmd: "cancel" }, 410);
		}
		if (e instanceof DriveAuthError) {
			// The render is finished and costly to redo: give the owner DRIVE_AUTH_GRACE_MS to re-authorize Drive
			// (scripts/google_oauth.py auth) while the pod holds the file and retries, then fail as before.
			const k = `drive_auth_hold:${job.id}`;
			const since = drill ? -Infinity : Number(await c.env.OAUTH_KV.get(k)) || 0;
			if (!since) {
				await c.env.OAUTH_KV.put(k, String(now()), { expirationTtl: 86400 });
				// The hold starts when the render ends, maybe late in the lease: keep the pod authorized through it.
				const until = now() + DRIVE_AUTH_GRACE_MS + 10 * 60_000;
				await c.env.DB.prepare("UPDATE jobs SET token_expires_at = MAX(COALESCE(token_expires_at, 0), ?), ttl_min = MAX(ttl_min, ?) WHERE id = ?")
					.bind(until, Math.ceil((until - job.created_at) / 60_000), job.id).run();
				await alert(c.env, c.env.DB, `Drive sign-in expired (${e.message}); job ${job.id} holds its finished video for 20 min. Re-run scripts/google_oauth.py auth and put GOOGLE_REFRESH_TOKEN.`, job.id);
			}
			if (!since || now() - since < DRIVE_AUTH_GRACE_MS) return c.json({ error: "drive_auth: waiting for re-authorization" }, 503, { "X-VF-Hold": "drive_auth" });
			await failJob(c.env, c.env.DB, job, "drive_auth", e.message, deferOf(c));
			return c.json({ error: "drive_auth", cmd: "cancel" }, 410);
		}
		throw e;
	}
});

agentApp.post("/done", async (c) => {
	// The hash this request authenticated with: a replacement pod rotates it, so an old pod's slow /done can't
	// claim or verify on the new pod's behalf (claim CAS, re-read and every verify write are bound to it).
	const auth = c.get("job").job_token_sha256;
	const body = await c.req.json<DoneIn>();
	// Idempotent for agent retries (timeout/network). The claim writes the file AND state=verifying in one
	// statement, so "uploading with this file_id" can only mean verify already rejected it -> no-op.
	// A file verify ever rejected for this job (recorded on its md5_mismatch event) is never claimed again.
	const id = c.get("job").id;
	await updateWithEvent(
		c.env.DB,
		c.env.DB
			.prepare(
				"UPDATE jobs SET drive_file_id = ?, md5 = ?, size = ?, state = 'verifying', updated_at = ? WHERE id = ? AND state = 'uploading' AND drive_file_id IS NOT ? AND job_token_sha256 = ? " +
				"AND NOT EXISTS (SELECT 1 FROM events WHERE job_id = ? AND kind = 'state' AND json_extract(data_json, '$.rejected') = ?)",
			)
			.bind(body.file_id, body.md5, body.size, now(), id, body.file_id, auth, id, body.file_id),
		id, { from: "uploading", to: "verifying" },
	);
	const job = (await getJob(c.env.DB, id))!;
	if (job.job_token_sha256 !== auth) return c.json({ error: "job token rotated (pod replaced)", cmd: "cancel" }, 410);
	// verifying: claimed above, or a first /done was cut off / is still running -> (re)verify; verify() fences its effects.
	if (job.state !== "verifying") return c.json({});
	// Only the persisted claim is ever verified: a /done for any other file (lost the claim race) changes nothing.
	if (job.drive_file_id !== body.file_id || job.md5 !== body.md5 || job.size !== body.size) {
		return c.json({ error: "another file holds the verify claim" }, 409);
	}
	return c.json(await verify(c.env, job, body, deferOf(c)));
});

/** One atomic D1 batch: a conditional UPDATE and its state event, the event written only if the UPDATE changed a row. */
async function updateWithEvent(db: D1Database, update: D1PreparedStatement, jobId: string, data: object): Promise<boolean> {
	const [r] = await db.batch([
		update,
		db.prepare("INSERT INTO events (job_id, ts, kind, data_json) SELECT ?, ?, 'state', ? WHERE changes() > 0").bind(jobId, now(), JSON.stringify(data)),
	]);
	return !!r.meta.changes;
}

/** §7 verification: size + md5 must match, else re-upload (max 2); match -> share, DELETE pod, done. */
/**
 * `defer` runs work that must survive the agent's connection dropping. Deleting the pod kills the agent and
 * with it the open /done request, and Workers cancel a handler whose client is gone, so the pod delete is
 * the LAST step and goes through waitUntil (found live on 2026-11-16: drive_link stored, `done` never set).
 */
export async function verify(env: Env, job: JobRow, body: DoneIn, defer: (p: Promise<unknown>) => void = () => {}) {
	const db = env.DB;
	// Every side effect is fenced on the claim tuple of `job` (as read from D1), so a slow verifier for an older
	// claim (ABA: A rejected -> B claimed) can't touch B. The /done handler ensures body matches that tuple.
	// Also bound to the job token of `job`: a replaced pod's verifier can't act on the new pod's claim.
	const CLAIM = "id = ? AND state = 'verifying' AND drive_file_id IS ? AND md5 IS ? AND size IS ? AND job_token_sha256 IS ?";
	const claim = [job.id, job.drive_file_id, job.md5, job.size, job.job_token_sha256];
	const owned = async () => !!(await db.prepare(`SELECT 1 FROM jobs WHERE ${CLAIM}`).bind(...claim).first());
	/** failJob, but only if this claim still holds: one conditional write; only the winner records and retires. */
	const failClaim = async (code: ErrorCode, message: string) => {
		const pod = await activePod(db, job.id);
		const r = await db
			.prepare(`UPDATE jobs SET state = 'failed', error_json = ?, updated_at = ? WHERE ${CLAIM}`)
			.bind(JSON.stringify({ code, message }), now(), ...claim)
			.run();
		if (!r.meta.changes) return {};
		await logEvent(db, job.id, "state", { from: "verifying", to: "failed", code });
		await updateJob(db, job.id, await jobCost(db, job.id));
		await alert(env, db, `job failed: ${code}: ${message}`, job.id);
		if (pod) {
			const retire = retirePod(env, db, job.id, pod.id, `failed:${code}`).then(async () => updateJob(db, job.id, await jobCost(db, job.id)));
			defer(retire);
			await retire;
		}
		return {};
	};
	try {
		const meta = await fileMeta(env, body.file_id);
		const corrupt = await hasFault(db, job.id, "corrupt_md5", true);
		const ok = Number(meta.size) === body.size && meta.md5Checksum === body.md5 && !corrupt;
		await logEvent(db, job.id, "verify", { ok, size: meta.size, md5: meta.md5Checksum, corrupt });
		if (!ok) {
			if (job.reuploads >= MAX_REUPLOADS) return failClaim("md5_mismatch", "md5 mismatch after 2 re-uploads"); // pod deleted last
			// Only the request that wins verifying -> uploading queues the re-upload (concurrent /done retries).
			await updateWithEvent(
				db,
				db.prepare(`UPDATE jobs SET reuploads = reuploads + 1, pending_cmd = 'reupload', state = 'uploading', updated_at = ? WHERE ${CLAIM}`).bind(now(), ...claim),
				job.id, { from: "verifying", to: "uploading", reason: "md5_mismatch", rejected: body.file_id },
			);
			return {};
		}
		// Publish only while this claim still holds; link + done are one conditional write on the same claim.
		if (!(await owned())) return {};
		await shareAnyone(env, body.file_id);
		const pod = await activePod(db, job.id);
		const won = await db
			.prepare(`UPDATE jobs SET drive_link = ?, state = 'done', updated_at = ? WHERE ${CLAIM}`)
			.bind(meta.webViewLink, now(), ...claim)
			.run();
		if (!won.meta.changes) return {};
		await logEvent(db, job.id, "state", { from: "verifying", to: "done" });
		await updateJob(db, job.id, await jobCost(db, job.id));
		// Only now delete the pod (this ends the agent and its request). Unconfirmed -> stays tracked, reaper retries.
		if (pod) {
			const retire = retirePod(env, db, job.id, pod.id, "done").then(async () => updateJob(db, job.id, await jobCost(db, job.id)));
			defer(retire);
			await retire;
		}
		return {};
	} catch (e) {
		if (e instanceof DriveAuthError) return failClaim("drive_auth", e.message);
		throw e;
	}
}

export { errorLine } from "./errorline";
const withCause = (tail: string, n: number) => {
	const cause = errorLine(tail), t = String(tail ?? "").slice(-n);
	return cause && !t.includes(cause) ? `${cause}\n...\n${t}` : t;
};

agentApp.post("/error", async (c) => {
	const job = c.get("job");
	const body = await c.req.json<ErrorIn>();
	const counts = JSON.parse(job.render_errors) as Record<string, number>;
	// The pod reports a failed Drive upload as stage "uploading": counted on its own key, not as a scene-0 render error.
	const upload = body.stage === "uploading";
	const key = upload ? "upload" : String(body.scene ?? 0);
	counts[key] = (counts[key] ?? 0) + 1;
	// A footage (skill) render that exits non-zero fails the same way on every try: the same cause line from the same
	// bundle, twice in a row, fails the job now instead of rendering a third time (doomsday x5 and inside-the-ranks-usa
	// x6 burned 3 renders each on 2026-12-07). Pod loss, stalls and uploads keep their retries (repeatable() says no).
	const bundle = (() => {
		const p = plan(job);
		const b = p?.style === "footage" ? (p.scenes[0]?.props as { bundle?: unknown } | undefined)?.bundle : null;
		return typeof b === "string" ? b : null;
	})();
	const cause = upload ? "" : errorLine(body.log_tail);
	let same = false;
	if (bundle && cause && !repeatable(cause)) {
		const prev = await c.env.DB.prepare("SELECT data_json FROM events WHERE job_id = ? AND kind = 'render_error' ORDER BY id DESC LIMIT 1")
			.bind(job.id).first<{ data_json: string | null }>();
		const d = prev?.data_json ? (JSON.parse(prev.data_json) as { cause?: string; bundle?: string; scene?: number | null }) : null;
		same = d?.cause === cause && d?.bundle === bundle && (d?.scene ?? null) === (body.scene ?? null);
	}
	await updateJob(c.env.DB, job.id, {
		render_errors: JSON.stringify(counts),
		last_render_error: JSON.stringify({ stage: body.stage, scene: body.scene ?? null, log_tail: body.log_tail.slice(-2000) }),
	});
	await logEvent(c.env.DB, job.id, "render_error", { stage: body.stage, scene: body.scene, n: counts[key], ...(cause ? { cause } : {}), ...(bundle ? { bundle } : {}) });
	if (same || counts[key] >= CONSTANTS.RENDER_ERROR_RETRIES_MAX) {
		const why = same ? `failed ${counts[key]} times with the same error (not retried: it fails the same way every time)` : `failed ${counts[key]} times`;
		await failJob(c.env, c.env.DB, job, upload ? "upload_errors" : "render_errors", `${upload ? "upload" : `scene ${key}`} ${why}: ${withCause(body.log_tail, 300)}`, deferOf(c));
		return c.json({ cmd: "cancel" });
	}
	return c.json({ cmd: "retry" });
});

agentApp.get("/input/voiceover", async (c) => {
	const vo = voiceover(c.get("job"));
	if (!vo.drive_file_id) return c.json({ error: "voiceover is text" }, 404);
	return streamFile(c.env, vo.drive_file_id);
});

/** Style "custom": the job's package (.tar.gz) from upload_package. */
agentApp.get("/input/package", async (c) => {
	const id = plan(c.get("job"))?.package;
	const bytes = id ? await getPackage(c.env.OAUTH_KV, id) : null;
	if (!bytes) return c.json({ error: id ? `package ${id} expired` : "job has no package" }, 404);
	return c.body(bytes, 200, { "Content-Type": "application/gzip" });
});

/** Style "footage": the bundle manifest (scene 1 props.bundle) and a signed download link per file it lists. */
agentApp.get("/input/bundle", async (c) => {
	// ?task=<id>: a warm workbench task's own bundle (fresh links for a retried download)
	const tid = c.req.query("task");
	const task = tid ? await c.env.DB.prepare("SELECT bundle FROM stage_tasks WHERE id = ? AND job_id = ?").bind(tid, c.get("job").id).first<{ bundle: string }>() : null;
	if (tid && !task) return c.json({ error: `no task ${tid} on this job` }, 404);
	const sha = task?.bundle ?? (plan(c.get("job"))?.scenes[0]?.props as { bundle?: unknown } | undefined)?.bundle;
	const s = b2(c.env);
	if (typeof sha !== "string" || !/^[0-9a-f]{64}$/.test(sha)) return c.json({ error: "job has no footage bundle" }, 404);
	if (!s) return c.json({ error: "file storage is not configured on this server" }, 503);
	const out = await bundleOut(s, sha);
	return out ? c.json(out) : c.json({ error: `bundle ${sha} not found; run vf footage again` }, 404);
});

async function bundleOut(s: Store, sha: string) {
	const text = await footageText(s, sha);
	if (text === null) return null;
	const manifest = JSON.parse(text) as FootageManifest;
	const links: Record<string, string> = {};
	for (const f of Object.values(manifest.files ?? {})) if (/^[0-9a-f]{64}$/.test(f.sha256)) links[f.sha256] ??= await footageLink(s, f.sha256);
	return { manifest, links };
}

const SHA_RE = /^[0-9a-f]{64}$/;
const MAX_LINKS = 1000; // per request; the pod asks in chunks

/** Style "stage": signed PUT links for the output files the pod is about to send back (footage/<sha256>). */
agentApp.post("/output", async (c) => {
	const job = c.get("job");
	// footage: a host video's finished style render, stored for reuse (POST /style-cache below)
	if (job.style !== "stage" && job.style !== "footage") return c.json({ error: "only style stage and footage jobs store files" }, 409);
	const s = b2(c.env);
	if (!s) return c.json({ error: "file storage is not configured on this server" }, 503);
	const { sha256s } = await c.req.json<StageOutputIn>();
	if (!Array.isArray(sha256s) || sha256s.length > MAX_LINKS || !sha256s.every((x) => SHA_RE.test(x))) return c.json({ error: `sha256s: up to ${MAX_LINKS} sha256 hex strings` }, 400);
	const links: Record<string, string> = {};
	for (const sha of sha256s) links[sha] ??= await footagePutLink(s, sha);
	return c.json({ links });
});

/** Style "footage" with a host: the pod stored its finished style render (PUT via /output); record it under the
 *  bundle's style key, so the next bundle with only host changes ships it instead of rendering again. */
agentApp.post("/style-cache", async (c) => {
	const job = c.get("job");
	if (job.style !== "footage") return c.json({ error: "only style footage jobs record style renders" }, 409);
	const s = b2(c.env);
	if (!s) return c.json({ error: "file storage is not configured on this server" }, 503);
	const b = await c.req.json<{ key?: string; sha256?: string }>().catch(() => ({}) as { key?: string; sha256?: string });
	const err = await styleCachePut(s, String(b.key ?? ""), String(b.sha256 ?? ""));
	if (err) return c.json({ error: err }, 400);
	await logEvent(c.env.DB, job.id, "style_cached", { key: b.key, sha256: b.sha256 });
	return c.json({ ok: true });
});

/**
 * Style "stage": the command finished (or failed) and its files are uploaded. Records the result, then done (or
 * failed "stage_failed" with the log tail), then deletes the pod last. Idempotent: a retried /result on a job that
 * is already terminal gets the auth middleware's 410.
 */
agentApp.post("/result", async (c) => {
	const job = c.get("job");
	if (job.style !== "stage") return c.json({ error: "only style stage jobs post a result" }, 409);
	const body = await c.req.json<StageResultIn>();
	const files = body?.files;
	// A result this endpoint cannot store fails the job with the reason; a 4xx here used to end the pod silently and
	// the stage was re-run on replacement pods.
	const reject = async (why: string) => {
		await failJob(c.env, c.env.DB, job, "stage_failed", why, deferOf(c));
		return c.json({ ok: false, error: why });
	};
	if (!files || typeof files !== "object" || Object.entries(files).some(([p, f]) => typeof p !== "string" || !p || p.length > 500 || !SHA_RE.test(f?.sha256) || !(f.size >= 0)))
		return reject("the stage returned files the control plane cannot record (each path at most 500 characters)");
	const result = JSON.stringify({ files, seconds: Number(body.seconds) || 0 });
	if (result.length > 1_500_000) return reject("result too large (over 1.5 MB of file list); return fewer files (tar a folder in the command)");
	await updateJob(c.env.DB, job.id, { result_json: result });
	if (job.warm) {
		// Warm workbench: the result belongs to a task (the pod names it; an older agent's is the running one).
		const t = await c.env.DB.prepare(`SELECT * FROM stage_tasks WHERE job_id = ? AND ${body.task ? "id = ?" : "state = 'running'"} ORDER BY seq LIMIT 1`)
			.bind(job.id, ...(body.task ? [body.task] : [])).first<TaskRow>();
		if (t) await c.env.DB.prepare("UPDATE stage_tasks SET state = ?, result_json = ?, error = ?, ended_at = ? WHERE id = ? AND state = 'running'")
			.bind(body.error ? "failed" : "done", result, body.error ? `${body.error}\n${String(body.log_tail ?? "").slice(-1500)}` : null, now(), t.id).run();
		if (body.warm === true) {
			// The pod stays for the next task (GET /next-task) until idle; its lease covers the idle wait.
			const until = now() + (WARM_IDLE_MIN + 10) * 60_000;
			await c.env.DB.prepare("UPDATE jobs SET stage = 'warm_idle', pct = 0, eta_s = NULL, token_expires_at = MAX(COALESCE(token_expires_at, 0), ?), ttl_min = MAX(ttl_min, ?), updated_at = ? WHERE id = ?")
				.bind(until, Math.ceil((until - job.created_at) / 60_000), now(), job.id).run();
			await logEvent(c.env.DB, job.id, "stage_task_done", { task: t?.id, ok: !body.error, files: Object.keys(files).length });
			return c.json({ ok: true, warm: true });
		}
	}
	if (body.error) {
		await failJob(c.env, c.env.DB, job, "stage_failed", `${body.error}\n${withCause(String(body.log_tail ?? ""), 1500)}`, deferOf(c));
		return c.json({ ok: true });
	}
	// rendering -> done is not a general transition (videos must pass preview + approve): only a stage job, fenced.
	const won = await c.env.DB.prepare("UPDATE jobs SET state = 'done', updated_at = ? WHERE id = ? AND style = 'stage' AND state = 'rendering'").bind(now(), job.id).run();
	if (!won.meta.changes) return c.json({ error: `job is ${(await getJob(c.env.DB, job.id))?.state}` }, 409);
	await logEvent(c.env.DB, job.id, "state", { from: "rendering", to: "done", files: Object.keys(files).length });
	await updateJob(c.env.DB, job.id, await jobCost(c.env.DB, job.id));
	const pod = await activePod(c.env.DB, job.id);
	if (pod) {
		const retire = retirePod(c.env, c.env.DB, job.id, pod.id, "done").then(async () => updateJob(c.env.DB, job.id, await jobCost(c.env.DB, job.id)));
		deferOf(c)(retire);
		await retire;
	}
	return c.json({ ok: true });
});

/**
 * Warm workbench (style stage, warm): the pod asks for its next task after each one. 200 a task (marked running, the
 * lease renewed for its time limit) | 204 none yet | 410 the bench was closed (idle WARM_IDLE_MIN since the last task
 * ended): the pod is deleted here, last.
 */
agentApp.get("/next-task", async (c) => {
	const job = c.get("job");
	if (job.style !== "stage" || !job.warm) return c.json({ error: "not a warm stage job" }, 409);
	const s = b2(c.env);
	if (!s) return c.json({ error: "file storage is not configured on this server" }, 503);
	const deadline = now() + 25_000;
	for (;;) {
		const t = await c.env.DB.prepare("SELECT * FROM stage_tasks WHERE job_id = ? AND state = 'queued' ORDER BY seq LIMIT 1").bind(job.id).first<TaskRow>();
		if (t) {
			const won = await c.env.DB.prepare("UPDATE stage_tasks SET state = 'running', started_at = ? WHERE id = ? AND state = 'queued'").bind(now(), t.id).run();
			if (!won.meta.changes) continue;
			const out = await bundleOut(s, t.bundle);
			if (!out) {
				await c.env.DB.prepare("UPDATE stage_tasks SET state = 'failed', error = ?, ended_at = ? WHERE id = ?").bind(`bundle ${t.bundle} not found; run vf stage again`, now(), t.id).run();
				continue;
			}
			const runMin = t.minutes + 20 + WARM_IDLE_MIN;
			await c.env.DB.prepare("UPDATE jobs SET stage = 'stage_download', pct = 0, eta_s = NULL, token_expires_at = MAX(COALESCE(token_expires_at, 0), ?), ttl_min = MAX(ttl_min, ?), updated_at = ? WHERE id = ?")
				.bind(now() + runMin * 60_000, Math.ceil((now() - job.created_at) / 60_000) + runMin, now(), job.id).run();
			await logEvent(c.env.DB, job.id, "stage_task_start", { task: t.id, seq: t.seq });
			const body: NextTaskOut = { task: t.id, minutes: t.minutes, idle_min: WARM_IDLE_MIN, ...out };
			return c.json(body);
		}
		const last = await c.env.DB.prepare("SELECT MAX(COALESCE(ended_at, started_at, created_at)) AS at FROM stage_tasks WHERE job_id = ?").bind(job.id).first<{ at: number | null }>();
		if (now() - (last?.at ?? job.updated_at) >= WARM_IDLE_MIN * 60_000) {
			if (await closeBench(c.env, c.env.DB, job.id, "idle", deferOf(c))) return c.json({ error: "bench closed (idle)", cmd: "cancel" }, 410);
			continue; // a task arrived while closing
		}
		if (now() + deps.pollMs > deadline) return c.body(null, 204);
		await deps.sleep(deps.pollMs);
	}
});

/** Style footage: the pod's low-res preview of the whole render (stored via /output) and its automatic checks. */
agentApp.post("/preview-video", async (c) => {
	const job = c.get("job");
	if (job.style !== "footage") return c.json({ error: "only style footage jobs post a preview video" }, 409);
	const b = await c.req.json<PreviewVideoIn>().catch(() => null);
	if (!b || !SHA_RE.test(b.sha256) || !(b.size > 0)) return c.json({ error: "sha256 and size required" }, 400);
	const json = JSON.stringify({ sha256: b.sha256, size: b.size, at: now(), round: job.qa_rounds, ...(b.checks ? { checks: b.checks } : {}) });
	if (json.length > 64_000) return c.json({ error: "checks too large (64 KB)" }, 413);
	await updateJob(c.env.DB, job.id, { preview_json: json });
	await logEvent(c.env.DB, job.id, "preview_video", { sha256: b.sha256, size: b.size, problems: b.checks?.problems?.length ?? null });
	return c.json({ ok: true });
});

/** Chunk cache (style footage and stage): signed GET/PUT links for footage/chunks/<key>.mp4 (a GET 404 = miss). */
agentApp.post("/chunks", async (c) => {
	const job = c.get("job");
	if (job.style !== "footage" && job.style !== "stage") return c.json({ error: "only style footage and stage jobs use the chunk cache" }, 409);
	const s = b2(c.env);
	if (!s) return c.json({ error: "file storage is not configured on this server" }, 503);
	const { keys } = (await c.req.json<ChunksIn>().catch(() => ({ keys: null }))) as { keys: unknown };
	if (!Array.isArray(keys) || keys.length > MAX_LINKS || !keys.every((x) => typeof x === "string" && SHA_RE.test(x))) return c.json({ error: `keys: up to ${MAX_LINKS} sha256 hex strings` }, 400);
	const out: ChunksOut = { get: {}, put: {} };
	for (const k of new Set(keys as string[])) {
		const l = await chunkLinks(s, k);
		out.get[k] = l.get;
		out.put[k] = l.put;
	}
	return c.json(out);
});

/** Bench mode (env BENCH=1): the agent reports how long the 60 s test video took. */
agentApp.post("/bench", async (c) => {
	const { render_s } = await c.req.json<{ render_s: number }>();
	await recordBench(c.env, c.env.DB, c.get("job").id, render_s, deferOf(c));
	return c.json({ cmd: "cancel" });
});

export type { ScenePlan };
