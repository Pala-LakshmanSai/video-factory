// Style "footage": a moving preview of the finished render plus automatic checks, made on the pod in one decode pass
// (owner 2026-12-07: 12 stills never showed shake, one-frame flashes or A/V sync; those only turned up in the final).
//   ffmpeg -i final.mp4 -> 960x540 mp4 (preview, uploaded via the stage output path)
//                       -> 160x90 gray frames on stdout -> per-frame luma + change -> flashes, cut pairs, black runs,
//                          host-window jitter (cuts.json segments)
//   render audio vs the voice track (host/host.mp4 or voice.wav): envelope cross-correlation -> A/V offset
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { RenderChecks } from "../../packages/contract/src/index.ts";

const FW = 160, FH = 90, FPX = FW * FH;
export const PREVIEW_W = 960, PREVIEW_H = 540;

/** Per-frame statistics of the decoded 160x90 gray stream (exported for tests). */
export interface FrameStats { fps: number; luma: number[]; diff: number[]; prof: Map<number, { col: Float32Array; row: Float32Array }> }

/** Feed raw 160x90 gray frames; keeps luma/diff per frame and row/column profiles inside `windows` (seconds). */
export class FrameScan {
	stats: FrameStats;
	private prev: Uint8Array | null = null;
	private buf: Buffer = Buffer.alloc(0);
	private windows: [number, number][];
	constructor(fps: number, windows: [number, number][] = []) {
		this.windows = windows;
		this.stats = { fps, luma: [], diff: [], prof: new Map() };
	}
	push(chunk: Buffer) {
		this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
		let off = 0;
		while (this.buf.length - off >= FPX) {
			this.frame(this.buf.subarray(off, off + FPX));
			off += FPX;
		}
		this.buf = this.buf.subarray(off);
	}
	private frame(f: Uint8Array) {
		const i = this.stats.luma.length, t = i / this.stats.fps;
		let sum = 0, d = 0;
		for (let k = 0; k < FPX; k++) sum += f[k];
		if (this.prev) for (let k = 0; k < FPX; k++) d += Math.abs(f[k] - this.prev[k]);
		this.stats.luma.push(sum / FPX);
		this.stats.diff.push(this.prev ? d / FPX : 0);
		if (this.windows.some(([a, b]) => t >= a && t < b)) {
			const col = new Float32Array(FW), row = new Float32Array(FH);
			for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
				const v = f[y * FW + x];
				col[x] += v / FH;
				row[y] += v / FW;
			}
			this.stats.prof.set(i, { col, row });
		}
		this.prev = Uint8Array.from(f);
	}
}

const median = (a: number[]) => {
	if (!a.length) return 0;
	const s = [...a].sort((x, y) => x - y);
	return s[Math.floor(s.length / 2)];
};
const r2 = (x: number) => Math.round(x * 100) / 100;

/** host.py flicker_cuts: a cut is a change spike well above its neighbours (frame index of the new picture). */
export function cutFrames(diff: number[], big = 6): number[] {
	const out: number[] = [];
	for (let i = 1; i < diff.length; i++) {
		const nb = [...diff.slice(Math.max(1, i - 3), i), ...diff.slice(i + 1, i + 4)];
		if (diff[i] > big && diff[i] > 2.5 * median(nb)) out.push(i);
	}
	return out;
}

/** Sub-pixel shift between two 1-D profiles (SAD minimum, parabola through its neighbours), within +-maxS. */
export function shift1d(a: Float32Array, b: Float32Array, maxS: number): number {
	const n = a.length, sad: number[] = [];
	for (let s = -maxS; s <= maxS; s++) {
		let e = 0, k = 0;
		for (let i = maxS; i < n - maxS; i++) (e += Math.abs(a[i] - b[i + s])), k++;
		sad.push(e / k);
	}
	let m = 0;
	for (let i = 1; i < sad.length; i++) if (sad[i] < sad[m]) m = i;
	let frac = 0;
	if (m > 0 && m < sad.length - 1) {
		const den = sad[m - 1] - 2 * sad[m] + sad[m + 1];
		if (den > 1e-9) frac = (0.5 * (sad[m - 1] - sad[m + 1])) / den;
	}
	return m - maxS + frac;
}

/**
 * The checks over a finished scan. windows: host segments (style timeline, seconds). intended: black the style meant
 * (the render's `<stem>.expect.json` "black" windows: drawn cards, black.png shots); a black run inside one of them
 * (0.15 s slack each side) stays in `black` but is not a problem.
 */
export function analyse(st: FrameStats, windows: [number, number][] = [], intended: [number, number][] = []): Omit<RenderChecks, "av"> {
	const { fps, luma, diff } = st, n = luma.length, T = 25;
	const flashes: number[] = [];
	for (let i = 1; i < n - 1; i++) {
		const a = luma[i] - luma[i - 1], b = luma[i] - luma[i + 1];
		if (Math.abs(a) > T && Math.abs(b) > T && Math.sign(a) === Math.sign(b) && Math.abs(luma[i - 1] - luma[i + 1]) < T / 2) flashes.push(r2(i / fps));
	}
	const cuts = cutFrames(diff);
	const cutPairs: number[] = [];
	for (let k = 1; k < cuts.length; k++) if ((cuts[k] - cuts[k - 1]) / fps < 0.4) cutPairs.push(r2(cuts[k - 1] / fps));
	const black: [number, number][] = [];
	for (let i = 0; i < n; ) {
		if (luma[i] >= 22) { i++; continue; }
		let j = i;
		while (j < n && luma[j] < 22) j++;
		if ((j - i) / fps >= 0.2) black.push([r2(i / fps), r2(j / fps)]);
		i = j;
	}
	const cutSet = new Set(cuts);
	const shake = windows.map(([a, b]) => {
		const d: number[] = [];
		for (let i = Math.ceil(a * fps) + 1; i < Math.min(n, Math.floor(b * fps)); i++) {
			const p = st.prof.get(i - 1), q = st.prof.get(i);
			if (!p || !q || cutSet.has(i)) continue;
			d.push(Math.hypot(shift1d(p.col, q.col, 6), shift1d(p.row, q.row, 4)));
		}
		// jitter: typical frame-to-frame picture shift, in 1080p pixels (160 px -> 1920 px); a locked host is ~0
		return { start: r2(a), end: r2(b), jitter_px: r2(median(d) * (1920 / FW)) };
	});
	const problems: string[] = [];
	if (flashes.length) problems.push(`${flashes.length} one-frame flash(es) at ${flashes.slice(0, 8).join(", ")} s`);
	if (cutPairs.length) problems.push(`${cutPairs.length} cut pair(s) under 0.4 s apart at ${cutPairs.slice(0, 8).join(", ")} s (a flash, or a quick insert: look)`);
	const inner = black.filter(([s, e]) => s > 0.5 && e < n / fps - 0.5);
	const longBlack = inner.filter(([s, e]) => !intended.some(([a, b]) => s >= a - 0.15 && e <= b + 0.15));
	const meant = inner.length - longBlack.length;
	if (longBlack.length) problems.push(`${longBlack.length} black run(s) inside the video: ${longBlack.slice(0, 5).map(([s, e]) => `${s}-${e}`).join(", ")} s${meant ? ` (${meant} more inside intended black, not counted)` : ""}`);
	for (const w of shake) if (w.jitter_px > 2) problems.push(`host window ${w.start}-${w.end} s moves ${w.jitter_px} px a frame (the host must be locked off)`);
	return { v: 1, seconds: r2(n / fps), flashes: flashes.slice(0, 200), cut_pairs: cutPairs.slice(0, 200), black: black.slice(0, 100), ...(windows.length ? { shake } : {}), problems };
}

/** Mono 100 Hz RMS envelope of a file's first audio stream. */
async function envelope(file: string): Promise<Float32Array> {
	const raw = await new Promise<Buffer>((res, rej) => {
		const p = spawn("ffmpeg", ["-v", "error", "-i", file, "-map", "0:a:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"], { stdio: ["ignore", "pipe", "pipe"] });
		const parts: Buffer[] = [];
		p.stdout.on("data", (d: Buffer) => parts.push(d));
		p.on("error", rej);
		p.on("close", (c) => (c === 0 ? res(Buffer.concat(parts)) : rej(new Error(`ffmpeg audio ${file}: exit ${c}`))));
	});
	const s = new Int16Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 2));
	const env = new Float32Array(Math.floor(s.length / 80));
	for (let i = 0; i < env.length; i++) {
		let e = 0;
		for (let k = i * 80; k < i * 80 + 80; k++) e += s[k] * s[k];
		env[i] = Math.sqrt(e / 80);
	}
	return env;
}

/** Lag (seconds, + = render audio late) of `b` against `a` in 20 s windows every 45 s; median of confident windows. */
export function envOffset(a: Float32Array, b: Float32Array, rate = 100, maxLag = 50): { offset_ms: number | null; matched: number; spread_ms: number } {
	const lags: number[] = [];
	const W = 20 * rate;
	for (let s = maxLag; s + W + maxLag < Math.min(a.length, b.length); s += 45 * rate) {
		const x = a.subarray(s, s + W);
		const mx = x.reduce((p, v) => p + v, 0) / W;
		let best = -2, bestL = 0;
		const cor: number[] = [];
		for (let L = -maxLag; L <= maxLag; L++) {
			const y = b.subarray(s + L, s + L + W);
			const my = y.reduce((p, v) => p + v, 0) / W;
			let num = 0, dx = 0, dy = 0;
			for (let i = 0; i < W; i++) {
				const u = x[i] - mx, v = y[i] - my;
				num += u * v;
				dx += u * u;
				dy += v * v;
			}
			const c = dx && dy ? num / Math.sqrt(dx * dy) : 0;
			cor.push(c);
			if (c > best) (best = c), (bestL = L);
		}
		if (best < 0.5) continue; // music, silence or a different take here: not judged
		const m = bestL + maxLag;
		let frac = 0;
		if (m > 0 && m < cor.length - 1) {
			const den = cor[m - 1] - 2 * cor[m] + cor[m + 1];
			if (den < -1e-9) frac = (0.5 * (cor[m - 1] - cor[m + 1])) / den;
		}
		lags.push((bestL + frac) / rate);
	}
	if (lags.length < 3) return { offset_ms: null, matched: lags.length, spread_ms: 0 };
	const s = [...lags].sort((p, q) => p - q);
	return { offset_ms: Math.round(median(lags) * 1000), matched: lags.length, spread_ms: Math.round((s[Math.floor(s.length * 0.75)] - s[Math.floor(s.length * 0.25)]) * 1000) };
}

/** The voice track a bundle's render should line up with: the host take, else voice.wav / voiceover.wav. */
export function voiceTrack(dir: string, files: string[]): string | null {
	if (files.includes("host/host.mp4")) return "host/host.mp4";
	const v = files.filter((f) => /(^|\/)(voice|voiceover)\.(wav|mp3|m4a|flac)$/i.test(f)).sort((a, b) => a.split("/").length - b.split("/").length)[0];
	return v && existsSync(join(dir, v)) ? v : null;
}

/** Host windows from the bundle's host/cuts.json (segments start/end), or none. */
export function hostWindows(dir: string): [number, number][] {
	try {
		const c = JSON.parse(readFileSync(join(dir, "host/cuts.json"), "utf8")) as { segments?: { start: number; end: number }[] };
		return (c.segments ?? []).filter((s) => s.end > s.start).map((s) => [s.start, s.end]);
	} catch {
		return [];
	}
}

/**
 * Black the render meant to have: `<render stem>.expect.json` next to it (doomsday's render_edit.py writes
 * {"v":1, "black": [[t0,t1],...], "inserts": [...]}), merged into sorted windows. None when missing or unreadable.
 */
export function expectedBlack(file: string): [number, number][] {
	try {
		const e = JSON.parse(readFileSync(file.replace(/\.[^./\\]+$/, "") + ".expect.json", "utf8")) as { black?: unknown };
		const w = (Array.isArray(e.black) ? e.black : [])
			.filter((x): x is [number, number] => Array.isArray(x) && Number.isFinite(x[0]) && Number.isFinite(x[1]) && x[1] > x[0])
			.map(([a, b]) => [a, b] as [number, number])
			.sort((p, q) => p[0] - q[0]);
		const out: [number, number][] = [];
		for (const [a, b] of w) {
			const last = out[out.length - 1];
			if (last && a <= last[1]) last[1] = Math.max(last[1], b);
			else out.push([a, b]);
		}
		return out;
	} catch {
		return [];
	}
}

/**
 * One ffmpeg pass over the finished render: the 960x540 preview at `out` and the frame scan; then the audio check.
 * Never throws for a check that cannot run (it is reported); throws only if the preview itself could not be made.
 */
export async function previewAndChecks(file: string, out: string, o: { bundleDir: string; bundleFiles: string[]; fps?: number; log?: (...a: unknown[]) => void }): Promise<RenderChecks> {
	const log = o.log ?? console.log, fps = o.fps ?? 30;
	const windows = hostWindows(o.bundleDir);
	const scan = new FrameScan(fps, windows);
	const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", file,
		"-filter_complex", `[0:v]split=2[a][b];[a]scale=${PREVIEW_W}:${PREVIEW_H}:force_original_aspect_ratio=decrease,pad=${PREVIEW_W}:${PREVIEW_H}:(ow-iw)/2:(oh-ih)/2[p];[b]fps=${fps},scale=${FW}:${FH},format=gray[g]`,
		"-map", "[p]", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out,
		"-map", "[g]", "-f", "rawvideo", "pipe:1"];
	const t0 = performance.now();
	await new Promise<void>((res, rej) => {
		const p = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
		let err = "";
		p.stdout.on("data", (d: Buffer) => scan.push(d));
		p.stderr.on("data", (d: Buffer) => (err = (err + d).slice(-2000)));
		p.on("error", rej);
		p.on("close", (c) => (c === 0 ? res() : rej(new Error(`preview ffmpeg exited ${c}: ${err}`))));
	});
	const intended = expectedBlack(file);
	const checks: RenderChecks = analyse(scan.stats, windows, intended);
	const voice = voiceTrack(o.bundleDir, o.bundleFiles);
	if (voice) {
		try {
			const [a, b] = await Promise.all([envelope(join(o.bundleDir, voice)), envelope(file)]);
			const r = envOffset(a, b);
			checks.av = { offset_ms: r.offset_ms, matched: r.matched, voice, ...(r.offset_ms === null ? { note: "too few windows where the voice stands out to judge" } : r.spread_ms > 40 ? { note: `offset varies by ${r.spread_ms} ms (a style that moves the voice: judge by eye)` } : {}) };
			if (r.offset_ms !== null && Math.abs(r.offset_ms) > 45 && r.spread_ms <= 40) checks.problems.push(`audio is ${r.offset_ms} ms ${r.offset_ms > 0 ? "late" : "early"} against ${voice} (over a frame and a half)`);
		} catch (e) {
			checks.av = { offset_ms: null, matched: 0, voice, note: (e as Error).message.slice(0, 200) };
		}
	}
	log(`preview + checks in ${((performance.now() - t0) / 1000).toFixed(1)} s: ${checks.problems.length ? checks.problems.join("; ") : "clean"}`);
	return checks;
}
