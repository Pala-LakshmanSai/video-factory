// RunPod failure fixes (docs/audit/01-runpod-failures.md, 03-render-delivery.md, 2026-12-11), pod agent and CLI side:
// skill reachable at $HOME/.claude/skills/<skill>, decoded failure tails, disk check, TTL last line, preview uploads
// exempt from the SLOW_UPLINK fast-fail, chunk PUT wait, preflight stage inputs and pod HOME, vf deliver / timer / logs.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { posix, win32 } from "node:path";
import { test } from "node:test";
import { createRequire } from "node:module";
import type { FootageManifest } from "../../packages/contract/src/index.ts";
import { decodeBufferDumps, diskCheck, failureTail, lastOutputLine, linkSkillHome, MIN_UPLINK_BPS, runCmd, slowUplinkNote, uploadReturns, uploadTimeoutMs } from "../agent/footage.ts";

// @ts-ignore plain JS modules
const P = await import("../../scripts/preflight.mjs");
process.env.VF_NO_MAIN = "1";
// @ts-ignore plain JS module
const V = await import("../../scripts/vf.mjs");
const chunks = createRequire(import.meta.url)("../agent/vf-chunks.cjs");

const man = (cmd: string[], skill = "demo", files: FootageManifest["files"] = {}): FootageManifest => ({ v: 1, skill, cwd: "job", cmd, out: "job/out.mp4", files } as FootageManifest);

test("decodeBufferDumps: hex and Uint8Array dumps turn back into text; binary stays as it was", () => {
	const hex = `muxer: ${require_inspect(Buffer.from("No space left on device"))}`;
	assert.equal(decodeBufferDumps(hex), "muxer: No space left on device");
	assert.equal(decodeBufferDumps("stderr: Buffer(5) [Uint8Array] [ 104, 101, 108, 108, 111 ]"), "stderr: hello");
	assert.equal(decodeBufferDumps("<Buffer 00 01 02>"), "<Buffer 00 01 02>");
});
function require_inspect(b: Buffer) {
	return createRequire(import.meta.url)("node:util").inspect(b);
}

test("failureTail: decoded tail plus the last stderr lines when stdout pushed them out", () => {
	const t = failureTail("VF_PROGRESS 1 2\nprogress line\n", "Traceback\nModuleNotFoundError: No module named 'cv2'\n");
	assert.match(t, /--- last stderr lines ---\nTraceback\nModuleNotFoundError: No module named 'cv2'$/);
	assert.equal(failureTail("a\nboom\n", "boom\n"), "a\nboom\n"); // already at the end: not repeated
	assert.equal(lastOutputLine("fetching 12/40\nVF_PROGRESS 3 9\n\n"), "fetching 12/40");
});

test("runCmd: the skill is reachable at $HOME/.claude/skills/<skill>, HOME is set, and a failure's Buffer dump is decoded", async () => {
	const d = mkdtempSync(join(tmpdir(), "vf-rp-")), home = mkdtempSync(join(tmpdir(), "vf-rp-home-"));
	mkdirSync(join(d, "skill", "engine"), { recursive: true });
	writeFileSync(join(d, "skill", "engine", "x.js"), "module.exports = 42;");
	const old = process.env.HOME;
	process.env.HOME = home;
	try {
		const ok = await runCmd(d, man([process.execPath, "-e", "console.log('got', require(require('path').join(process.env.HOME, '.claude/skills/demo/engine/x.js')))"]), () => {});
		assert.equal(ok.code, 0, ok.tail);
		assert.match(ok.tail, /got 42/);
		assert.match(ok.limits, /disk free [\d.]+ GB/);
		// a second run (warm pod) keeps working: the link is replaced, not an error
		assert.equal(await linkSkillHome(d, "demo", home, () => {}), true);
		const bad = await runCmd(d, man([process.execPath, "-e", "console.error(Buffer.from('No space left on device')); process.exit(3)"]), () => {});
		assert.equal(bad.code, 3);
		assert.match(bad.tail, /No space left on device/);
		assert.doesNotMatch(bad.tail, /<Buffer/);
		assert.equal(await linkSkillHome(d, "../evil", home, () => {}), false);
	} finally {
		process.env.HOME = old;
	}
});

test("diskCheck: less than the bundle left free (1 GB floor) is a clear 'disk full' before the command runs", async () => {
	const m = man(["true"], "demo", { "job/a.mp4": { sha256: "a".repeat(64), size: 3e9 } });
	assert.match((await diskCheck(".", m, 2e9)).error ?? "", /^disk full: 2\.0 GB free on the pod, the command needs at least 3\.0 GB next to the 3\.0 GB bundle/);
	assert.equal((await diskCheck(".", m, 4e9)).error, undefined);
	assert.match((await diskCheck(".", man(["true"]), 5e8)).error ?? "", /at least 1\.0 GB/);
	const d = mkdtempSync(join(tmpdir(), "vf-rp-")), r = await runCmd(d, man([process.execPath, "-e", "0"], "demo", { "job/a.mp4": { sha256: "a".repeat(64), size: 1e15 } }), () => {});
	assert.equal(r.code, 1);
	assert.match(r.tail, /^disk full/);
});

test("uploads: stage returns fail fast on a slow link; the preview waits (10-60 min) and retries errors", async () => {
	assert.equal(uploadTimeoutMs(1e9), Math.ceil((1e9 / MIN_UPLINK_BPS) * 1000)); // 200 s at 5 MB/s
	assert.equal(uploadTimeoutMs(1e6), 60_000);
	assert.equal(uploadTimeoutMs(300e6, false), 20 * 60_000); // a 300 MB preview at 0.25 MB/s
	assert.equal(uploadTimeoutMs(10e6, false), 10 * 60_000);
	assert.equal(uploadTimeoutMs(5e9, false), 60 * 60_000);
	// failFast: false keeps the 3 tries on errors and never reports SLOW_UPLINK
	let n = 0;
	const srv = createServer((req, res) => {
		req.resume();
		req.on("end", () => ((res.statusCode = ++n < 3 ? 500 : 200), res.end()));
	});
	await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
	const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
	const d = mkdtempSync(join(tmpdir(), "vf-rp-")), f = join(d, "preview.mp4");
	writeFileSync(f, "x".repeat(1000));
	try {
		const files = new Map([["preview.mp4", { abs: f, sha256: "c".repeat(64), size: 1000 }]]);
		const failed = await uploadReturns(files, async (shas) => Object.fromEntries(shas.map((h) => [h, `${base}/${h}`])), () => {}, { failFast: false });
		assert.equal(failed.size, 0);
		assert.equal(n, 3);
		assert.equal(slowUplinkNote(), null);
	} finally {
		srv.close();
	}
});

test("chunk cache: the end wait follows the bytes queued, 2-3 min at most", () => {
	assert.equal(chunks.putWaitMs(0), 120_000);
	assert.equal(chunks.putWaitMs(800e6), 160_000); // 800 MB at 5 MB/s
	assert.equal(chunks.putWaitMs(5e9), 180_000); // never more than 3 min on the render's critical path
});

test("preflight: kie sidecars and output folders a stage command needs", () => {
	const d = mkdtempSync(join(tmpdir(), "vf-rp-"));
	const list = join(d, "img.json");
	writeFileSync(list, JSON.stringify([
		{ out: "img/s01.png", prompt: "a", refs: ["assets/hero.png", "https://x/y.png"] },
		{ out: "vid/s01.mp4", video: true, image: "img/s01.png", prompt: "b" }, // made above: fine
		{ out: "img/s02.png", prompt: "c", refs: ["assets/other.png"] },
	]));
	const cmd = ["node", "../skill/scripts/kie.mjs", "batch", "img.json"];
	let errs = P.kieInputErrors(cmd, [["job/img.json", list], ["job/assets/hero.png.json", list]]);
	assert.equal(errs.length, 1);
	assert.match(errs[0], /job\/img\.json: 1 reference sidecar.*assets\/other\.png\.json/);
	errs = P.kieInputErrors(cmd, [["job/img.json", list], ["job/assets/hero.png.json", list], ["job/assets/other.png.json", list]]);
	assert.deepEqual(errs, []);

	const sh = (s: string) => ["bash", "-c", s];
	assert.match(P.redirectDirErrors(sh("python3 x.py > out/log.txt"), [])[0], /folder out\/ is not in the bundle/);
	assert.deepEqual(P.redirectDirErrors(sh("mkdir -p out diag; python3 x.py > out/log.txt 2> diag/e.log"), []), []);
	assert.deepEqual(P.redirectDirErrors(sh("python3 x.py | tee out/a.txt"), [["job/out/keep.txt", list]]), []);
	assert.deepEqual(P.redirectDirErrors(sh("x > /dev/null 2>&1; y > log.txt; z > \"$OUT/a\""), []), []);
	assert.match(P.redirectDirErrors(sh("python3 x.py 2>&1 | tee diag/run.log"), [])[0], /diag\//);
});

test("preflight load test runs with the pod's HOME: this skill only", async () => {
	const d = mkdtempSync(join(tmpdir(), "vf-rp-")), skill = join(d, "myskill"), other = join(d, "elsewhere");
	mkdirSync(join(skill, "engine"), { recursive: true });
	writeFileSync(join(skill, "engine", "lib.js"), "module.exports = { ok: 1 };");
	const ok = join(d, "edit.js"), bad = join(d, "bad", "edit.js");
	mkdirSync(join(d, "bad"));
	writeFileSync(ok, "require(require('path').resolve(process.env.HOME, '.claude/skills/myskill/engine/lib.js')); module.exports = {};");
	writeFileSync(bad, "require(require('path').resolve(process.env.HOME, '.claude/skills/paper-style/engine/lib.js')); module.exports = {};");
	let r = await P.loadTest([["job/edit.js", ok]], skill);
	assert.deepEqual(r.errs, []);
	r = await P.loadTest([["job/edit.js", bad]], skill);
	assert.equal(r.errs.length, 1);
	assert.match(r.errs[0], /pod's home folder/);
	assert.equal(readFileSync(join(skill, "engine", "lib.js"), "utf8"), "module.exports = { ok: 1 };"); // the real skill survives the cleanup
	void other;
});

test("vf deliver: Windows/Mac-safe names, never over a different file", () => {
	assert.equal(V.safeTitle("How Did This Happen? The Challenger Explosion"), "How Did This Happen The Challenger Explosion");
	assert.equal(V.safeTitle('Peggy Carter Warned Steve About Doomsday... And Nobody Listened'), "Peggy Carter Warned Steve About Doomsday... And Nobody Listened");
	assert.equal(V.safeTitle('GTA 6: "Leaked" <Map> | 2026/27...'), "GTA 6 - 'Leaked' (Map) - 2026 - 27");
	assert.equal(V.safeTitle("CON"), "CON video");
	assert.equal(V.safeTitle("???"), "video");
	const taken = new Set(["/dl/A B.mp4", "/dl/A B (2).mp4"]);
	assert.deepEqual(V.deliverTarget("/dl", "A: B", ".mp4", () => false, (p: string) => taken.has(p.replace(/\\/g, "/"))).path.replace(/\\/g, "/"), "/dl/A - B.mp4");
	assert.equal(V.deliverTarget("/dl", "A B", ".mp4", () => false, (p: string) => taken.has(p.replace(/\\/g, "/"))).path.replace(/\\/g, "/"), "/dl/A B (3).mp4");
	assert.deepEqual(V.deliverTarget("/dl", "A B", ".mp4", (p: string) => p.endsWith("(2).mp4"), (p: string) => taken.has(p.replace(/\\/g, "/"))).exists, true);
});

test("vf stage: a returned render.log never replaces a different local log", () => {
	const job = process.platform === "win32" ? "C:\\j" : "/j";
	const p = process.platform === "win32" ? win32 : posix;
	assert.equal(V.stageFileDest(job, "render.log", "j_1", "aaa", "bbb"), p.join(job, "render.j_1.log"));
	assert.equal(V.stageFileDest(job, "render.log", "j_1", null, "bbb"), p.join(job, "render.log")); // none here yet
	assert.equal(V.stageFileDest(job, "render.log", "j_1", "bbb", "bbb"), p.join(job, "render.log")); // same content
	assert.equal(V.stageFileDest(job, "host.mp4", "j_1", "aaa", "bbb"), p.join(job, "host.mp4")); // only logs are kept apart
});

test("vf timer start: anchored on the message that hands over the voiceover/take", () => {
	const u = (ts: string, text: string | object[]) => JSON.stringify({ type: "user", timestamp: ts, message: { content: text } });
	const start = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", input: { command: "node scripts/vf.mjs timer start jobs/x" } }] } });
	const T = (s: string) => Date.parse(s);
	const chat = [u("2026-12-11T11:05:00Z", "fix the pod thing first"), u("2026-12-11T11:12:00Z", "ok now a doomsday video"), u("2026-12-11T11:18:00Z", "here is the voiceover E:/vo/doom-1211.mp3")];
	assert.equal(V.requestTimeFrom(chat.join("\n")), T("2026-12-11T11:18:00Z"));
	assert.equal(V.requestTimeFrom(chat.slice(0, 2).join("\n")), T("2026-12-11T11:05:00Z")); // no take yet: first message
	assert.equal(V.requestTimeFrom([u("2026-12-11T10:00:00Z", "take: https://drive.google.com/file/d/abc/view")].join("\n")), T("2026-12-11T10:00:00Z"));
	assert.equal(V.requestTimeFrom([u("2026-12-11T10:00:00Z", "hi"), u("2026-12-11T10:01:00Z", [{ type: "text", text: "this one" }, { type: "document", source: {} }])].join("\n")), T("2026-12-11T10:01:00Z"));
	// a second video in the same session: only messages after the first timer start count
	const two = [...chat, start, u("2026-12-11T15:00:00Z", "next video"), u("2026-12-11T15:02:00Z", "C:\\takes\\host.mov")];
	assert.equal(V.requestTimeFrom(two.join("\n")), T("2026-12-11T15:02:00Z"));
	assert.equal(V.requestTimeFrom([...chat, start].join("\n")), T("2026-12-11T11:18:00Z")); // nothing new: the claimed one
});

test("checks: black runs inside the render's expect.json windows are not problems; others still are", async () => {
	const { analyse, expectedBlack } = await import("../agent/checks.ts");
	const d = mkdtempSync(join(tmpdir(), "expect-"));
	const file = join(d, "final.mp4");
	assert.deepEqual(expectedBlack(file), []); // no expect.json: old behaviour
	writeFileSync(join(d, "final.expect.json"), JSON.stringify({ v: 1, black: [[4, 5], [2, 3], [2.9, 3.5], ["x", 1], [7, 6]], inserts: [] }));
	assert.deepEqual(expectedBlack(file), [[2, 3.5], [4, 5]]); // sorted, overlaps merged, bad entries dropped
	// 10 s at 10 fps, black (luma 0) at 2.0-3.5 s (a card, intended) and 6.0-7.0 s (not intended)
	const luma = Array.from({ length: 100 }, (_, i) => ((i >= 20 && i < 35) || (i >= 60 && i < 70) ? 0 : 120));
	const st = { fps: 10, luma, diff: luma.map(() => 0), prof: new Map() };
	const plain = analyse(st);
	assert.match(plain.problems.join(), /2 black run\(s\)/);
	const r = analyse(st, [], expectedBlack(file));
	assert.equal(r.black.length, 2); // still listed
	assert.equal(r.problems.length, 1);
	assert.match(r.problems[0], /^1 black run\(s\) inside the video: 6-7 s \(1 more inside intended black, not counted\)/);
	const all = analyse(st, [], [[1.9, 3.6], [5.95, 7.1]]);
	assert.deepEqual(all.problems, []);
});

test("normalizeLoudness: a mix already at -14 LUFS / <= -1.5 dBTP is left untouched (no re-encode)", async () => {
	const { normalizeLoudness } = await import("../agent/footage.ts");
	const { atLoudness, loudnessOf, must } = await import("../engine/ffmpeg.ts");
	assert.equal(atLoudness(null), false);
	assert.equal(atLoudness({ i: -14.4, tp: -1.6 }), true);
	assert.equal(atLoudness({ i: -14.6, tp: -2 }), false);
	assert.equal(atLoudness({ i: -14, tp: -1.2 }), false);
	assert.equal(atLoudness({ i: null, tp: -3 }), false);
	const f = join(mkdtempSync(join(tmpdir(), "loudskip-")), "a.mp4");
	await must("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=10:duration=6", "-f", "lavfi", "-i", "sine=f=440:d=6,volume=0.03",
		"-c:v", "libx264", "-c:a", "aac", "-shortest", f]);
	const lines: string[] = [];
	await normalizeLoudness(f, (...a: unknown[]) => lines.push(a.join(" "))); // quiet: brought to -14
	assert.match(lines.join(), /to -14 LUFS/);
	const l = await loudnessOf(f);
	assert.ok(atLoudness(l), JSON.stringify(l));
	const before = readFileSync(f);
	lines.length = 0;
	await normalizeLoudness(f, (...a: unknown[]) => lines.push(a.join(" ")));
	assert.match(lines.join(), /already at .* LUFS .* dBTP, left as it is/);
	assert.deepEqual(readFileSync(f), before);
});

test("vf stage: --skill doomsday ships doomsday's own folder (not gta's source.json); --skill-dir still wins", () => {
	const root = posix.join("/home", "u", ".claude", "skills");
	assert.equal(V.stageSkillDir("doomsday", undefined, root).replace(/\\/g, "/"), "/home/u/.claude/skills/doomsday");
	assert.equal(V.stageSkillDir("gta", undefined, root).replace(/\\/g, "/"), "/home/u/.claude/skills/gta");
	assert.equal(V.stageSkillDir("doomsday", "/x/kit"), "/x/kit");
});
