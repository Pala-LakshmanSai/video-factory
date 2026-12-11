// Footage-job bundles for style "footage" (docs/KIT_WORKFLOW.md "Footage styles on RunPod"): which local files a skill
// render needs, where they sit in the bundle, and the command the pod runs. Used by `vf footage`; no network here.
//
// Bundle layout: job/ (the job folder's files, same relative paths), skill/ (the skill's scripts and assets),
// ext/<hash>/<name> (anything else the edit points at by absolute path). The pod runs cmd with cwd = bundle root.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const inside = (dir, p) => {
	const r = relative(dir, p);
	return r && !r.startsWith("..") && !isAbsolute(r) ? r.split(sep).join("/") : null;
};
const walk = (dir) => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.isFile() && !e.name.startsWith(".")).map((e) => join(e.parentPath, e.name));
const probeSeconds = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8" }).trim());

/** Collects files as {bundle path -> local abs path}; bundle paths for job/skill/other files. */
class Files {
	constructor(job, skill) {
		this.job = job;
		this.skill = skill;
		this.map = new Map();
	}
	/** Add a local file; returns its bundle path. Missing files are an error (the pod would fail later, after renting). */
	add(abs, required = true, as = null) {
		if (!existsSync(abs) || !statSync(abs).isFile()) {
			if (required) throw new Error(`file the edit needs is missing: ${abs}`);
			return null;
		}
		const j = inside(this.job, abs), k = inside(this.skill, abs);
		const rel = as ?? (j ? `job/${j}` : k ? `skill/${k}` : `ext/${createHash("sha256").update(abs).digest("hex").slice(0, 10)}/${basename(abs)}`);
		this.map.set(rel, abs);
		return rel;
	}
	/** Path written into the job's rewritten edit.json for a bundle path (relative to job/). */
	static fromJob = (rel) => (rel.startsWith("job/") ? rel.slice(4) : `../${rel}`);
}

/**
 * Doomsday: everything render_edit.py reads for this edit (header of that script documents edit.json).
 * Returns { manifest (without file hashes), files: Map(bundle path -> abs), edit (rewritten), seconds }.
 */
export function doomsdayBundle(editPath, skillDir = join(homedir(), ".claude/skills/doomsday")) {
	const ej = resolve(editPath), base = dirname(ej), skill = resolve(skillDir);
	const E = JSON.parse(readFileSync(ej, "utf8"));
	const P = (p) => (isAbsolute(String(p)) ? String(p) : resolve(base, String(p)));
	const f = new Files(base, skill);
	const relOf = (abs) => Files.fromJob(f.add(abs));
	const out = { ...E };
	for (const k of ["voice", "words"]) out[k] = relOf(P(E[k]));
	const srcdir = P(E.srcdir);
	if (!inside(base, srcdir)) throw new Error(`srcdir must be inside the job folder (${base}), got ${srcdir}`);
	out.srcdir = inside(base, srcdir); // absolute paths on this machine mean nothing on the pod
	const outAbs = P(E.out);
	if (!inside(base, outAbs)) throw new Error(`out must be inside the job folder (${base}), got ${outAbs}`);
	out.out = inside(base, outAbs);
	if (E.catalog) {
		if (!inside(base, P(E.catalog))) throw new Error(`catalog must be inside the job folder (${base}), got ${P(E.catalog)}`);
		out.catalog = inside(base, P(E.catalog));
	}
	const srcs = new Set([...(E.shots ?? []).flatMap((s) => [s.src, s.src2]), ...(E.inserts ?? []).map((s) => s.src)].filter(Boolean));
	for (const s of srcs) {
		if (isAbsolute(s)) throw new Error(`shot src must be a name inside srcdir, got ${s}`);
		f.add(join(srcdir, s));
		f.add(join(srcdir, `${s}.crop`), false); // cached letterbox crop: the pod uses the same crop as the local render
		if (E.catalog) f.add(join(P(E.catalog), s.replace(/\.[^.]+$/, ""), "shots.json"), false);
	}
	if (E.music?.file) out.music = { ...E.music, file: relOf(P(E.music.file)) };
	// sfx: a name under the skill's assets/sfx (shipped below), or an absolute path, which joins them there by name
	out.sfx = (E.sfx ?? []).map((e) => {
		if (!isAbsolute(String(e.file))) return e;
		const name = `ext-${createHash("sha256").update(String(e.file)).digest("hex").slice(0, 8)}-${basename(e.file)}`;
		f.add(String(e.file), true, `skill/assets/sfx/${name}`);
		return { ...e, file: name };
	});
	for (const p of [...walk(join(skill, "scripts")), ...walk(join(skill, "assets/overlays")), ...walk(join(skill, "assets/sfx")), ...walk(join(skill, "assets/fonts"))]) f.add(p);
	const seconds = probeSeconds(P(E.voice)) + (E.inserts ?? []).reduce((a, s) => a + Number(s.dur), 0) + 0.6;
	return {
		manifest: { v: 1, skill: "doomsday", cwd: ".", cmd: ["python3", "skill/scripts/render_edit.py", "job/edit.json"], out: `job/${inside(base, outAbs)}` },
		files: f.map, edit: { path: "job/edit.json", json: out }, seconds: Math.round(seconds * 100) / 100,
	};
}

/**
 * Any other skill (gta, aviation, paper-style, or doomsday by hand): ship a whole folder and run a command in it.
 * cmd is an argv array run from the folder (the bundle's job/); out is the mp4 it writes, relative to the folder.
 */
export function folderBundle(dir, { cmd, out, skill, seconds, exclude = ["node_modules", ".git", "__pycache__", ".DS_Store"] }) {
	const base = resolve(dir), f = new Files(base, base);
	for (const p of walk(base)) if (!relative(base, p).split(sep).some((s) => exclude.includes(s))) f.add(p);
	f.map = new Map([...f.map].map(([rel, abs]) => [`job/${inside(base, abs)}`, abs])); // everything under job/
	return { manifest: { v: 1, skill, cwd: "job", cmd, out: `job/${out}` }, files: f.map, edit: null, seconds: Number(seconds) || (existsSync(join(base, out)) ? probeSeconds(join(base, out)) : 0) };
}

/** Style key of a host video's bundle: [bundle path, sha256] of every file except host/* + the style command. A
 *  host-only change keeps it, so the finished style render is reused (vf footage --host). */
export function styleKeyOf(m, files) {
	const f = files.filter(([rel]) => !rel.startsWith("host/")).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
	return createHash("sha256").update(JSON.stringify({ v: 1, skill: m.skill, cwd: m.cwd ?? ".", cmd: m.cmd, out: m.out, files: f })).digest("hex");
}

/**
 * The pod command for `vf footage --host` (bash -c <this> host <style argv...>), run in the manifest's cwd:
 *   1. the style video: host/style.mp4 when the bundle ships a stored render of this style key, else the pod's own copy
 *      ($VF_BUNDLE/.vf-style-cache/<key>.mp4, kept across revisions of the job), else the style command renders it and
 *      it is kept there (the pod agent also stores it for other pods);
 *   2. host.py compose over it, with --fix-flashes (a flash at a host edge moves that edge 1-2 frames and recomposes
 *      only that chunk, instead of failing the job after the full render).
 * Paths are cwd-relative (out: the style mp4, up: the bundle's host/ folder).
 */
export function hostWrapper(out, up, key, noFix = false) {
	const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
	return [
		"set -e",
		`OUT=${q(out)}; H=${q(up)}; K=${q(key)}`,
		'C="${VF_BUNDLE:-$PWD}/.vf-style-cache"; mkdir -p "$C" "$(dirname "$OUT")"',
		'if [ -s "$H/style.mp4" ]; then echo "[host] style render reused from storage ($K)"; rm -f "$OUT"; ln "$H/style.mp4" "$OUT" 2>/dev/null || cp "$H/style.mp4" "$OUT"',
		'elif [ -s "$C/$K.mp4" ]; then echo "[host] style render reused from this pod ($K)"; rm -f "$OUT"; ln "$C/$K.mp4" "$OUT" 2>/dev/null || cp "$C/$K.mp4" "$OUT"',
		'else "$@"; rm -f "$C/$K.mp4"; ln "$OUT" "$C/$K.mp4" 2>/dev/null || cp "$OUT" "$C/$K.mp4"; fi',
		`python3 "$H/host.py" compose "$OUT" "$H/host.mp4" "$H/cuts.json" "$OUT.host.mp4"${noFix ? "" : " --fix-flashes"}`,
		'mv "$OUT.host.mp4" "$OUT"',
	].join("\n");
}

/** The scene_plan submit_job takes for a footage bundle. */
export const footagePlan = (bundleSha, skill, seconds) => ({
	style: "footage", fps: 30, resolution: "1920x1080",
	scenes: [{ n: 1, template: "bundle", props: { bundle: bundleSha, skill }, duration_s: seconds, narration: "", transition: "cut" }],
});

// ---------------------------------------------------------------- pod stages (`vf stage`, style "stage")
const SKIP = ["node_modules", ".git", "__pycache__", ".venv", "venv", ".DS_Store"];
const walkSkip = (base, skip = SKIP) => (statSync(base).isFile() ? [base] : walk(base).filter((p) => !relative(base, p).split(sep).some((s) => skip.includes(s))));

/**
 * A stage bundle: job/ (the job folder, only the --only paths in it, or nothing when only is null), skill/ (the skill folder without node_modules,
 * so kie.mjs finds secrets/kie.key and scripts find ../engine), with/<name> (any other file or folder, e.g. the whisper
 * model or the sound library; the pod's $VF_BUNDLE points at the bundle root). The command runs in job/ and
 * `returns` (job-relative files or folders) come back into the job folder. `npm`: install skill/engine's packages
 * first (@napi-rs/canvas for key.mjs, sound.js, render.js) and link skill/scripts/node_modules to them.
 */
export function stageBundle({ job, only = [], exclude = [], skillDir = null, withs = [], cmd, returns, npm = false, skill }) {
	const base = resolve(job), files = new Map();
	if (!Array.isArray(cmd) || !cmd.length || !cmd.every((a) => typeof a === "string")) throw new Error("--cmd must be a JSON argv array, e.g. '[\"node\",\"../skill/scripts/kie.mjs\",\"batch\",\"img.json\"]'");
	if (!returns?.length) throw new Error("--get: the job-relative files or folders to bring back (comma separated)");
	for (const r of returns) if (isAbsolute(r) || r.split(/[\\/]/).includes("..")) throw new Error(`--get paths are relative to the job folder: ${r}`);
	for (const p of only === null ? [] : only.length ? only.map((o) => resolve(base, o)) : [base]) { // null: no job files
		if (!inside(base, p) && p !== base) throw new Error(`--only paths must be inside the job folder: ${p}`);
		if (!existsSync(p)) {
			console.warn(`--only: ${p} does not exist yet, skipped`); // e.g. audio/music before the first Suno run
			continue;
		}
		for (const f of walkSkip(p, [...SKIP, ...exclude])) files.set(`job/${inside(base, f)}`, f); // --exclude: names skipped at any depth
	}
	if (skillDir) for (const f of walkSkip(resolve(skillDir))) files.set(`skill/${inside(resolve(skillDir), f)}`, f);
	for (const w of withs) {
		const [src, name = basename(w.split("=")[0])] = w.split("=");
		const abs = resolve(src.replace(/^~(?=$|\/)/, homedir()));
		if (!existsSync(abs)) throw new Error(`--with path missing: ${abs}`);
		if (name.split("/").includes("..") || isAbsolute(name)) throw new Error(`--with name must be relative: ${name}`);
		for (const f of walkSkip(abs)) files.set(statSync(abs).isFile() ? `with/${name}` : `with/${name}/${relative(abs, f).split(sep).join("/")}`, f);
	}
	const setup = 'set -e; if [ -f ../skill/engine/package.json ]; then (cd ../skill/engine && npm install --no-audit --no-fund --loglevel=error); ' +
		'[ -d ../skill/scripts ] && [ ! -e ../skill/scripts/node_modules ] && ln -s ../engine/node_modules ../skill/scripts/node_modules; fi; exec "$@"';
	return { manifest: { v: 1, skill, cwd: "job", cmd: npm ? ["bash", "-c", setup, "stage", ...cmd] : cmd, out: "", returns }, files };
}

const WHISPER = () => process.env.WHISPER_MODEL || join(homedir(), ".whisper-models", "ggml-large-v3-turbo.bin");

/**
 * `vf stage voice <audio> --job <dir> --skill <id> [-- script args]`: the skill's own prepare_voice on a pod.
 * Canvas skills (scripts/prepare_voice.mjs: fathom, atrium, ...) -> voice.wav, words.json, ... in the job folder;
 * gta/aviation/paper-style (scripts/prepare_voice.py, whisper DTW) -> voiceover.wav, analysis/, parts/, parts.json;
 * doomsday uses gta's. Local files named in the script args (--script x.txt) are shipped and their paths rewritten.
 */
export function voiceStage({ audio, job, skill, skillsRoot = join(homedir(), ".claude/skills"), args = [] }) {
	const sk = skill === "doomsday" ? "gta" : skill;
	const skillDir = join(skillsRoot, sk);
	const mjs = existsSync(join(skillDir, "scripts/prepare_voice.mjs"));
	if (!mjs && !existsSync(join(skillDir, "scripts/prepare_voice.py"))) throw new Error(`${skillDir}/scripts has no prepare_voice.mjs or .py`);
	const model = WHISPER();
	const withs = [`${resolve(audio)}=in/${basename(audio)}`];
	if (existsSync(model)) withs.push(`${model}=models/${basename(model)}`);
	const extra = args.map((a) => {
		if (!a.startsWith("-") && existsSync(resolve(a)) && statSync(resolve(a)).isFile()) {
			withs.push(`${resolve(a)}=in/${basename(a)}`);
			return `$VF_BUNDLE/with/in/${basename(a)}`;
		}
		return a;
	});
	const q = (s) => (s.startsWith("$VF_BUNDLE/") ? `"${s}"` : `'${s.replace(/'/g, "'\\''")}'`);
	const run = mjs
		? `node ../skill/scripts/prepare_voice.mjs ${q(`$VF_BUNDLE/with/in/${basename(audio)}`)} . ${extra.map(q).join(" ")}`
		: `python3 ../skill/scripts/prepare_voice.py ${q(`$VF_BUNDLE/with/in/${basename(audio)}`)} --job . ${extra.map(q).join(" ")}`;
	const returns = mjs
		? ["voice.wav", "v16.wav", "w.json", "words.json", "lines.txt", "pauses.txt", "mixed.wav", "sep"]
		: ["voiceover.wav", "analysis", "parts", "parts.json"];
	const b = stageBundle({
		job, only: null, skillDir, withs, skill, returns,
		cmd: ["bash", "-c", `set -e; export WHISPER_MODEL="$VF_BUNDLE/with/models/${basename(model)}"; ${run}`],
	});
	// No local model (a fresh machine needs none): the factory's stored copy, by its published sha256.
	if (!existsSync(model)) b.files.set(`with/models/${basename(model)}`, TURBO);
	return b;
}
/** Raw talking-head take -> clean host.mp4 (pauses to the pacing, retakes cut; repo scripts/host.py plan + cut). */
// Two steps, so the 1440p video is cut once (wv-skincare was cut 5 times as retakes kept turning up after the cut):
//   --plan-only: pauses + retakes on the audio only -> edl.json (retakes log + every chunk's text and word times).
//     Read its retakes and chunk texts, fix `keep` for any reworded retry the scan missed.
//   --edl <edl.json>: cut host.mp4 (+ voice timing) with exactly that list, no re-plan. Shipped under its content
//     hash, so a reused pod can never run an older list.
// With neither, plan and cut run in one job (as before).
export function cleanStage({ video, job, pacing = "medium", repo, voiceSkill = null, planOnly = false, edl = null, stored = null, skillsRoot = join(homedir(), ".claude/skills") }) {
	if (!["tight", "medium", "loose"].includes(pacing)) throw new Error(`pacing must be tight, medium or loose (got "${pacing}")`);
	const model = WHISPER();
	// A local take is uploaded once as resumable 512 MiB parts (stored by content, so every later stage of the video
	// reuses it). A Drive link / URL is fetched once by a pod straight into storage (vf ingest): `stored` is that copy,
	// {rel: {sha256, size}} with rel "take" or "take.vfpartNNN", shipped as with/in/take.mp4 with no Mac transfer.
	if (/^https?:\/\//.test(video) && !stored) throw new Error("a link take needs vf ingest first (vf stage clean does it by itself)");
	const withs = [...(stored ? [] : [`${resolve(video)}=in/${basename(video)}`]), `${join(repo, "scripts", "host.py")}=host.py`];
	if (existsSync(model)) withs.push(`${model}=models/${basename(model)}`);
	const prev = join(resolve(job), "edl.json"); // a re-clean of the same take reuses its chunk transcripts
	if (edl && !existsSync(resolve(edl)) && existsSync(resolve(job, edl))) edl = resolve(job, edl); // a path relative to the job folder
	const edlName = edl ? `edl/${createHash("sha256").update(readFileSync(resolve(edl))).digest("hex").slice(0, 16)}.json` : null;
	if (edl) withs.push(`${resolve(edl)}=${edlName}`);
	else if (existsSync(prev)) withs.push(`${prev}=prev/edl.json`);
	// an audio-only voiceover (mp3/wav/m4a...) is cleaned the same way: the pod wraps it over a small black picture first;
	// a plan needs no picture (vf plans a local take from its audio track alone while the video uploads)
	const audio = !stored && /\.(mp3|wav|m4a|aac|flac|ogg|opus|mka)$/i.test(video);
	const blackWrap = (src) => `ffmpeg -v error -y -f lavfi -i color=black:s=320x180:r=30 -i ${src} -map 0:v -map 1:a -shortest -c:v libx264 -preset ultrafast -c:a aac -b:a 256k raw.mp4; `;
	// a stored take (Drive link) always ships as take.mp4, audio-only or not: the pod checks for a picture itself
	const raw = stored ? (planOnly ? `"$VF_BUNDLE/with/in/take.mp4"` : `"$RAW"`) : audio && !planOnly ? "raw.mp4" : `"$VF_BUNDLE/with/in/${basename(video)}"`;
	const wrap = stored && !planOnly
		? `T="$VF_BUNDLE/with/in/take.mp4"; RAW="$T"; if [ -z "$(ffprobe -v error -select_streams v -show_entries stream=index -of csv=p=0 "$T")" ]; then ${blackWrap(`"$T"`)}RAW=raw.mp4; fi; `
		: audio && !planOnly ? blackWrap(`"$VF_BUNDLE/with/in/${basename(video)}"`) : "";
	// --voice <skill>: the skill's voice timing runs in the same pod job on the fresh host.mp4 (one pod round trip and one
	// 3 GB host download fewer); its files land in <job>/voice/ (voice.wav, words.json, lines.txt, ... or, for a skill
	// with prepare_voice.py such as gta/doomsday: voiceover.wav, analysis/words.json, parts/).
	const vdir = voiceSkill ? join(skillsRoot, voiceSkill === "doomsday" ? "gta" : voiceSkill) : null;
	const vmjs = vdir && existsSync(join(vdir, "scripts/prepare_voice.mjs"));
	if (vdir && !vmjs && !existsSync(join(vdir, "scripts/prepare_voice.py"))) throw new Error(`--voice: ${vdir}/scripts has no prepare_voice.mjs or .py`);
	const voice = !vdir ? "" : vmjs ? `; mkdir -p voice; node ../skill/scripts/prepare_voice.mjs host.mp4 voice` : `; mkdir -p voice; python3 ../skill/scripts/prepare_voice.py host.mp4 --job voice`;
	const planCmd = edl ? `cp ../with/${edlName} edl.json; ` : `if [ -f ../with/prev/edl.json ]; then cp ../with/prev/edl.json edl.json; fi; python3 ../with/host.py plan ${raw} edl.json --pacing ${pacing}; `;
	const cutCmd = planOnly ? "" : `python3 ../with/host.py cut ${raw} edl.json host.mp4${voice}`;
	const env = ["HOST_ENC", "HOST_CQ", "HOST_NVENC_JOBS"].filter((k) => process.env[k]).map((k) => ` ${k}=${JSON.stringify(process.env[k])}`).join("");
	const b = stageBundle({
		job, only: null, skillDir: planOnly ? null : vdir, withs, skill: vdir ? voiceSkill : "host",
		returns: planOnly ? ["edl.json", "review.md"] : ["host.mp4", "edl.json", "review.md", ...(vdir ? ["voice"] : [])],
		// HOST_HEIGHT 1440: a 4K 30-min take cut at CRF 18 stays well under the storage's single-file limit
		cmd: ["bash", "-c", `set -e; export HOST_HEIGHT="\${HOST_HEIGHT:-1440}" WHISPER_MODEL="$VF_BUNDLE/with/models/${basename(model)}"${env}; ${wrap}${planCmd}${cutCmd}`],
	});
	for (const [rel, f] of Object.entries(stored ?? {})) b.files.set(`with/in/take.mp4${rel.slice("take".length)}`, f);
	if (!existsSync(model)) b.files.set(`with/models/${basename(model)}`, TURBO);
	return b;
}
/** ggml-large-v3-turbo.bin (huggingface ggerganov/whisper.cpp), stored in R2 footage/ by the first voice stage. */
const TURBO = { sha256: "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69", size: 1624555275 };

/**
 * `vf stage sound --job <dir> --skill <id>`: the skill's engine/sound.js over <job>/cues.js and voice.wav on a pod ->
 * <job>/audio (bed.wav, mix.wav; no credits.txt, pref #203). The shared sound library (~/AviationSoundLibrary or $SOUND_LIB) and
 * paper-style's sfx ship as with/home/..., and HOME points there, so cues.js paths built from $HOME / homedir() work
 * unchanged (stored once in R2, content-addressed). Extra env for sound.js: --env K=V (e.g. TG_BED_SHAPE=...).
 */
export function soundStage({ job, skill, skillsRoot = join(homedir(), ".claude/skills"), env = [] }) {
	const base = resolve(job);
	// the clean cut with --voice writes voice.wav to <job>/voice/: either place works
	const voiceRoot = existsSync(join(base, "voice.wav")), voiceSub = join(base, "voice", "voice.wav");
	if (!existsSync(join(base, "cues.js"))) throw new Error(`${join(base, "cues.js")} missing (sound needs cues.js and voice.wav in the job)`);
	if (!voiceRoot && !existsSync(voiceSub)) throw new Error(`${join(base, "voice.wav")} missing (also looked in ${voiceSub}; sound needs cues.js and voice.wav in the job)`);
	const lib = process.env.SOUND_LIB || join(homedir(), "AviationSoundLibrary");
	const sfx = join(skillsRoot, "paper-style/audio/sfx");
	const withs = [...(voiceRoot ? [] : [`${voiceSub}=voice.wav`]), `${lib}=home/AviationSoundLibrary`, ...(existsSync(sfx) ? [`${sfx}=home/.claude/skills/paper-style/audio/sfx`] : [])];
	for (const e of env) if (!/^[A-Z_][A-Z0-9_]*=/.test(e)) throw new Error(`--env needs NAME=value, got ${e}`);
	const q = (s) => `'${s.replace(/'/g, "'\\''")}'`;
	return stageBundle({
		job, skill, skillDir: join(skillsRoot, skill), withs, npm: true, returns: ["audio"],
		only: ["cues.js", ...(voiceRoot ? ["voice.wav"] : []), ...["audio", "edit.js"].filter((f) => existsSync(join(base, f)))], // cues often read the cut marks from edit.js
		cmd: ["bash", "-c", `set -e; export HOME="$VF_BUNDLE/with/home" SOUND_LIB="$VF_BUNDLE/with/home/AviationSoundLibrary" ${env.map(q).join(" ")}; node ../skill/engine/sound.js cues.js ${voiceRoot ? "voice.wav" : "../with/voice.wav"} audio`],
	});
}
