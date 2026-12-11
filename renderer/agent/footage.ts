// Style "footage" (skill styles: doomsday, gta, aviation, paper-style): GET /input/bundle -> download every file
// (sha256-verified, kept across rerenders) -> run the skill's own render command with every vCPU -> the mp4.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, lstatSync, openAsBlob, readdirSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, statfs, symlink, writeFile } from "node:fs/promises";
import { availableParallelism, cpus, homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { BundleOut, FootageManifest } from "../../packages/contract/src/index.ts";
import { atLoudness, encodeLoud, loudnessOf, must } from "../engine/ffmpeg.ts";
import { fileURLToPath } from "node:url";
import { LineSplitter, parseProgress } from "./progress.ts";

/** The shared chunk helper in this image (renderer/agent/vf-chunks.cjs); a bundle may ship its own at .vf/chunks.cjs. */
export const CHUNKS_HELPER = fileURLToPath(new URL("./vf-chunks.cjs", import.meta.url));

const SHA = /^[0-9a-f]{64}$/;
const PAR = 8; // parallel downloads

/** Bundle-relative path that stays inside the bundle (no absolute paths, no "..", no backslashes). */
export function safeRel(p: string): boolean {
	return typeof p === "string" && !!p && !p.startsWith("/") && !p.includes("\\") && !p.includes("\0") && !p.split("/").some((s) => s === ".." || s === "");
}

export function checkManifest(m: FootageManifest): void {
	if (m?.v !== 1) throw new Error("footage bundle rejected: manifest v must be 1");
	if (!Array.isArray(m.cmd) || !m.cmd.length || !m.cmd.every((a) => typeof a === "string")) throw new Error("footage bundle rejected: cmd must be a non-empty argv array");
	if (m.returns !== undefined && (!Array.isArray(m.returns) || !m.returns.length || !m.returns.every((r) => r === "." || safeRel(r)))) throw new Error("footage bundle rejected: returns must be a non-empty list of bundle-relative paths");
	for (const p of [...(m.returns ? [] : [m.out]), ...Object.keys(m.files ?? {})]) if (!safeRel(p)) throw new Error(`footage bundle rejected: unsafe path "${p}"`);
	if (m.cwd !== "." && !safeRel(m.cwd)) throw new Error(`footage bundle rejected: unsafe cwd "${m.cwd}"`);
	for (const [p, f] of Object.entries(m.files)) if (!SHA.test(f?.sha256) || !(f.size >= 0)) throw new Error(`footage bundle rejected: bad sha256/size for "${p}"`);
}

async function download(url: string, dest: string, sha: string, size: number) {
	const tmp = `${dest}.part`;
	await mkdir(dirname(dest), { recursive: true });
	const res = await fetch(url, { signal: AbortSignal.timeout(30 * 60_000) });
	if (res.status !== 200 || !res.body) throw new Error(`download ${dest}: ${res.status}`);
	const h = createHash("sha256");
	let n = 0;
	await pipeline(Readable.fromWeb(res.body as never), async function* (src) {
		for await (const c of src) {
			h.update(c);
			n += c.length;
			yield c;
		}
	}, createWriteStream(tmp));
	if (n !== size || h.digest("hex") !== sha) throw new Error(`download ${dest}: content does not match the manifest`);
	await rename(tmp, dest);
}

/**
 * Materialize the bundle in `dir`. Files already there from an earlier round (same path + sha) are kept, so a
 * revised bundle only fetches what changed. Links expire after an hour: each retry asks for fresh ones.
 */
export async function fetchBundle(dir: string, get: () => Promise<BundleOut>, have: Map<string, string>, log = console.log): Promise<FootageManifest> {
	for (let attempt = 1; ; attempt++) {
		const { manifest, links } = await get();
		checkManifest(manifest);
		const groups = partGroups(manifest);
		// a big file already joined from these exact parts on this pod: its parts are not fetched again; otherwise
		// every part is fetched (the parts of an earlier join were deleted)
		for (const [target, parts] of groups) {
			const key = partsKey(manifest, parts);
			for (const p of parts) have.get(target) === key ? have.set(p, manifest.files[p].sha256) : have.delete(p);
		}
		const todo = Object.entries(manifest.files).filter(([p, f]) => have.get(p) !== f.sha256);
		const bytes = todo.reduce((a, [, f]) => a + f.size, 0);
		log(`footage bundle: ${Object.keys(manifest.files).length} files, ${todo.length} to fetch (${(bytes / 1e6).toFixed(0)} MB)`);
		const errs: string[] = [];
		let i = 0;
		await Promise.all(Array.from({ length: Math.min(PAR, todo.length) }, async () => {
			while (i < todo.length) {
				const [p, f] = todo[i++];
				try {
					if (!links[f.sha256]) throw new Error(`no link for ${p}`);
					await download(links[f.sha256], join(dir, p), f.sha256, f.size);
					have.set(p, f.sha256);
				} catch (e) {
					errs.push((e as Error).message);
				}
			}
		}));
		if (!errs.length) {
			await joinParts(dir, manifest, groups, have, log);
			return manifest;
		}
		if (attempt >= 3) throw new Error(`footage bundle download failed: ${errs.slice(0, 5).join("; ")}`);
		log(`footage bundle: ${errs.length} downloads failed, retrying with fresh links: ${errs[0]}`);
	}
}

/**
 * Files over 1 GiB arrive as byte parts "<path>.vfpart000", "<path>.vfpart001", ... (vf.mjs uploads each part on its
 * own: a multi-GB take in one PUT died with ECONNRESET, and a dropped upload resumes part by part). They are joined
 * into <path> here, before the command runs, and the parts deleted.
 */
const PART = /^(.*)\.vfpart(\d{3})$/;
export function partGroups(m: FootageManifest): Map<string, string[]> {
	const g = new Map<string, string[]>();
	for (const p of Object.keys(m.files)) {
		const x = PART.exec(p);
		if (x) g.set(x[1], [...(g.get(x[1]) ?? []), p]);
	}
	for (const parts of g.values()) parts.sort();
	return g;
}
const partsKey = (m: FootageManifest, parts: string[]) => `parts:${parts.map((p) => m.files[p].sha256).join(",")}`;
async function joinParts(dir: string, m: FootageManifest, groups: Map<string, string[]>, have: Map<string, string>, log = console.log) {
	for (const [target, parts] of groups) {
		const key = partsKey(m, parts), dest = join(dir, target);
		if (have.get(target) === key && existsSync(dest)) continue;
		const tmp = `${dest}.joining`, out = createWriteStream(tmp);
		for (const p of parts) await pipeline(createReadStream(join(dir, p)), out, { end: false });
		await new Promise<void>((ok, bad) => out.end((e?: Error | null) => (e ? bad(e) : ok())));
		const size = parts.reduce((a, p) => a + m.files[p].size, 0);
		if ((await stat(tmp)).size !== size) throw new Error(`join ${target}: ${(await stat(tmp)).size} bytes, expected ${size}`);
		await rename(tmp, dest);
		for (const p of parts) await rm(join(dir, p), { force: true });
		have.set(target, key);
		log(`footage bundle: joined ${target} from ${parts.length} parts (${(size / 1e9).toFixed(2)} GB)`);
	}
}

const readOr = (f: string) => { try { return readFileSync(f, "utf8").trim(); } catch { return ""; } };

/**
 * vCPUs this container may use. A RunPod pod sees every host core (os.cpus(): 192 on a 32-vCPU CPU pod) but is
 * limited by its cgroup CPU quota; sizing parallelism from the host count made ffmpeg run 192 workers x 192 threads
 * and die (found live 2026-11-27). Quota (cgroup v2 cpu.max, v1 cfs) -> affinity -> cpus().
 */
export function podVcpus(): number {
	const [q, per] = readOr("/sys/fs/cgroup/cpu.max").split(/\s+/);
	let n = q && q !== "max" ? Number(q) / Number(per) : NaN;
	if (!(n > 0)) {
		const q1 = Number(readOr("/sys/fs/cgroup/cpu/cpu.cfs_quota_us")), p1 = Number(readOr("/sys/fs/cgroup/cpu/cpu.cfs_period_us"));
		n = q1 > 0 && p1 > 0 ? q1 / p1 : NaN;
	}
	return Math.max(1, Math.min(availableParallelism(), Number.isFinite(n) ? Math.ceil(n) : cpus().length));
}

/**
 * Run the manifest's command (argv, no shell) in the bundle with every vCPU the pod has: VF_THREADS = that count,
 * and (Linux) pinned to that many cores with taskset, so ffmpeg/x264/filters size their own threads from it too.
 */
export async function runBundle(dir: string, m: FootageManifest, log = console.log, onProgress?: (done: number, total: number) => void): Promise<string> {
	const out = join(dir, m.out);
	await rm(out, { force: true });
	const { code, tail, limits, stalled } = await runCmd(dir, m, log, 0, STALL_S, onProgress);
	// runCmd already decoded Buffer dumps and appended the last stderr lines to a failed command's tail
	if (stalled) throw new RenderStalled(`${m.skill} render hung: no output and no CPU for ${STALL_S} s`);
	if (code !== 0) throw new Error(`${m.skill} render exited ${code} (${limits}):\n${tail}`);
	if (!existsSync(out) || !(await stat(out)).size) throw new Error(`${m.skill} render finished but wrote no ${m.out}:\n${tail}`);
	await normalizeLoudness(out, log);
	return out;
}

/**
 * Owner pref #72: every skill's mix leaves the pod at one level (LOUDNESS); the video stream is copied untouched.
 * A mix the skill already made at -14 LUFS / <= -1.5 dBTP (doomsday's render_edit.py) is left as it is: one measuring
 * pass instead of three more and an AAC re-encode (and no second generation of AAC loss).
 */
export async function normalizeLoudness(file: string, log = console.log): Promise<void> {
	const now = await loudnessOf(file);
	if (!now) return; // no audio
	if (atLoudness(now)) return log(`loudness: ${file} already at ${now.i} LUFS / ${now.tp} dBTP, left as it is`);
	const tmp = `${file}.loud.mp4`;
	let filter = null as string | null;
	await encodeLoud(file, tmp, (af) => {
		filter = af;
		return af ? must("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", file, "-map", "0:v?", "-map", "0:a:0", "-c:v", "copy", "-af", af, "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", tmp]) : Promise.resolve();
	});
	if (!filter) return;
	await rename(tmp, file);
	log(`loudness: ${file} to -14 LUFS (${filter})`);
}

/**
 * A render with no output and no CPU use for this long is hung, not working (seen 2026-12-01, j_9f381ded1a4049ce: a
 * skill render sat at 0 % for 32 min on one pod; the same bundle took 2.5 min on another). It is stopped and the pod
 * replaced, instead of holding a paid pod until the job's lease (2 h or more for skill videos) runs out. Footage
 * renders only: a stage may wait silently on a remote API (Kie, Suno) for many minutes.
 */
export const STALL_S = Number(process.env.VF_STALL_S) || 900;
export class RenderStalled extends Error {}

/** CPU seconds used so far by the live processes of group `pgid` (Linux /proc; null elsewhere). */
export function groupCpuS(pgid: number): number | null {
	if (process.platform !== "linux") return null;
	let ticks = 0;
	for (const d of readdirSync("/proc")) {
		if (!/^\d+$/.test(d)) continue;
		const st = readOr(`/proc/${d}/stat`);
		const f = st.slice(st.lastIndexOf(")") + 2).split(" "); // after "pid (comm) ": state ppid pgrp ...
		if (Number(f[2]) === pgid) ticks += Number(f[11]) + Number(f[12]) + Number(f[13]) + Number(f[14]); // utime stime cutime cstime
	}
	return ticks / 100; // USER_HZ
}

/** The command itself: exit code, the last 8000 characters of its output, and the pod's limits line. */
export async function runCmd(dir: string, m: FootageManifest, log = console.log, limitS = 0, stallS = 0, onProgress?: (done: number, total: number) => void): Promise<{ code: number; tail: string; limits: string; timedOut: boolean; stalled: boolean; lastLine: string }> {
	await mkdir(join(dir, m.cwd), { recursive: true }); // a stage that only reads --with files ships no job/ files
	const n = podVcpus();
	// VF_BUNDLE: the bundle root, for commands that point at shipped files outside their cwd (vf stage --with).
	// VF_CHUNKS / VF_CHUNK_DIR: the shared chunk helper (render.js chunk cache, progress, encoder cap) and its local
	// cache, kept with the bundle across revisions on this pod (a bundle's own .vf/chunks.cjs wins: newer than the image).
	// the bundle's file shas for the chunk helper's keys (it trusts one only while the file is unchanged since now)
	await mkdir(join(dir, ".vf"), { recursive: true });
	await writeFile(join(dir, ".vf", "files.json"), JSON.stringify(Object.fromEntries(Object.entries(m.files ?? {}).map(([p, f]) => [p, [f.sha256, f.size]]))));
	const shipped = join(dir, ".vf", "chunks.cjs");
	// HOME set explicitly, and the skill reachable at $HOME/.claude/skills/<skill> as on the owner's machine: 9 stage jobs
	// failed with "Cannot find module '/home/vf/.claude/skills/<skill>/engine/...'" (edit.js required the engine via $HOME)
	const home = process.env.HOME || homedir();
	if (m.skill) await linkSkillHome(dir, m.skill, home, log);
	const env = { ...process.env, HOME: home, VF_THREADS: String(n), VF_BUNDLE: resolve(dir), PYTHONUNBUFFERED: "1",
		VF_CHUNKS: existsSync(shipped) ? resolve(shipped) : CHUNKS_HELPER, VF_CHUNK_DIR: resolve(dir, ".vf-chunk-cache") };
	const disk = await diskCheck(dir, m);
	const limits = `vcpus ${n} (host ${cpus().length}), cpu.max "${readOr("/sys/fs/cgroup/cpu.max")}", memory.max "${readOr("/sys/fs/cgroup/memory.max")}", pids.max "${readOr("/sys/fs/cgroup/pids.max")}"${disk.line ? `, ${disk.line}` : ""}`;
	log(`footage render: ${limits}`);
	// A full disk fails the command late and often hides the cause ("No space left on device" printed as a Buffer byte
	// array, washington-minutes 2026-12-06): stop before it starts, with the cause first.
	if (disk.error) return { code: 1, tail: disk.error, limits, timedOut: false, stalled: false, lastLine: disk.error };
	const pin = n < availableParallelism() && process.platform === "linux" ? ["taskset", "-c", `0-${n - 1}`] : [];
	const argv = [...pin, ...m.cmd];
	let tail = "", errTail = "";
	let timedOut = false;
	let stalled = false;
	let active = Date.now();
	const code = await new Promise<number>((resolve, reject) => {
		// detached: its own process group, so the time limit stops the command and everything it started
		const p = spawn(argv[0], argv.slice(1), { cwd: join(dir, m.cwd), env, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
		const kill = (sig: NodeJS.Signals) => {
			try {
				process.kill(-p.pid!, sig);
			} catch {
				p.kill(sig);
			}
		};
		const limit = limitS > 0 ? setTimeout(() => {
			timedOut = true;
			log(`time limit ${limitS} s reached: stopping the command`);
			kill("SIGTERM");
			setTimeout(() => kill("SIGKILL"), 15_000).unref();
		}, limitS * 1000) : null;
		let cpu = stallS > 0 ? groupCpuS(p.pid!) : null;
		const watch = cpu !== null ? setInterval(() => {
			const now = groupCpuS(p.pid!) ?? 0;
			if (now - cpu! > 0.1) active = Date.now(); // a sleeping poll loop uses ~ms a minute; a hung one nothing
			cpu = now;
			if (Date.now() - active < stallS * 1000) return;
			stalled = true;
			clearInterval(watch!);
			log(`no output and no CPU for ${stallS} s: the command is hung, stopping it`);
			kill("SIGTERM");
			setTimeout(() => kill("SIGKILL"), 15_000).unref();
		}, Math.min(60_000, stallS * 250)) : null;
		p.on("close", () => {
			if (limit) clearTimeout(limit);
			if (watch) clearInterval(watch);
		});
		// VF_PROGRESS <done> <total> lines (progress.ts) feed pct/ETA and stay out of the log (one per chunk adds up)
		const lines = (l: string) => {
			const pr = parseProgress(l);
			if (pr) onProgress?.(pr.done, pr.total);
			else if (l.trim()) log(`[${m.skill}] ${l}`);
		};
		const outL = new LineSplitter(lines), errL = new LineSplitter(lines);
		const on = (split: LineSplitter, err = false) => (d: Buffer) => {
			active = Date.now();
			tail = (tail + d).slice(-8000);
			if (err) errTail = (errTail + d).slice(-8000);
			split.push(d);
		};
		p.stdout.on("data", on(outL));
		p.stderr.on("data", on(errL, true));
		p.on("close", () => (outL.flush(), errL.flush()));
		p.on("error", reject);
		p.on("close", (c) => resolve(c ?? -1));
	});
	const lastLine = lastOutputLine(tail);
	// A failed command: Node Buffer dumps decoded back to text, and its own stderr lines added apart, so the cause is
	// in the tail even when stdout progress pushed it out (8 stage failures had no cause in the log, 2026-12-09)
	if (code !== 0 || timedOut || stalled) tail = failureTail(tail, errTail);
	return { code, tail, limits, timedOut, stalled, lastLine };
}

/** `$HOME/.claude/skills/<skill>` -> `<dir>/skill` (mkdir -p the parent; an existing directory is left alone, a stale
 *  link replaced). Returns true when the link points at this bundle's skill. */
export async function linkSkillHome(dir: string, skill: string, home: string, log = console.log): Promise<boolean> {
	if (!/^[\w.-]+$/.test(skill) || skill.startsWith(".")) return false;
	const target = resolve(dir, "skill");
	if (!existsSync(target)) return false;
	const at = join(home, ".claude", "skills", skill);
	try {
		const st = (() => { try { return lstatSync(at); } catch { return null; } })();
		if (st && !st.isSymbolicLink()) return false; // a real skill folder on this machine (a dev box): keep it
		if (st) await rm(at, { force: true });
		await mkdir(dirname(at), { recursive: true });
		await symlink(target, at, process.platform === "win32" ? "junction" : "dir");
		return true;
	} catch (e) {
		log(`skill link ${at} not made: ${(e as Error).message}`);
		return false;
	}
}

/** Free space where the command runs, checked after the bundle is on disk: an error when less than the bundle's size
 *  is left (so the disk had under 2x the bundle in all; 1 GB floor). Pods have a 30 GB container disk (selector.ts). */
export async function diskCheck(dir: string, m: FootageManifest, free?: number): Promise<{ line: string; error?: string }> {
	let avail = free;
	if (avail === undefined) {
		try {
			const s = await statfs(dir);
			avail = Number(s.bavail) * Number(s.bsize);
		} catch {
			return { line: "" };
		}
	}
	const bundle = Object.values(m.files ?? {}).reduce((a, f) => a + (f?.size ?? 0), 0);
	const need = Math.max(1e9, bundle);
	const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`;
	const line = `disk free ${gb(avail)} (bundle ${gb(bundle)})`;
	return avail < need ? { line, error: `disk full: ${gb(avail)} free on the pod, the command needs at least ${gb(need)} next to the ${gb(bundle)} bundle; rerun on a fresh pod or ship less` } : { line };
}

/** The last non-empty output line that is not a progress line (the TTL message leads with it). */
export function lastOutputLine(tail: string): string {
	const lines = String(tail).split("\n").map((l) => l.trim()).filter((l) => l && !/^VF_PROGRESS\s/.test(l));
	return (lines.at(-1) ?? "").slice(0, 300);
}

/** Node prints a Buffer it was handed as `<Buffer 4e 6f ...>` or `Buffer(12) [Uint8Array] [ 78, 111, ... ]` (a
 *  spawnSync error's stderr): turn each back into its text. Cut-off dumps decode as far as they go. */
export function decodeBufferDumps(text: string): string {
	const txt = (bytes: number[]) => {
		const s = Buffer.from(bytes).toString("utf8");
		return /[\x00-\x08\x0e-\x1f]/.test(s.replace(/\r/g, "")) ? null : s;
	};
	return String(text)
		.replace(/<Buffer((?: [0-9a-f]{2})+)(?: \.\.\. \d+ more bytes)?>/g, (all, hex: string) => txt(hex.trim().split(" ").map((h) => parseInt(h, 16))) ?? all)
		.replace(/Buffer\(\d+\) \[Uint8Array\] \[([\d,\s]+)(?:\.\.\. \d+ more items?)?\s*\]?/g, (all, dec: string) => {
			const bytes = dec.split(/[,\s]+/).filter(Boolean).map(Number);
			const t = bytes.length && bytes.every((b) => b >= 0 && b < 256) ? txt(bytes) : null;
			return t === null ? all : t;
		});
}

/** A failed command's tail: decoded, plus the last 20 stderr lines when they are not already at its end. */
export function failureTail(tail: string, errTail: string): string {
	const t = decodeBufferDumps(tail);
	const err = decodeBufferDumps(errTail).split("\n").map((l) => l.trimEnd()).filter((l) => l.trim()).slice(-20).join("\n");
	if (!err || t.trimEnd().endsWith(err)) return t;
	return `${t.trimEnd()}\n--- last stderr lines ---\n${err}`.slice(-10000);
}

/** Every regular file under the cwd-relative `returns` paths (files or folders; missing ones are skipped), as
 *  cwd-relative path -> sha256/size. Symlinks are followed only when they point at files. */
export async function collectReturns(cwd: string, returns: string[]): Promise<Map<string, { abs: string; sha256: string; size: number }>> {
	const out = new Map<string, { abs: string; sha256: string; size: number }>();
	const add = async (rel: string) => {
		const abs = join(cwd, rel);
		const st = await stat(abs).catch(() => null);
		if (!st) return;
		if (st.isDirectory()) {
			for (const e of await readdir(abs, { withFileTypes: true })) await add(rel === "." ? e.name : `${rel}/${e.name}`);
		} else if (st.isFile() && !rel.endsWith(".part")) {
			const h = createHash("sha256");
			await pipeline(createReadStream(abs), h);
			out.set(rel, { abs, sha256: h.digest("hex"), size: st.size });
		}
	};
	for (const r of returns) await add(r);
	return out;
}

/** Slowest return-upload rate worth waiting for (bytes/s). A fresh pod uploads ~15 MB/s; a bad warm pod ran 0.5-0.85 MB/s
 *  (459 MB took 9-15 min, three tries, then failed, 2026-12-10). Under this the PUT is stopped at once: no more tries on a
 *  pod whose uplink is bad, and the CLI reruns the stage on a fresh pod (SLOW_UPLINK). */
export const MIN_UPLINK_BPS = 5e6;
export const SLOW_UPLINK = "SLOW_UPLINK";
let slowUplink: string | null = null;
/** The SLOW_UPLINK message of the last uploadReturns that gave up on a too-slow link, else null. */
export const slowUplinkNote = () => slowUplink;

/** PUT each distinct file to its signed link (PAR at a time, 3 tries each, a fresh link per retry so a long upload
 *  never meets an expired one). Returns the sha256s that could not be uploaded: the caller reports only the rest. */
/** Upload timeout for one file: stage returns fail fast under MIN_UPLINK_BPS (the CLI reruns on a fresh pod); the
 *  preview (`failFast: false`) has no fresh-pod rerun, so it waits for a slow link down to 0.25 MB/s (10-60 min, one
 *  try; other errors keep 3 tries): a slow pod uploads the preview the QA agents need late instead of dropping it. */
export function uploadTimeoutMs(size: number, failFast = true): number {
	return failFast ? Math.max(60_000, Math.ceil((size / MIN_UPLINK_BPS) * 1000)) : Math.min(60 * 60_000, Math.max(10 * 60_000, Math.ceil((size / 2.5e5) * 1000)));
}

export async function uploadReturns(files: Map<string, { abs: string; sha256: string; size: number }>, links: (shas: string[]) => Promise<Record<string, string>>, log = console.log, opts: { failFast?: boolean } = {}): Promise<Set<string>> {
	const failFast = opts.failFast !== false;
	const bySha = new Map([...files.values()].map((f) => [f.sha256, f]));
	const shas = [...bySha.keys()];
	const signed: Record<string, string> = {};
	for (let i = 0; i < shas.length; i += 500) Object.assign(signed, await links(shas.slice(i, i + 500)));
	const bytes = [...bySha.values()].reduce((a, f) => a + f.size, 0);
	log(`stage: uploading ${files.size} files (${bySha.size} distinct, ${(bytes / 1e6).toFixed(0)} MB)`);
	const failed = new Set<string>();
	if (failFast) slowUplink = null;
	let i = 0;
	await Promise.all(Array.from({ length: Math.min(PAR, shas.length) }, async () => {
		while (i < shas.length) {
			const f = bySha.get(shas[i++])!;
			for (let t = 1; ; t++) {
				try {
					const url = t === 1 ? signed[f.sha256] : (await links([f.sha256]))[f.sha256];
					// A Blob body streams from disk and carries its length (R2 needs Content-Length up front).
					const res = await fetch(url, { method: "PUT", body: await openAsBlob(f.abs), signal: AbortSignal.timeout(uploadTimeoutMs(f.size, failFast)) });
					if (res.status !== 200) throw new Error(`PUT ${f.abs}: ${res.status} ${(await res.text()).slice(0, 200)}`);
					break;
				} catch (e) {
					const timedOut = (e as Error).name === "TimeoutError" || (e as Error).name === "AbortError";
					if (timedOut && !failFast) {
						// one long try already waited at 0.25 MB/s: another try on the same link would only hold the render longer
						log(`stage: gave up on ${f.abs} after ${Math.round(uploadTimeoutMs(f.size, false) / 60_000)} min (uplink under 0.25 MB/s)`);
						failed.add(f.sha256);
						break;
					}
					if (timedOut) {
						slowUplink = `${SLOW_UPLINK}: ${f.abs} (${(f.size / 1e6).toFixed(0)} MB) did not upload at ${(MIN_UPLINK_BPS / 1e6).toFixed(0)} MB/s or better; this pod's uplink is bad`;
						log(`stage: ${slowUplink}`);
						failed.add(f.sha256);
						break;
					}
					if (t >= 3) {
						log(`stage: gave up on ${f.abs}: ${(e as Error).message}`);
						failed.add(f.sha256);
						break;
					}
					log(`stage: upload retry ${t}: ${(e as Error).message}`);
				}
			}
		}
	}));
	return failed;
}

/**
 * A host video's finished style render (`vf footage --host`: the command keeps it at .vf-style-cache/<style_key>.mp4 in
 * the bundle) goes to storage once, so a later bundle that changes only host files ships it instead of rendering the
 * style again (on another pod too). Best effort: a failure is logged, never fails the job. Returns the sha256 stored.
 */
export async function shareStyleRender(dir: string, m: FootageManifest, links: (shas: string[]) => Promise<Record<string, string>>,
	record: (key: string, sha256: string) => Promise<unknown>, done: Set<string>, log = console.log): Promise<string | null> {
	const key = m.style_key;
	if (!key || !SHA.test(key) || done.has(key)) return null;
	const file = join(dir, ".vf-style-cache", `${key}.mp4`);
	const st = await stat(file).catch(() => null);
	if (!st?.size) return null;
	done.add(key);
	try {
		const files = await collectReturns(join(dir, ".vf-style-cache"), [`${key}.mp4`]);
		// fail fast: this store is only a cache for a later host-only fix, and it runs before the preview goes out
		const failed = await uploadReturns(files, links, log);
		const f = [...files.values()][0];
		if (!f || failed.size) throw new Error("upload failed");
		await record(key, f.sha256);
		log(`style render stored for reuse (style key ${key.slice(0, 12)}, ${(f.size / 1e6).toFixed(0)} MB)`);
		return f.sha256;
	} catch (e) {
		log(`style render not stored (a host-only fix renders the style again on another pod): ${(e as Error).message}`);
		return null;
	}
}

/** `n` evenly spaced 1280 px JPEG frames of the finished video, as preview parts "scene-1-<idx>". */
export async function previewFrames(file: string, seconds: number, dir: string, n = 12): Promise<Map<string, Buffer>> {
	await mkdir(dir, { recursive: true });
	const frames = new Map<string, Buffer>();
	for (let i = 0; i < n; i++) {
		const t = ((i + 0.5) / n) * seconds;
		const jpg = join(dir, `f${i}.jpg`);
		await must("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", t.toFixed(3), "-i", file, "-frames:v", "1", "-vf", "scale=1280:-2", "-q:v", "5", "-threads", "1", jpg]); // one thread: on a 192-vCPU host mjpeg's frame threads failed to start (2026-12-08)
		frames.set(`scene-1-${i}`, await readFile(jpg));
	}
	return frames;
}
