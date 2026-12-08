// Speed round 2: VF_PROGRESS -> pct/ETA, the footage preview checks, and the shared chunk helper (keys, grid, cache).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { FootageManifest } from "../../packages/contract/src/index.ts";
import { analyse, cutFrames, envOffset, FrameScan, previewAndChecks, shift1d, voiceTrack } from "../agent/checks.ts";
import { runCmd } from "../agent/footage.ts";
import { LineSplitter, parseProgress, Progress } from "../agent/progress.ts";

const H = createRequire(import.meta.url)("../agent/vf-chunks.cjs");
const hasFfmpeg = (() => { try { execFileSync("ffmpeg", ["-version"]); execFileSync("ffprobe", ["-version"]); return true; } catch { return false; } })();

test("VF_PROGRESS lines: parsed, split across chunks, turned into pct and an ETA", () => {
	assert.deepEqual(parseProgress("VF_PROGRESS 3 12"), { done: 3, total: 12 });
	assert.deepEqual(parseProgress("  VF_PROGRESS 15 12 "), { done: 12, total: 12 });
	assert.equal(parseProgress("VF_PROGRESS 3 0"), null);
	assert.equal(parseProgress("rendering VF_PROGRESS 3 12"), null);
	const got: string[] = [];
	const s = new LineSplitter((l) => got.push(l));
	s.push("a\nVF_PROG");
	s.push("RESS 1 2\r\nb");
	s.flush();
	assert.deepEqual(got, ["a", "VF_PROGRESS 1 2", "b"]);
	let t = 0;
	const p = new Progress(() => t);
	p.update(30, 120); // cached chunks arrive at once: no rate yet
	assert.equal(p.pct, 25);
	assert.equal(p.eta_s, undefined);
	t = 10_000;
	p.update(40, 120); // 10 chunks in 10 s -> 80 left = 80 s
	assert.equal(p.eta_s, 80);
	p.update(120, 120);
	assert.equal(p.eta_s, 0);
});

test("runCmd: progress lines go to onProgress, not the log", async () => {
	const dir = mkdtempSync(join(tmpdir(), "vf-prog-"));
	const m: FootageManifest = { v: 1, skill: "demo", cwd: ".", cmd: [process.execPath, "-e", "for (let i = 1; i <= 3; i++) console.log(`VF_PROGRESS ${i} 3`); console.log('hello'); console.log(process.env.VF_CHUNKS ? 'helper' : 'none')"], out: "", files: { "a.txt": { sha256: "e".repeat(64), size: 1 } } };
	const seen: [number, number][] = [], logs: string[] = [];
	const r = await runCmd(dir, m, (l: string) => logs.push(l), 0, 0, (d, t) => seen.push([d, t]));
	assert.equal(r.code, 0);
	assert.deepEqual(seen, [[1, 3], [2, 3], [3, 3]]);
	assert.ok(logs.some((l) => l.endsWith("hello")) && logs.some((l) => l.endsWith("helper")));
	assert.ok(!logs.some((l) => l.includes("VF_PROGRESS")));
	assert.ok(existsSync(join(dir, ".vf", "files.json")));
});

test("checks: one-frame flash, cut pair, black run, host jitter, from frame statistics", () => {
	const fps = 30, n = 300, luma: number[] = [], diff: number[] = [];
	for (let i = 0; i < n; i++) {
		const black = i >= 150 && i < 165;
		luma.push(black ? 16 : i === 60 ? 200 : 120);
		diff.push(i === 60 || i === 61 ? 80 : i === 90 || i === 95 ? 40 : black && i === 150 ? 100 : i === 165 ? 100 : 1);
	}
	const st = { fps, luma, diff, prof: new Map<number, { col: Float32Array; row: Float32Array }>() };
	// host window 200-260: a picture that jumps 2 px (at 160 wide) every frame
	for (let i = 200; i < 260; i++) {
		const col = new Float32Array(160), row = new Float32Array(90), off = i % 2 ? 2 : 0;
		for (let x = 0; x < 160; x++) col[x] = 128 + 60 * Math.sin((x + off) / 7);
		for (let y = 0; y < 90; y++) row[y] = 128 + 60 * Math.sin(y / 5);
		st.prof.set(i, { col, row });
	}
	const c = analyse(st, [[200 / fps, 260 / fps]]);
	assert.deepEqual(c.flashes, [2]);
	assert.ok(c.cut_pairs.includes(3)); // cuts at 90 and 95 frames: 0.17 s apart
	assert.deepEqual(c.black, [[5, 5.5]]);
	assert.ok(c.shake![0].jitter_px > 15, `jitter ${c.shake![0].jitter_px}`);
	assert.ok(c.problems.some((p) => /one-frame flash/.test(p)) && c.problems.some((p) => /moves/.test(p)) && c.problems.some((p) => /black run/.test(p)));
	assert.deepEqual(cutFrames([0, 1, 1, 30, 1, 1, 1]), [3]);
	const a = new Float32Array(160).map((_, x) => Math.sin(x / 9)), b = new Float32Array(160).map((_, x) => Math.sin((x - 1.5) / 9));
	assert.ok(Math.abs(shift1d(a, b, 6) - 1.5) < 0.3);
});

test("checks: A/V offset by envelope cross-correlation (render 120 ms late)", () => {
	const rate = 100, len = 200 * rate;
	let seed = 7;
	const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
	const voice = new Float32Array(len).map((_, i) => (Math.floor(i / 23) % 3 ? 1000 * rnd() : 50));
	const render = new Float32Array(len).map((_, i) => (i >= 12 ? voice[i - 12] : 0) + 100 * rnd());
	const r = envOffset(voice, render, rate);
	assert.ok(r.matched >= 3);
	assert.ok(Math.abs(r.offset_ms! - 120) <= 10, `offset ${r.offset_ms}`);
	assert.equal(envOffset(voice.subarray(0, 500), render.subarray(0, 500)).offset_ms, null);
	assert.equal(voiceTrack("/nope", ["job/voice.wav", "host/host.mp4"]), "host/host.mp4");
});

test("checks: FrameScan reads raw gray frames split anywhere", () => {
	const s = new FrameScan(30);
	const f = (v: number) => Buffer.alloc(160 * 90, v);
	const all = Buffer.concat([f(100), f(100), f(220), f(100)]);
	s.push(all.subarray(0, 5000));
	s.push(all.subarray(5000));
	assert.deepEqual(s.stats.luma, [100, 100, 220, 100]);
	assert.deepEqual(s.stats.diff, [0, 0, 120, 120]);
});

test("checks on a real render: preview 960x540 + a flash and a black run found", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
	const dir = mkdtempSync(join(tmpdir(), "vf-chk-"));
	const src = join(dir, "final.mp4");
	execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=640x360:r=30:d=4", "-f", "lavfi", "-i", "sine=f=440:d=4",
		"-vf", "drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='eq(n,40)',drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='between(n,70,84)'",
		"-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", src]);
	const out = join(dir, "preview.mp4");
	const c = await previewAndChecks(src, out, { bundleDir: dir, bundleFiles: [], log: () => {} });
	assert.equal(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", out], { encoding: "utf8" }).trim(), "960,540");
	assert.ok(c.flashes.some((t) => Math.abs(t - 40 / 30) < 0.05), JSON.stringify(c.flashes));
	assert.ok(c.black.some(([a, b]) => Math.abs(a - 70 / 30) < 0.05 && Math.abs(b - 85 / 30) < 0.05), JSON.stringify(c.black));
});

// ---------------------------------------------------------------- chunk helper
const fn = (f: (...a: unknown[]) => unknown, vf: unknown) => Object.assign(f, { _vf: vf });
function editOf(text = "HELLO", clip = "a.mp4") {
	const shots = [0, 1, 2, 3, 4, 5].map((i) => ({ id: `s${i}`, t0: i * 10, t1: (i + 1) * 10, clip: i === 2 ? clip : "b.mp4", src: 0 }));
	return {
		duration: 60, grain: 0.07, shots,
		gfx: [{ t0: 31, t1: 34, z: 5, draw: fn(() => text, { fn: "plate", args: [31, 34, text] }), _vf: { fn: "plate", args: [31, 34, text] } }],
	};
}

test("chunk keys: only the chunks an edit touches change; an opaque function makes its chunks unkeyable", () => {
	const dir = mkdtempSync(join(tmpdir(), "vf-key-"));
	const eng = join(dir, "engine");
	mkdirSync(eng);
	writeFileSync(join(eng, "render.js"), "// engine");
	writeFileSync(join(dir, "a.mp4"), "clip A");
	writeFileSync(join(dir, "b.mp4"), "clip B");
	const o = { engineDir: eng, fps: 30, crf: 17, bases: [dir] };
	const g = H.grid(1800, 30);
	assert.equal(g.length, 30); // 60 s -> 2 s chunks
	assert.deepEqual(g[0], { f0: 0, f1: 60 });
	const keys = (e: unknown) => { const pre = H.prepareKeys(e, o); return g.map((p: { f0: number; f1: number }) => H.chunkKey(pre, p.f0, p.f1, 30)); };
	const k1 = keys(editOf()), k2 = keys(editOf("HELLO!"));
	assert.ok(k1.every(Boolean));
	const changed = k1.map((k: string, i: number) => (k !== k2[i] ? i : -1)).filter((i: number) => i >= 0);
	assert.ok(changed.length > 0 && changed.every((i: number) => i >= 14 && i <= 17), `changed chunks ${changed}`); // 31-34 s +-1 s
	writeFileSync(join(dir, "a.mp4"), "clip A, new pick"); // the file's content, not its name
	const k3 = keys(editOf());
	const c3 = k1.map((k: string, i: number) => (k !== k3[i] ? i : -1)).filter((i: number) => i >= 0);
	assert.ok(c3.length > 0 && c3.every((i: number) => i >= 4 && i <= 20), `changed chunks ${c3}`); // chunks that see shot 2 (20-30 s) or a neighbour of it (10-40 s, +-1 s)
	const opaque = editOf();
	(opaque.gfx[0] as Record<string, unknown>)._vf = undefined;
	(opaque.gfx[0] as Record<string, unknown>).draw = () => "x"; // no factory description
	const k4 = keys(opaque);
	assert.equal(k4.filter((k: string | null) => k === null).length, 3); // 30-36 s: the chunks within 1 s of 31-34 s
	const global = { ...editOf(), onFrame: () => 1 };
	assert.equal(H.prepareKeys(global, o), null);
	// on a pod (the bundle's file list): opaque code is keyed with the whole bundle; a bundle change re-keys only its chunks
	mkdirSync(join(dir, ".vf"));
	writeFileSync(join(dir, ".vf", "files.json"), JSON.stringify({ "edit.js": ["aa", 1] }));
	process.env.VF_BUNDLE = dir;
	try {
		const k5 = keys(opaque);
		assert.ok(k5.every(Boolean));
		assert.deepEqual(k5.map((k: string, i: number) => (k === k3[i] ? i : -1)).filter((i: number) => i >= 0), k4.map((k: string | null, i: number) => (k ? i : -1)).filter((i: number) => i >= 0));
		assert.deepEqual(keys(opaque), k5); // same bundle, same keys (another pod finds them)
		assert.ok(H.prepareKeys(global, o)); // a global function too
		const d2 = mkdtempSync(join(tmpdir(), "vf-key2-"));
		mkdirSync(join(d2, ".vf"));
		writeFileSync(join(d2, ".vf", "files.json"), JSON.stringify({ "edit.js": ["bb", 1] }));
		process.env.VF_BUNDLE = d2;
		const k6 = keys(opaque);
		assert.deepEqual(k6.map((k: string, i: number) => (k !== k5[i] ? i : -1)).filter((i: number) => i >= 0), [15, 16, 17]);
	} finally {
		delete process.env.VF_BUNDLE;
	}
});

test("renderChunks: second run reuses every chunk; a text fix re-renders only its chunks", { skip: !hasFfmpeg && "no ffmpeg" }, async () => {
	const dir = mkdtempSync(join(tmpdir(), "vf-cache-"));
	const eng = join(dir, "engine");
	mkdirSync(eng);
	writeFileSync(join(eng, "render.js"), "// engine");
	writeFileSync(join(dir, "a.mp4"), "A");
	writeFileSync(join(dir, "b.mp4"), "B");
	process.env.VF_CHUNK_DIR = join(dir, "cache");
	delete process.env.CP_URL;
	const run = async (text: string) => {
		const tmp = mkdtempSync(join(dir, "run-"));
		const rendered: number[] = [];
		const parts = await H.renderChunks({
			edit: editOf(text), fps: 30, total: 1800, engineDir: eng, editFile: join(dir, "edit.js"), crf: 17, tmp, jobs: 4, log: () => {}, onProgress: (d: number, n: number) => lines.push(`VF_PROGRESS ${d} ${n}`),
			fallback: () => [{ f0: 0, f1: 1800 }],
			renderOne: async (p: { f0: number; f1: number; file: string }) => {
				rendered.push(p.f0);
				execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=gray:s=64x36:r=30`, "-frames:v", String(p.f1 - p.f0), "-c:v", "libx264", p.file]);
			},
		});
		return { parts, rendered };
	};
	const lines: string[] = [];
	try {
		const a = await run("HELLO");
		assert.equal(a.rendered.length, 30);
		const b = await run("HELLO");
		assert.equal(b.rendered.length, 0);
		assert.equal(b.parts.length, 30);
		const c = await run("HELLO!");
		assert.ok(c.rendered.length >= 1 && c.rendered.length <= 4, `re-rendered ${c.rendered}`);
	} finally {
		delete process.env.VF_CHUNK_DIR;
	}
	assert.ok(lines.some((l) => l.startsWith("VF_PROGRESS 1800 1800")));
	assert.ok(readdirSync(join(dir, "cache")).filter((f) => f.endsWith(".mp4")).length >= 31);
});

test("encoder cap and qa ranges", { skip: false }, async () => {
	process.env.VF_THREADS = "32";
	assert.equal(H.encoderCap(), 32);
	process.env.VF_THREADS = "6";
	assert.equal(H.encoderCap(), 6);
	process.env.VF_MAX_ENCODERS = "24";
	assert.equal(H.encoderCap(), 24);
	delete process.env.VF_MAX_ENCODERS;
	delete process.env.VF_THREADS;
	const dir = mkdtempSync(join(tmpdir(), "vf-qa-"));
	const script = join(dir, "render.js");
	// a fake render.js qa: one problem in the range that holds 70 s, printed like toyautopsy's
	writeFileSync(script, "const [,, cmd, e, step, a, b] = process.argv; if (+a <= 70 && 70 < +b) { console.log('overlap: x x y [shot 70]  @ 70.00'); console.log('1 layout problems'); process.exitCode = 2; } else console.log('layout OK');");
	const lines: string[] = [];
	const n = await H.qaRanges({ script, editFile: "edit.js", duration: 150, step: 0.25, rangeS: 60, jobs: 2, onProgress: (d: number, t: number) => lines.push(`VF_PROGRESS ${d} ${t}`), print: (l: string) => lines.push(l) });
	assert.equal(n, 1);
	assert.ok(lines.includes("overlap: x x y [shot 70]  @ 70.00"));
	assert.ok(lines.some((l) => l.startsWith("VF_PROGRESS 3 3")));
});
