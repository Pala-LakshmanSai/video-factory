// RunPod failure fixes (docs/audit/01-runpod-failures.md, 2026-12-11): a footage render that fails twice with the same
// cause fails at once; wait_job shows a failed job's log tail; preview_ready time is left out of the budget.
import { beforeEach, describe, expect, it } from "vitest";
import { agentApp } from "../src/agent";
import { getJob, sha256Hex } from "../src/db";
import { errorLine, errorTail, repeatable } from "../src/errorline";
import { waitJob } from "../src/mcp";
import { overlapCost, previewIntervals } from "../src/watchdog";
import { makeEnv, mockFetch } from "./helpers";

const SHA = "a".repeat(64);
const planOf = (bundle = SHA, style = "footage") => ({
	style, fps: 30, resolution: "1920x1080",
	scenes: [{ n: 1, template: "bundle", props: { bundle, skill: "doomsday" }, duration_s: 600, narration: "", transition: "cut" }],
});

let env: Env;
async function seed(plan: unknown, style = "footage") {
	const cols = { id: "j1", chat_key: "k", state: "rendering", title: "t", style, voiceover_json: '{"none":true}', plan_json: JSON.stringify(plan),
		created_at: Date.now(), updated_at: Date.now(), job_token_sha256: await sha256Hex("tok"), token_expires_at: Date.now() + 3_600_000 };
	await env.DB.prepare(`INSERT INTO jobs (${Object.keys(cols).join(", ")}) VALUES (${Object.keys(cols).map(() => "?").join(", ")})`).bind(...Object.values(cols)).run();
}
const report = async (log_tail: string, stage = "preview") =>
	(await (await agentApp.fetch(new Request("https://cp.test/agent/j1/error", { method: "POST", headers: { Authorization: "Bearer tok", "Content-Type": "application/json" }, body: JSON.stringify({ stage, log_tail }) }), env)).json()) as { cmd: string };
const setPlan = (p: unknown) => env.DB.prepare("UPDATE jobs SET plan_json = ? WHERE id = 'j1'").bind(JSON.stringify(p)).run();

const MISSING = "doomsday render exited 1 (vcpus 32 ...):\nTraceback (most recent call last):\n  File \"render_edit.py\", line 9\nModuleNotFoundError: No module named 'librosa'\n    at runBundle (file:///app/renderer/agent/footage.ts:111:24)";

beforeEach(() => {
	env = makeEnv();
	mockFetch(() => new Response("{}", { status: 200 }));
});

describe("same deterministic error twice: fail now", () => {
	it("the second identical cause from the same bundle fails the job, and wait_job shows the tail", async () => {
		await seed(planOf());
		expect(await report(MISSING)).toEqual({ cmd: "retry" });
		expect(await report(MISSING)).toEqual({ cmd: "cancel" });
		const job = (await getJob(env.DB, "j1"))!;
		expect(job.state).toBe("failed");
		const e = JSON.parse(job.error_json!) as { code: string; message: string };
		expect(e.code).toBe("render_errors");
		expect(e.message).toMatch(/failed 2 times with the same error[\s\S]*No module named 'librosa'/);
		const w = await waitJob(env.DB, "j1", "done", 1);
		expect(w.out!.error).toMatch(/^render_errors:/);
		expect(w.out!.error_tail).toMatch(/^preview: ModuleNotFoundError: No module named 'librosa'/);
	});

	it("different causes, a changed bundle, or a network-type cause keep the usual retries", async () => {
		await seed(planOf());
		expect(await report("Error: FrameReader: no frames decoded")).toEqual({ cmd: "retry" });
		expect(await report(MISSING)).toEqual({ cmd: "retry" }); // other cause
		await setPlan(planOf("b".repeat(64))); // a revised bundle: the same cause again is a new try
		await env.DB.prepare("UPDATE jobs SET render_errors = '{}' WHERE id = 'j1'").run();
		expect(await report(MISSING)).toEqual({ cmd: "retry" });
		await env.DB.prepare("UPDATE jobs SET render_errors = '{}' WHERE id = 'j1'").run();
		const net = "footage bundle download failed: read ECONNRESET";
		expect(await report(net)).toEqual({ cmd: "retry" });
		expect(await report(net)).toEqual({ cmd: "retry" });
	});

	it("registry styles (not footage) and uploads are untouched", async () => {
		await seed(planOf(SHA, "explainer"), "explainer");
		expect(await report(MISSING)).toEqual({ cmd: "retry" });
		expect(await report(MISSING)).toEqual({ cmd: "retry" });
		await env.DB.prepare("UPDATE jobs SET plan_json = ?, style = 'footage', render_errors = '{}' WHERE id = 'j1'").bind(JSON.stringify(planOf())).run();
		expect(await report("Drive 500", "uploading")).toEqual({ cmd: "retry" });
		expect(await report("Drive 500", "uploading")).toEqual({ cmd: "retry" });
	});
});

describe("errorline", () => {
	it("repeatable(): network, kills, stalls and a bare exit line retry; real causes do not", () => {
		for (const c of ["read ECONNRESET", "fetch failed", "Killed", "doomsday render exited 1 (vcpus 32, cpu.max ...)", "HTTP 503 from Kie", "request timed out"]) expect(repeatable(c), c).toBe(true);
		for (const c of ["ModuleNotFoundError: No module named 'cv2'", "Error: Cannot find module './edit.js'", "SyntaxError: Unexpected token", "compose: HOST FLASHES at 12.3 s"]) expect(repeatable(c), c).toBe(false);
	});
	it("errorLine() finds disk-full causes and skips the stderr marker; errorTail() leads with the cause", () => {
		expect(errorLine("x render exited 1 (vcpus 8)\ndisk full: 0.3 GB free on the pod")).toBe("disk full: 0.3 GB free on the pod");
		expect(errorLine("Error submitting a packet to the muxer: No space left on device\n--- last stderr lines ---")).toMatch(/No space left/);
		const tail = "Error: boom\n" + "x".repeat(3000);
		expect(errorTail(tail, 100)).toMatch(/^Error: boom\n\.\.\.\nx{100}$/);
	});
});

describe("budget leaves out preview_ready time", () => {
	it("previewIntervals: closed by the next state event; an open one runs to now only while still at preview_ready", () => {
		const ev = [{ ts: 0, to: "rendering" }, { ts: 100, to: "preview_ready" }, { ts: 400, to: "final_render" }, { ts: 500, to: "preview_ready" }];
		expect(previewIntervals(ev, { state: "preview_ready", updated_at: 500 }, 900)).toEqual([[100, 400], [500, 900]]);
		expect(previewIntervals(ev, { state: "final_render", updated_at: 700 }, 900)).toEqual([[100, 400], [500, 700]]);
		expect(previewIntervals([{ ts: 0, to: "rendering" }], { state: "rendering", updated_at: 0 }, 9)).toEqual([]);
	});
	it("overlapCost: only pod time inside the intervals, at each pod's rate", () => {
		const H = 3_600_000;
		const pods = [{ created_at: 0, deleted_at: 2 * H, cost_per_hr: 1 }, { created_at: 2 * H, deleted_at: null, cost_per_hr: 2 }];
		expect(overlapCost([[H, 3 * H]], pods, 4 * H)).toBeCloseTo(1 * 1 + 1 * 2);
		expect(overlapCost([], pods, 4 * H)).toBe(0);
	});
});
