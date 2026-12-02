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
// TP is the limiter target: it sits 2 dB under the -1.5 dBTP delivery limit because the AAC encode adds ~1.6 dB of inter-sample peak.
export const LOUDNESS = { I: -14, TP: -3.5 };

/**
 * The -af filter that brings `file`'s first audio stream to LOUDNESS: two-pass loudnorm in linear mode (a plain gain,
 * the mix's own dynamics kept; ffmpeg falls back to its gentle dynamic mode only when the gain would break the peak
 * limit). null when the file has no audio or only silence.
 */
export async function loudnessFilter(file: string): Promise<string | null> {
	const a = await must("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index", "-of", "csv=p=0", file]);
	if (!a.stdout.trim()) return null;
	const f = `loudnorm=I=${LOUDNESS.I}:TP=${LOUDNESS.TP}:LRA=50`;
	const r = await must("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", `${f}:print_format=json`, "-f", "null", "-"]);
	const m = JSON.parse(/\{[^{}]*"input_i"[^{}]*\}/.exec(r.stderr)?.[0] ?? "{}");
	if (!Number.isFinite(Number(m.input_i))) return null; // silent track measures -inf
	return `${f}:linear=true:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset},aresample=48000`;
}
