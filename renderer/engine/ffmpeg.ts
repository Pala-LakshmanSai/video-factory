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

/** Owner pref #72: every final mix plays at one level, -14 LUFS integrated (YouTube's reference), true peak <= -1.5 dBTP. */
// TP is the limiter ceiling: 2 dB under the -1.5 dBTP delivery limit because the AAC encode adds ~1.6 dB of inter-sample peak.
export const LOUDNESS = { I: -14, TP: -3.5 };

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
export async function loudnessFilter(file: string): Promise<string | null> {
	const a = await must("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index", "-of", "csv=p=0", file]);
	if (!a.stdout.trim()) return null;
	const i0 = await measureI(file);
	if (i0 === null) return null;
	const lim = 10 ** (LOUDNESS.TP / 20);
	const chain = (g: number) => `volume=${g.toFixed(2)}dB,aresample=192000,alimiter=limit=${lim.toFixed(3)}:attack=0.5:release=40:level=false,aresample=48000`;
	let gain = LOUDNESS.I - i0;
	for (let pass = 0; pass < 3; pass++) {
		const i = await measureI(file, chain(gain));
		if (i === null || Math.abs(i - LOUDNESS.I) <= 0.3) break;
		gain += LOUDNESS.I - i;
	}
	return chain(gain);
}
