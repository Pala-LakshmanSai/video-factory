// ffmpeg / ffprobe helpers. Encoder per Prompt 6a: h264_nvenc (preset p5, cq 23) when a 1-frame probe
// works, else libx264 -preset veryfast -crf 20 (CPU pods, SPEC §9.1).
import { spawn } from "node:child_process";

export function run(cmd: string, args: string[], input?: NodeJS.ReadableStream): Promise<{ code: number; stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		const p = spawn(cmd, args, { stdio: [input ? "pipe" : "ignore", "pipe", "pipe"], windowsHide: true });
		let stdout = "";
		let stderr = "";
		p.stdout!.on("data", (d) => (stdout += d));
		p.stderr!.on("data", (d) => (stderr = (stderr + d).slice(-20000)));
		p.on("error", reject);
		p.on("close", (code) => resolve({ code: code ?? -1, stdout, stderr }));
		if (input && p.stdin) {
			// ffmpeg dying mid-stream (encoder error, OOM) must surface as its exit code, not an uncaught EPIPE.
			p.stdin.on("error", () => undefined);
			input.pipe(p.stdin);
		}
	});
}

export async function must(cmd: string, args: string[]) {
	const r = await run(cmd, args);
	if (r.code !== 0) throw new Error(`${cmd} ${args.slice(0, 6).join(" ")} … failed (${r.code}): ${r.stderr.slice(-1500)}`);
	return r;
}

export type Encoder = { name: "h264_nvenc" | "libx264"; args: string[] };

const NVENC: Encoder = { name: "h264_nvenc", args: ["-c:v", "h264_nvenc", "-preset", "p5", "-rc", "vbr", "-cq", "23", "-b:v", "0"] };
export const X264: Encoder = { name: "libx264", args: ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-threads", "4"] };
const COMMON = ["-pix_fmt", "yuv420p", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-map_metadata", "-1"];

let cached: Encoder | null = null;
export async function pickEncoder(): Promise<Encoder> {
	if (cached) return cached;
	if (process.env.FORCE_X264 === "1") return (cached = X264);
	const r = await run("ffmpeg", ["-hide_banner", "-f", "lavfi", "-i", "color=black:s=256x256:d=0.04", "-frames:v", "1", ...NVENC.args, "-f", "null", "-"]);
	if (r.code !== 0) console.error(`nvenc probe failed (${r.code}), using libx264:\n${r.stderr.slice(-1500)}`);
	return (cached = r.code === 0 ? NVENC : X264);
}
export const encoderArgs = (e: Encoder) => [...e.args, ...COMMON];

export async function durationOf(file: string): Promise<number> {
	const r = await must("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file]);
	return Number(r.stdout.trim());
}

/** Owner pref #72: every final mix plays at one level, -14 LUFS integrated (YouTube's reference), true peak <= MAX_TP dBTP. */
// TP is the first limiter ceiling: 2 dB under MAX_TP because the AAC encode adds inter-sample peak (~1.6 dB on most mixes,
// up to ~5 dB on transient-heavy ones: encodeLoud lowers the ceiling then).
export const LOUDNESS = { I: -14, TP: -3.5, MAX_TP: -1.5 };

/** Integrated loudness of `file`'s first audio stream after `af` (null when silent). */
async function measureI(file: string, af?: string): Promise<number | null> {
	const chain = `${af ? af + "," : ""}loudnorm=I=${LOUDNESS.I}:TP=-1.5:print_format=json`;
	const r = await must("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", chain, "-f", "null", "-"]);
	const i = Number(JSON.parse(/\{[^{}]*"input_i"[^{}]*\}/.exec(r.stderr)?.[0] ?? "{}").input_i);
	return Number.isFinite(i) ? i : null; // silent track measures -inf
}

/**
 * The -af filter that brings `file`'s first audio stream to LOUDNESS: a plain gain to -14 LUFS, then a 4x-oversampled
 * peak limiter at TP (true-peak safe). loudnorm is not used to apply it: on peaky mixes it drops to dynamic mode and
 * lands >1 LU short. When the limiter eats loudness, the shortfall is added back (up to 3 passes, within 0.3 LU).
 * null when the file has no audio or only silence.
 */
export async function loudnessFilter(file: string, tp = LOUDNESS.TP): Promise<string | null> {
	const a = await must("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index", "-of", "csv=p=0", file]);
	if (!a.stdout.trim()) return null;
	const i0 = await measureI(file);
	if (i0 === null) return null;
	const lim = 10 ** (tp / 20);
	const chain = (g: number) => `volume=${g.toFixed(2)}dB,aresample=192000,alimiter=limit=${lim.toFixed(3)}:attack=0.5:release=40:level=false,aresample=48000`;
	let gain = LOUDNESS.I - i0;
	for (let pass = 0; pass < 3; pass++) {
		const i = await measureI(file, chain(gain));
		if (i === null || Math.abs(i - LOUDNESS.I) <= 0.3) break;
		gain += LOUDNESS.I - i;
	}
	return chain(gain);
}

/** True peak (dBTP) of `file`'s first audio stream, null when it has none. */
export async function truePeak(file: string): Promise<number | null> {
	const r = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", "ebur128=peak=true", "-f", "null", "-"]);
	const tp = Number(/Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(r.stderr.slice(r.stderr.lastIndexOf("Summary")))?.[1]);
	return Number.isFinite(tp) ? tp : null;
}

/** Integrated loudness (LUFS) and true peak (dBTP) of `file`'s first audio stream in one pass; null without audio. */
export async function loudnessOf(file: string): Promise<{ i: number | null; tp: number | null } | null> {
	const a = await must("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index", "-of", "csv=p=0", file]);
	if (!a.stdout.trim()) return null;
	const r = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", "ebur128=peak=true", "-f", "null", "-"]);
	const sum = r.stderr.slice(r.stderr.lastIndexOf("Summary"));
	const i = Number(/I:\s+(-?[\d.]+) LUFS/.exec(sum)?.[1]), tp = Number(/Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(sum)?.[1]);
	return { i: Number.isFinite(i) ? i : null, tp: Number.isFinite(tp) ? tp : null };
}

/** A mix already at LOUDNESS: within 0.5 LU of -14 LUFS (inaudible) and true peak <= MAX_TP. */
export const atLoudness = (l: { i: number | null; tp: number | null } | null) =>
	!!l && l.i !== null && l.tp !== null && Math.abs(l.i - LOUDNESS.I) <= 0.5 && l.tp <= LOUDNESS.MAX_TP;

/**
 * Encode with the loudness filter of `src` (`encode(af)` writes `out`), then measure `out`: the AAC encoder overshoots
 * the limiter by 1.5-5 dB of true peak on transient-heavy mixes (whooshes, hits; found 2026-12-07 on a 22-min
 * washington-minutes mix, +1.2 dBTP from a -3.5 ceiling), so the ceiling drops by the overshoot and it encodes again
 * (at most 3 encodes). loudnessFilter keeps the level at -14 LUFS at every ceiling.
 */
export async function encodeLoud(src: string, out: string, encode: (af: string | null) => Promise<unknown>): Promise<void> {
	let tp = LOUDNESS.TP;
	for (let pass = 0; ; pass++) {
		const af = await loudnessFilter(src, tp);
		await encode(af);
		const peak = af ? await truePeak(out) : null;
		if (peak === null || peak <= LOUDNESS.MAX_TP || pass === 2) return;
		tp -= peak - LOUDNESS.MAX_TP + 0.3;
	}
}
