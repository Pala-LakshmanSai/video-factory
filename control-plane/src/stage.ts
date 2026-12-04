// Style "stage" from the CLI (`vf stage`, docs/KIT_WORKFLOW.md "Pod stages"): one call rents a pod for a skill's
// compute stage, the CLI polls it and downloads the returned files. Behind /sync auth (owner GitHub token or access key).
//   POST /sync/stage {bundle, skill, title, minutes?, compute?} -> {job_id, state}
//   GET  /sync/stage/<job>                                     -> {state, stage, pct, cost_usd, error?, result?}
//   POST /sync/stage/<job>/cancel                              -> {state}
import { waitUntil } from "cloudflare:workers";
import type { ScenePlan } from "../../packages/contract/src/index";
import { b2 } from "./blobs";
import { getJob, randomId } from "./db";
import { acquireGpu, release, submitJob } from "./mcp";
import { SELECT_BUDGET_MS, selectAndCreate } from "./selector";

const bad = (msg: string, status = 400) => Response.json({ error: msg }, { status });
const JOB = /^j_[0-9a-f]{16}$/;

/** The scene_plan of a stage job: one scene whose duration is the command's time limit. */
export const stagePlan = (bundle: string, skill: string, minutes: number): ScenePlan => ({
	style: "stage", fps: 30, resolution: "1920x1080",
	scenes: [{ n: 1, template: "bundle", props: { bundle, skill }, duration_s: minutes * 60, narration: "", transition: "cut" }],
});

export async function stageRoute(req: Request, e: Env, parts: string[], defer: (p: Promise<unknown>) => void = waitUntil, by = "unknown", client: string | null = null): Promise<Response> {
	const [id, action] = parts;
	if (!id && req.method === "POST") {
		const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
		const minutes = Number(b.minutes ?? 30);
		if (!(minutes >= 1 && minutes <= 180)) return bad("minutes must be 1..180 (the command's time limit)");
		if (b.compute !== undefined && b.compute !== "gpu") return bad('compute must be "gpu" or left out');
		const title = String(b.title ?? `stage ${b.skill}`).slice(0, 200);
		let job;
		try {
			// The client's request key makes a retried POST (response lost) find the same job instead of renting a second pod.
			const key = typeof b.request_key === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(b.request_key) ? `stage_${b.request_key}` : randomId("stage_");
			job = await acquireGpu(e, e.DB, { style: "stage", title, voiceover: { none: true }, chat_key: key, by, client, brief: typeof b.brief === "string" ? b.brief.slice(0, 1000) : undefined, project: typeof b.project === "string" ? b.project : undefined, ...(b.compute ? { compute: "gpu" as const } : {}) });
		} catch (err) {
			return bad((err as Error).message, 409);
		}
		if (!job.created) {
			// The retry of a request that already got this far: report the job if its plan is in; a released one (missing
			// bundle) fails again with the reason; one whose submit failed goes on to submit (compare-and-set safe).
			const prev = await getJob(e.DB, job.job_id);
			if (prev?.state === "cancelled" || prev?.state === "failed") return bad(`stage job ${job.job_id} already ${prev.state}; check the bundle and run vf stage again`);
			if (prev?.plan_json) return Response.json({ job_id: job.job_id, state: prev.state });
		}
		const sub = await submitJob(e.DB, job.job_id, stagePlan(String(b.bundle ?? ""), String(b.skill ?? ""), minutes), e.OAUTH_KV, b2(e));
		if ("error" in sub) {
			await release(e, e.DB, job.job_id, defer);
			return bad(String(sub.error));
		}
		if (job.state === "provisioning") defer(selectAndCreate(e, e.DB, job.job_id, { budgetMs: SELECT_BUDGET_MS }).then(() => undefined)); // watchdog retries a lost one
		return Response.json({ job_id: job.job_id, state: sub.state });
	}
	if (!JOB.test(id ?? "")) return bad("not found", 404);
	const job = await getJob(e.DB, id);
	if (!job || job.style !== "stage") return bad(`no stage job ${id}`, 404);
	if (action === "cancel" && req.method === "POST") return Response.json(await release(e, e.DB, id, defer));
	if (!action && req.method === "GET") {
		const err = job.error_json ? (JSON.parse(job.error_json) as { code: string; message: string }) : null;
		return Response.json({
			state: job.state, stage: job.stage, pct: job.pct, cost_usd: job.cost_usd, gpu: job.gpu_label,
			...(err ? { error: `${err.code}: ${err.message}` } : {}),
			...(job.result_json ? { result: JSON.parse(job.result_json) } : {}),
		});
	}
	return bad("not found", 404);
}
