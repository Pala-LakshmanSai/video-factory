#!/usr/bin/env node
// vf: Video Factory cross-account sync (docs/SYNC.md).
//
// What syncs where:
//   git (this repo)         code, registry styles, docs, CLAUDE.md, prompts            -> git pull (fast-forward only)
//   Worker /sync/* + D1     live index of synced files, owner preferences, live docs   -> this tool
//   GitHub release assets   file bytes of skills + style kits (content-addressed)      -> this tool
// One credential everywhere: your GitHub login (gh auth login). No other secrets.
//
// Commands: setup [--no-models] [--no-sync] | deliver <final.mp4> "<title>" [--copy] [--to <dir>] | assets get|publish <name> | footage <edit.json> | footage --dir <d> --cmd '<argv json>' --out <mp4> --skill <id> [--host <dir with host.mp4 + cuts.json>]
//   [--no-preflight] [--no-host] [--no-host-scan] [--rerender-style] [--no-fix-flashes] |
//   stage --job <d> --skill <id> --cmd '<argv json>' --get a,b | stage voice <audio> --job <d> --skill <id> | stage --resume <job_id> --job <d> | pull | push | status | access add|list|remove | migrate-storage | track | untrack | resolve | repack | gc | prefs [<style>] | pref add|retire | docs publish | hook session-start|stop
import { execFileSync, execSync, spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
	chmodSync, closeSync, copyFileSync, createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, openAsBlob, openSync,
	linkSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from "node:fs";
import { open as fsOpen } from "node:fs/promises";
import { homedir, hostname, userInfo } from "node:os";
import path, { basename, dirname, join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { prefsSessionText, prefsText as formatPrefs } from "./prefs-text.mjs";
import { preflight } from "./preflight.mjs";
import { stylesPage } from "./styles-page.mjs";
import { cleanStage, doomsdayBundle, folderBundle, footagePlan, hostWrapper, soundStage, stageBundle, styleKeyOf, voiceStage } from "./footage-bundle.mjs";

const WIN = process.platform === "win32";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CFG = JSON.parse(readFileSync(join(REPO, ".vf/config.json"), "utf8")); // { api, repo }
// Git worktrees (parallel Claude sessions) share the main checkout's synced folders, state and lock.
const MAIN = (() => {
	try {
		// git prints C:/x/.git on Windows: resolve() makes it native; drive letter case can differ from REPO's
		const common = resolve(execFileSync("git", ["-C", REPO, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true }).trim());
		const main = basename(common) === ".git" ? dirname(common) : REPO;
		return (WIN ? main.toLowerCase() === REPO.toLowerCase() : main === REPO) ? REPO : main;
	} catch {
		return REPO;
	}
})();
const LOCAL = join(MAIN, ".vf/local"); // gitignored: state, hash cache, lock, logs
mkdirSync(LOCAL, { recursive: true });
// The checkout can sit on an external drive that moves between machines, but ~/.claude/skills is per machine: what one
// machine's state says about its skills folders is false on another (and pushing from it would overwrite newer files
// with stale ones). So state is kept per machine, keyed by an id made once in the home folder.
const MACHINE = (() => {
	const f = join(homedir(), ".video-factory", "machine-id");
	try {
		const id = readFileSync(f, "utf8").trim();
		if (/^[0-9a-f]{16}$/.test(id)) return id;
	} catch {}
	mkdirSync(dirname(f), { recursive: true });
	const id = randomBytes(8).toString("hex");
	writeFileSync(f, id);
	return id;
})();
const STATE_F = join(LOCAL, `state-${MACHINE}.json`);
try {
	if (!existsSync(STATE_F)) renameSync(join(LOCAL, "state.json"), STATE_F); // pre-machine-id state: the first machine to run this adopts it
} catch {}
const CACHE_F = join(LOCAL, "hash-cache.json");
const LOCK_F = join(LOCAL, "lock");
const LAST_F = join(LOCAL, "last.json");
const LOG_F = join(LOCAL, "sync.log");
const QUEUE_F = join(LOCAL, "queued-push"); // pid of the Stop-hook push waiting for the lock
const CLIENT = `${hostname()}/${userInfo().username}`;
const DEFAULT_EXCLUDE = [".git", "node_modules", ".venv", "venv", "__pycache__", "*.pyc", ".DS_Store", "._*", ".vf-tmp-*", "Thumbs.db", "desktop.ini"];
const MAX_FILE = 1_900_000_000; // GitHub release asset limit is 2 GiB
const PAR = 8; // parallel transfers
const CHUNK = 100; // changes per commit (each is one row write on the server)

// ---------------------------------------------------------------- footage jobs (style "footage", docs/KIT_WORKFLOW.md)
// Uploads every file a skill render needs to footage/<sha256> (already-stored files are skipped, so re-running after a
// dropped connection resumes where it stopped), then the manifest, and writes the scene_plan for submit_job.
// A file part ({ file, start, end }, see splitBig) is read from the original file: nothing is copied on the Mac.
const bodyOf = async (abs) => (typeof abs === "string" ? openAsBlob(abs) : (await openAsBlob(abs.file)).slice(abs.start, abs.end));
async function uploadFootage(abs, sha) {
	return retry(async () => {
		const r = await api("POST", `/sync/footage/${sha}/upload?checksum=1`);
		if (r.status !== 200) throw new Error(`upload link for ${sha}: ${r.status} ${r.json.error ?? ""}`);
		if (r.json.exists) return false;
		const headers = r.json.checksum ? { "x-amz-checksum-sha256": Buffer.from(sha, "hex").toString("base64") } : {};
		const put = await fetch(r.json.url, { method: "PUT", headers, body: await bodyOf(abs), signal: AbortSignal.timeout(30 * 60_000) });
		if (put.status !== 200) throw new Error(`upload ${abs.file ?? abs}: ${put.status} ${(await put.text()).slice(0, 200)}`);
		return true;
	}, "upload");
}
async function footageCmd() {
	const b = opt("--dir")
		? folderBundle(opt("--dir"), { cmd: JSON.parse(opt("--cmd", "null")), out: opt("--out"), skill: opt("--skill"), seconds: opt("--seconds") })
		: doomsdayBundle(argv[1]?.startsWith("--") ? "" : (argv[1] ?? ""), opt("--skill-dir"));
	if (!Array.isArray(b.manifest.cmd) || !b.manifest.out || !b.manifest.skill) throw new Error(`usage: vf footage <edit.json> | vf footage --dir <folder> --cmd '["node","render.js"]' --out out.mp4 --skill gta [--seconds N]`);
	if (!(b.seconds > 0)) throw new Error("video length unknown: pass --seconds");
	const work = join(LOCAL, "footage");
	mkdirSync(work, { recursive: true });
	const entries = [...b.files].map(([rel, abs]) => [rel, realpathSync(abs)]); // job clips are often links to another job's footage
	if (opt("--host")) { // talking-head host over the style video (docs/host/README.md): composited on the pod after the style's render
		const hd = resolve(opt("--host"));
		for (const f of ["host.mp4", "cuts.json"]) if (!existsSync(join(hd, f))) throw new Error(`--host folder needs ${f}: ${hd}`);
		// host.mp4, cuts.json and any overlay pictures cuts.json names (paths relative to it)
		const ovs = (JSON.parse(readFileSync(join(hd, "cuts.json"), "utf8")).overlays ?? []).map((o) => o.png);
		for (const f of ovs) if (!existsSync(join(hd, f))) throw new Error(`overlay ${f} named in cuts.json is missing in ${hd}`);
		entries.push(["host/host.mp4", realpathSync(join(hd, "host.mp4"))], ["host/cuts.json", join(hd, "cuts.json")], ["host/host.py", join(REPO, "scripts", "host.py")],
			...ovs.map((f) => [`host/${f}`, realpathSync(join(hd, f))]));
		// the clean stage's edl.json: host.py compose reads the jump cuts from it when host.mp4 carries no tag (a host
		// cut by any tool other than host.py cut; gs4 failed on the pod without it)
		const edl = join(dirname(realpathSync(join(hd, "host.mp4"))), "edl.json");
		if (existsSync(edl)) entries.push(["host/edl.json", edl]);
	}
	entries.push(...chunkHelper());
	if (b.edit) {
		const f = join(work, `edit-${process.pid}.json`);
		writeFileSync(f, JSON.stringify(b.edit.json, null, 1));
		entries.push([b.edit.path, f]);
	}
	// Preflight (before anything uploads or a pod is rented): what failed 7 of 11 cloud jobs near the end of full renders
	if (!flag("--no-preflight"))
		await preflightOrExit({
			kind: "footage", entries, manifest: b.manifest, seconds: b.seconds, hostDir: opt("--host") ? resolve(opt("--host")) : null, noHost: flag("--no-host"), noHostScan: flag("--no-host-scan"),
			dir: resolve(opt("--dir") ?? dirname(resolve(argv[1] ?? "."))), skillDir: opt("--skill-dir") ?? join(homedir(), ".claude/skills", b.manifest.skill),
		});
	if (opt("--host")) {
		// Host compose is its own retryable step (owner 2026-12-07): the style render is keyed by everything except the
		// host files (style key), kept on the pod and stored by the pod agent, so a host-only fix (cuts.json, host.mp4,
		// overlays) reuses the finished style video instead of rendering 28 minutes again; compose fixes a flash at a host
		// edge by itself (--fix-flashes) instead of failing the job.
		const key = await styleKey(b.manifest, entries.filter(([rel]) => !rel.startsWith("host/")));
		b.manifest.style_key = key;
		const hit = flag("--rerender-style") ? null : await api("GET", `/sync/style-cache/${key}`).then((r) => (r.status === 200 && /^[0-9a-f]{64}$/.test(r.json.sha256) ? r.json : null)).catch(() => null);
		if (hit) {
			entries.push(["host/style.mp4", { sha256: hit.sha256, size: hit.size }]);
			say(`style render reused from storage (style key ${key.slice(0, 12)}, ${fmtB(hit.size)}): only the host is composed`);
		}
		const out = path.posix.relative(b.manifest.cwd ?? ".", b.manifest.out), up = path.posix.relative(b.manifest.cwd ?? ".", "host");
		b.manifest.cmd = ["bash", "-c", hostWrapper(out, up, key, flag("--no-fix-flashes")), "host", ...b.manifest.cmd];
	}
	b.manifest.project = resolve(opt("--dir") ?? dirname(resolve(argv[1] ?? "."))); // the job folder: links the render to its costs
	const { msha, manifest } = await uploadBundle(entries, b.manifest);
	const plan = footagePlan(msha, manifest.skill, b.seconds);
	const planFile = opt("--plan-out", join(LOCAL, "footage", `scene_plan-${msha.slice(0, 12)}.json`));
	mkdirSync(dirname(resolve(planFile)), { recursive: true });
	writeJson(planFile, plan);
	console.log(`bundle ${msha} (${b.seconds.toFixed(2)} s video)\nscene_plan: ${planFile}\n` +
		`Next (MCP): acquire_gpu {style:"footage", title, brief, project:"${resolve(opt("--dir") ?? dirname(resolve(argv[1] ?? ".")))}", voiceover:{none:true}, chat_key, compute?:"gpu" when the bundle renders Blender shots} -> submit_job {job_id, scene_plan: <that file>}` +
		` -> wait_job until preview -> approve -> wait_job until done.`);
}

/** The style render's identity: every bundle file except the host ones (hashed, cached) + the style command. */
async function styleKey(m, entries) {
	const files = [];
	for (const [rel, abs] of entries) files.push([rel, typeof abs === "object" ? abs.sha256 : await shaOf(abs)]);
	writeJson(CACHE_F, CACHE);
	return styleKeyOf(m, files);
}

/** Run the preflight checks; print one line per problem and stop before any upload when one is an error. */
async function preflightOrExit(o) {
	const t0 = Date.now();
	const r = await preflight({ ...o, python: python(), repo: REPO, log: say });
	for (const w of r.warnings) warn(`preflight warning: ${w}`);
	for (const n of r.notes) say(`preflight note: ${n}`);
	if (r.errors.length) {
		for (const e of r.errors) console.error(`preflight ERROR: ${e}`);
		console.error(`preflight: ${r.errors.length} problem(s) found in ${((Date.now() - t0) / 1000).toFixed(1)} s; nothing was uploaded and no pod was rented. Fix them (or pass --no-preflight to skip the checks).`);
		process.exit(1);
	}
	say(`preflight OK (${r.checks.join(", ")}; ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

/** Hash every [bundle path, local file], upload what storage lacks, then the manifest; returns its sha. */
// Files over 1 GiB (a raw 4.8 GB talking-head take, a 3 GB host.mp4) go up as 512 MiB parts "<rel>.vfpart000"...:
// one multi-GB PUT died with ECONNRESET 4 times (wv-skincare, 2026-12-08); a part that fails is retried on its own,
// parts already stored are skipped (a rerun resumes), and the pod agent joins them before the command runs.
const PART_OVER = 1 << 30, PART_B = 512 << 20;
function splitBig(entries) {
	return entries.flatMap(([rel, abs]) => {
		if (typeof abs !== "string") return [[rel, abs]];
		const size = statSync(abs).size;
		if (size <= PART_OVER) return [[rel, abs]];
		const n = Math.ceil(size / PART_B);
		return Array.from({ length: n }, (_, i) => [`${rel}.vfpart${String(i).padStart(3, "0")}`, { file: abs, start: i * PART_B, end: Math.min(size, (i + 1) * PART_B) }]);
	});
}
async function partSha(p) {
	const st = statSync(p.file), k = `${p.file}#${p.start}-${p.end}`, c = CACHE[k];
	if (c && c.size === st.size && c.mtime === st.mtimeMs) return c.sha;
	const sha = await hashFile(p.file, p);
	CACHE[k] = { size: st.size, mtime: st.mtimeMs, sha };
	return sha;
}
/** A file over 1 GiB that storage already holds whole (host.mp4 a clean stage returned: the pod stored it under its
 *  sha) ships as that stored file, not as fresh parts: the 2.45 GB host.mp4 went back up as 5 new parts every time
 *  (03-render-delivery fix 16). One storage check for all of them; files seen stored in the last 20 h need none. */
async function wholeIfStored(entries, seen) {
	const big = [];
	// only files whose whole sha is already known (a stage's returned file, recorded when it was downloaded): a take the
	// owner uploads is never hashed twice here, its parts are hashed (and skipped when stored) as before
	for (const [i, [rel, abs]] of entries.entries()) {
		if (typeof abs !== "string") continue;
		const st = statSync(abs), c = CACHE[abs];
		if (st.size > PART_OVER && c && c.size === st.size && c.mtime === st.mtimeMs) big.push([i, rel, abs, c.sha, st.size]);
	}
	if (!big.length) return entries;
	const ask = big.filter(([, , , sha]) => sha && !seen[sha]).map(([, , , sha]) => sha);
	const stored = new Set(big.filter(([, , , sha]) => sha && seen[sha]).map(([, , , sha]) => sha));
	if (ask.length) {
		const r = await api("POST", "/sync/footage-batch", { shas: ask }).catch(() => null);
		for (const sha of ask) if (r?.status === 200 && r.json.results?.[sha]?.exists) stored.add(sha);
	}
	const out = [...entries];
	for (const [i, rel, , sha, size] of big) if (stored.has(sha)) (out[i] = [rel, { sha256: sha, size }]), say(`  ${rel}: already in factory storage (${fmtB(size)}), not uploaded again`);
	return out;
}

async function uploadBundle(entries, base) {
	const work = join(LOCAL, "footage");
	mkdirSync(work, { recursive: true });
	{
		const seen0 = readJson(join(work, "seen.json"), {});
		entries = await wholeIfStored(entries, Object.fromEntries(Object.entries(seen0).filter(([, t]) => Date.now() - t < 20 * 3600_000)));
	}
	entries = splitBig(entries);
	const files = {};
	let total = 0, sent = 0, sentB = 0, done = 0;
	for (const [rel, abs] of entries) {
		if (typeof abs === "object" && abs.file) { // a part of a big file
			files[rel] = { sha256: await partSha(abs), size: abs.end - abs.start };
			total += files[rel].size;
			continue;
		}
		if (typeof abs === "object") { // already in storage, no local copy (e.g. the whisper model on a fresh machine)
			files[rel] = abs;
			total += abs.size;
			continue;
		}
		const size = statSync(abs).size;
		const sha256 = await shaOf(abs);
		if (!sha256) throw new Error(`cannot read ${abs} (changed or removed while packing?); run the command again`);
		files[rel] = { sha256, size };
		total += size;
	}
	writeJson(CACHE_F, CACHE);
	say(`footage bundle: ${entries.length} files, ${fmtB(total)}; uploading what the factory does not have yet`);
	const bySha = new Map(entries.map(([rel, abs]) => [files[rel].sha256, [abs, files[rel].size]]));
	// Request budget (the Worker's free plan allows 100k requests a day; one check per file used it up on 2026-12-04):
	// files confirmed stored in the last 20 h are skipped (storage keeps footage 3 days after its last use), the rest
	// are checked 20 per request.
	const seenF = join(work, "seen.json"), seen = readJson(seenF, {}), now = Date.now();
	for (const [k, t] of Object.entries(seen)) if (now - t > 20 * 3600_000) delete seen[k];
	const todo = [...bySha].filter(([sha]) => !seen[sha]);
	done = bySha.size - todo.length;
	const batches = [];
	for (let i = 0; i < todo.length; i += 20) batches.push(todo.slice(i, i + 20));
	const errs = await pool(batches, 4, async (batch) => {
		const r = await retry(async () => {
			const x = await api("POST", "/sync/footage-batch", { shas: batch.map(([sha]) => sha), checksum: true });
			if (x.status !== 200 && x.status !== 404) throw new Error(`upload check: ${x.status} ${x.json.error ?? ""}`);
			return x;
		}, "upload check");
		for (const [sha, [abs, size]] of batch) {
			const res = r.status === 404 ? null : r.json.results?.[sha]; // 404: an older server without the batch route
			if (typeof abs === "object" && !abs.file) {
				if (!(res ?? (await api("POST", `/sync/footage/${sha}/upload`)).json)?.exists) throw new Error(`stored file ${sha} is missing from the factory: run \`vf setup\` on a machine that has it`);
			} else if (!res || res.error) {
				if (await uploadFootage(abs, sha)) (sent++, (sentB += size));
			} else if (!res.exists) {
				await retry(async () => {
					const headers = res.checksum ? { "x-amz-checksum-sha256": Buffer.from(sha, "hex").toString("base64") } : {};
					const put = await fetch(res.url, { method: "PUT", headers, body: await bodyOf(abs), signal: AbortSignal.timeout(30 * 60_000) });
					if (put.status !== 200) throw new Error(`upload ${abs.file ?? abs}: ${put.status} ${(await put.text()).slice(0, 200)}`);
				}, "upload");
				(sent++, (sentB += size));
			}
			seen[sha] = now;
		}
		done += batch.length;
		say(`  ${done}/${bySha.size} checked, ${sent} uploaded (${fmtB(sentB)})`);
	});
	writeJson(seenF, seen);
	if (errs.length) throw new Error(`${errs.length} uploads failed (run the same command again to resume): ${errs[0][1].message}${errs[0][1].cause ? ` (${errs[0][1].cause.code ?? ""} ${errs[0][1].cause.message ?? errs[0][1].cause})` : ""}`);
	const manifest = { ...base, files };
	const mf = join(work, `manifest-${process.pid}.json`);
	writeFileSync(mf, JSON.stringify(manifest));
	const msha = await hashFile(mf);
	await uploadFootage(mf, msha);
	return { msha, manifest };
}

// ---------------------------------------------------------------- pod stages (style "stage", docs/KIT_WORKFLOW.md "Pod stages")
// vf stage --job <dir> --skill <id> --cmd '<argv json>' --get a,b [--only a,b] [--exclude name,name] [--with path[=name]]... [--npm]
//          [--compute gpu] [--minutes 30] [--title t] [--no-wait] [--cold]
//   Warm workbench (default): the pod stays ~10 min after the stage for the next `vf stage` of the same --job folder
//   (stills, sound, audit, qa run at once instead of renting and booting another pod). --cold: a pod of its own that
//   ends with the stage (as before). The final video is never a stage: one GPU job per video (pref #3).
// vf stage voice <audio> --job <dir> --skill <id> [-- <prepare_voice args>]
// vf stage sound --job <dir> --skill <id> [--env NAME=value]...
// vf stage clean <raw talking-head video> --job <dir> [--pacing tight|medium|loose] [--voice <skill>]   pauses + retakes -> host.mp4 (+ voice/ timing)
//   [--plan-only]   audio only: edl.json with the retakes and every chunk's text, to review before the one video cut
//   [--edl <file>]  cut with exactly that edl.json (no re-plan): the reviewed list, cut once
//   <raw take> may be a Drive link / URL: a pod fetches it once into factory storage (vf ingest), no Mac download.
//   A local take with --plan-only plans from its audio track (stream copy, seconds) while the video uploads in the
//   background; the later --edl cut waits for that upload and finds the video stored.
// vf ingest <drive link|url> --job <dir>   just the fetch: <dir>/ingest.json records the stored copy per link
// vf stage check                      a ~1 cent pod round trip: upload, pod tools, files back
// vf stage --resume <job_id> --job <dir>
// One pod runs the command over the uploaded bundle; the files it lists in --get come back into the job folder.
/**
 * The folder a stage ships as skill/: --skill-dir, else the named skill's own folder. (It used to send gta's folder for
 * --skill doomsday, so a doomsday stage shipped gta's style/source.json: 06-readiness risk 10. A stage that needs gta's
 * scripts says --skill gta, as doomsday's SKILL.md does; `vf stage voice` still uses gta's prepare_voice for doomsday.)
 */
export function stageSkillDir(skill, given, root = join(homedir(), ".claude/skills")) {
	return given ?? join(root, skill);
}

async function stageCmd() {
	const need = (msg) => {
		throw new Error(msg);
	};
	const check = argv[1] === "check"; // vf stage check: a ~1 cent pod round trip that proves this machine's RunPod path
	const job = resolve(opt("--job") ?? (check ? join(LOCAL, "podcheck") : need("--job <folder> is required (the returned files land there)")));
	mkdirSync(job, { recursive: true });
	let id = opt("--resume");
	if (!id) {
		const skill = opt("--skill") ?? (check ? "check" : argv[1] === "clean" ? "host" : need("--skill <id> is required (e.g. fathom, gta)"));
		const skillDir = stageSkillDir(skill, opt("--skill-dir"));
		const dash = argv.indexOf("--");
		const b = argv[1] === "voice"
			? voiceStage({ audio: argv[2] ?? need("vf stage voice <audio> --job <dir> --skill <id>"), job, skill, args: dash >= 0 ? argv.slice(dash + 1) : [] })
			: check
			? stageBundle({ job, skill, only: null, cmd: ["bash", "-c", 'set -e; { echo "vcpus $VF_THREADS"; ffmpeg -version | head -1; node --version; whisper-cli --help 2>&1 | grep -c -- --dtw | sed "s/^/whisper-cli dtw /"; nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | sed "s/^/gpu /" || echo "gpu none"; ffmpeg -nostdin -hide_banner -f lavfi -i sine=d=3 -ar 16000 -ac 1 /tmp/w.wav -y 2>/dev/null; ls /opt/whisper/*.so* >/dev/null 2>&1 && echo "whisper libs ok"; whisper-cli -f /tmp/w.wav 2>&1 | grep -iE "using (CUDA|CPU)|no GPU|ggml_cuda_init" | head -2 | sed "s/^/whisper backend: /"; yt-dlp --version; uv --version; chromium --version 2>/dev/null || echo "chromium $(test -x "$CHROME" && echo ok)"; python3 -c "import numpy, scipy, soundfile" && echo "python numpy scipy soundfile ok"; } > check.txt; cat check.txt'], returns: ["check.txt"] })
			: argv[1] === "clean" // raw talking-head take -> host.mp4 + edl.json (docs/host/README.md)
			? cleanStage({ ...(await takeFor(argv[2] ?? need("vf stage clean <raw video> --job <dir> [--pacing tight|medium|loose] [--voice <skill>]"), job, flag("--plan-only"))), job, pacing: opt("--pacing", "medium"), repo: REPO, voiceSkill: opt("--voice"), planOnly: flag("--plan-only"), edl: opt("--edl") })
			: argv[1] === "sound"
			? soundStage({ job, skill, env: argv.flatMap((a, i) => (a === "--env" ? [argv[i + 1]] : [])) })
			: stageBundle({
				job, skill, skillDir: flag("--no-skill") ? null : skillDir, cmd: JSON.parse(opt("--cmd", "null")), returns: (opt("--get") ?? "").split(",").filter(Boolean),
				only: opt("--only") ? opt("--only").split(",") : [], exclude: opt("--exclude") ? opt("--exclude").split(",") : [], npm: flag("--npm"), withs: argv.flatMap((a, i) => (a === "--with" ? [argv[i + 1]] : [])),
			});
		const entries = [...b.files].map(([rel, abs]) => [rel, typeof abs === "object" ? abs : realpathSync(abs)]);
		entries.push(...chunkHelper()); // render.js chunk cache / qa ranges / progress on any pod (docs/KIT_WORKFLOW.md "Chunk cache")
		// preflight: the scripts the command names (and the job's edit.js / cues.js) parse, before any upload or pod
		if (!check && !flag("--no-preflight")) {
			const named = new Set(b.manifest.cmd.flatMap((a) => a.split(/\s+/)).map((a) => a.replace(/^["']|["';]$/g, "")).map((a) => (a.startsWith("../") ? a.slice(3) : `job/${a.replace(/^\.\//, "")}`)));
			await preflightOrExit({ kind: "stage", cmd: b.manifest.cmd, allEntries: entries, entries: entries.filter(([rel]) => named.has(rel) || /^job\/(edit|cues)\.js$/.test(rel)) });
		}
		const { msha } = await uploadBundle(entries, b.manifest);
		// one key per run: a retried POST whose first response was lost finds the same job, never a second pod
		const clean = argv[1] === "clean";
		// pref #196: GPU work on the GPU. whisper (voice, clean) and demucs (sound) run CUDA; check proves the GPU path.
		// Other stages (downloads, file joins, scripts) stay on CPU pods unless --compute gpu.
		const gpuStage = ["voice", "clean", "sound", "check"].includes(argv[1]);
		const r = await api("POST", "/sync/stage", { request_key: randomBytes(12).toString("hex"), bundle: msha, skill, title: opt("--title", `${["voice", "sound", "check", "clean"].includes(argv[1]) ? argv[1] : "stage"} ${skill} ${basename(job)}`), minutes: Number(opt("--minutes", check ? 5 : clean ? 90 : 30)), ...(opt("--brief") ? { brief: opt("--brief") } : {}), project: job, ...(check || flag("--cold") ? {} : { warm: true }), ...(opt("--compute", gpuStage ? "gpu" : null) === "gpu" ? { compute: "gpu" } : {}) });
		if (r.status !== 200) throw new Error(`stage not started: ${r.json.error ?? r.status}`);
		id = r.json.job_id;
		if (r.json.reused) say(`warm workbench ${r.json.bench}: this stage runs on the pod already up for ${basename(job)} (no new pod)`);
		console.log(`stage job ${id} (${r.json.state}); resume with: vf stage --resume ${id} --job "${job}"`);
		if (flag("--no-wait")) return;
	}
	let cancelling = false;
	const resumed = !!opt("--resume");
	process.on("SIGINT", async () => {
		// --resume only watches and downloads: stopping it must not kill a job started earlier
		if (resumed) (console.log(`\nstopped watching; ${id} keeps running (vf stage --resume ${id} --job "${job}")`), process.exit(130));
		if (cancelling) process.exit(130);
		cancelling = true;
		console.log(`\ncancelling ${id} (the pod is deleted)...`);
		await api("POST", `/sync/stage/${id}/cancel`).catch(() => {});
		process.exit(130);
	});
	let last = "";
	for (let down = 0; ; ) {
		// a network drop (laptop sleep, Wi-Fi) is waited out for 10 min: the pod keeps running meanwhile
		const r = await api("GET", `/sync/stage/${id}`).catch((e) => ({ status: 0, json: { error: e.message } }));
		if (r.status === 0 && (down += 10_000) <= 600_000) {
			await sleep(10_000);
			continue;
		}
		down = 0;
		if (r.status !== 200) throw new Error(`stage ${id}: ${r.json.error ?? r.status}; resume with: vf stage --resume ${id} --job "${job}"`);
		const s = r.json;
		// pct/ETA: commands that print VF_PROGRESS <done> <total> (renderer/agent/progress.ts); shown every 10 % step
		const prog = s.state === "rendering" && s.pct > 0 ? ` ${Math.floor(s.pct / 10) * 10}%${s.eta_s != null ? `, ~${fmtEta(s.eta_s)} left` : ""}` : "";
		const line = `${s.state}${s.stage && s.state === "rendering" ? ` / ${s.stage}` : ""}${prog}`;
		if (line !== last) (say(`${new Date().toLocaleTimeString()} ${id}: ${line}${s.gpu ? ` (${s.gpu})` : ""}`), (last = line));
		if (["done", "failed", "cancelled"].includes(s.state)) {
			if (opt("--keep-remote")) { // vf ingest: the files stay in storage; only their list comes back
				writeJson(opt("--keep-remote"), s.state === "done" ? s.result?.files ?? {} : {});
				if (s.error) console.error(s.error);
				if (s.state !== "done") process.exitCode = 1;
				return;
			}
			// a warm pod whose uplink is bad (SLOW_UPLINK): the pod is gone; rerun the whole stage once on a fresh pod
			if (s.state === "failed" && /SLOW_UPLINK/.test(s.error ?? "") && !resumed && !process.env.VF_SLOW_RETRY && !opt("--keep-remote")) {
				say(`the pod's upload was too slow (${(s.error.match(/SLOW_UPLINK.*/) ?? [""])[0]}); rerunning on a fresh pod`);
				const re = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...argv.filter((a) => a !== "--cold"), "--cold"], { stdio: "inherit", env: { ...process.env, VF_SLOW_RETRY: "1" } });
				process.exitCode = re.status ?? 1;
				return;
			}
			const got = await fetchStageFiles(job, s.result?.files ?? {}, id);
			console.log(`${id} ${s.state}: ${got} file(s) in ${job}; pod time ${s.result?.seconds ?? "?"} s, cost $${s.cost_usd ?? "?"}`);
			if (s.error) console.error(s.error);
			if (check && s.state === "done") console.log(readFileSync(join(job, "check.txt"), "utf8") + "RunPod path OK from this machine.");
			if (s.state !== "done") process.exitCode = 1;
			return;
		}
		await sleep(s.state === "queued" ? 30_000 : 10_000);
	}
}

/**
 * The take for `vf stage clean`, as cleanStage options. A link: fetched once by a pod straight into factory storage
 * (ingest). A local video planned with --plan-only: its audio track only (stream copy into <job>/take.audio.mka,
 * seconds), while the video goes up in a background `vf upload-take`; any later clean waits for that upload first.
 */
async function takeFor(video, job, planOnly) {
	if (/^https?:\/\//.test(video)) return { video, stored: await ingest(video, job) };
	const pidF = join(job, ".take-upload.pid");
	if (!planOnly || /\.(mp3|wav|m4a|aac|flac|ogg|opus|mka)$/i.test(video)) {
		for (let pid; (pid = Number(readJson(pidF, 0))) && alive(pid); await sleep(5000)) say(`waiting for the background upload of the take (pid ${pid}, log ${LOG_F})`);
		return { video };
	}
	const st = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,start_time", "-of", "csv=p=0", video], { encoding: "utf8" });
	const s = Object.fromEntries(st.trim().split("\n").map((l) => l.split(",")).map(([name, type, start]) => [type, { name, start: Number(start) || 0 }]));
	if (!s.audio || Math.abs(s.audio.start - (s.video?.start ?? 0)) > 0.001) return (say("audio and video start apart: planning from the video"), { video });
	// AAC stays in an mp4 container: it keeps the edit list that skips the encoder priming (in .mka every time came
	// out 48 ms late against the video); other codecs (PCM...) have no priming
	const aud = join(job, `take.audio.${s.audio.name === "aac" ? "m4a" : "mka"}`);
	execFileSync("ffmpeg", ["-v", "error", "-y", "-i", resolve(video), "-map", "0:a:0", "-vn", "-c:a", "copy", aud]); // demux only, no encode
	writeJson(pidF, spawnSelf(["upload-take", resolve(video)]));
	say(`planning from the audio track (${fmtB(statSync(aud).size)}); the video uploads in the background (log ${LOG_F})`);
	return { video: aud };
}
const alive = (pid) => {
	try {
		return process.kill(pid, 0), true;
	} catch {
		return false;
	}
};
/** `vf upload-take <file>`: the take's parts into factory storage (what a later clean of it ships, skipped there). */
async function uploadTake(file) {
	const t0 = Date.now();
	await uploadBundle([[`with/in/${basename(file)}`, file]], { v: 1, skill: "host", cwd: "job", cmd: ["true"], out: "", returns: [] });
	console.log(`${new Date().toISOString()} upload-take ${file}: stored in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

/**
 * A take from a Drive link (or any URL), fetched by a GPU pod straight into factory storage, once: the Mac never
 * downloads or uploads it (2.6 GB: ~5 min down + ~5.5 min up before), and Drive, which stops serving a big file after
 * a few downloads, is asked once. <job>/ingest.json maps link -> {rel: {sha256, size}}; files over 1 GiB are stored
 * as 512 MiB parts like a Mac upload. The pod stays warm for the clean stage of the same --job.
 */
async function ingest(link, job) {
	const f = join(job, "ingest.json"), have = readJson(f, {});
	// the same Drive file with or without ?usp=drive_link is one take: key by the file id when there is one
	const fid = /\/file\/d\/([\w-]+)/.exec(link)?.[1] ?? (/drive\.google\.com/.test(link) ? /[?&]id=([\w-]+)/.exec(link)?.[1] : null);
	const key = fid ? `drive:${fid}` : link.replace(/[?&]usp=[^&]*/, "");
	for (const k of [link, key]) if (have[k]) return (say(`take already in factory storage (${f})`), have[k]);
	const id = /\/file\/d\/([\w-]+)/.exec(link)?.[1] ?? (/drive\.google\.com/.test(link) ? /[?&]id=([\w-]+)/.exec(link)?.[1] : null);
	const url = (id ? `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t` : link).replace(/'/g, "%27");
	const sh = `set -e; mkdir -p ingest; curl -fL --retry 5 -sS -o ingest/take '${url}'; ` +
		`if head -c 512 ingest/take | grep -qiE '<(!doctype|html)'; then echo "the link served a web page, not the video (Drive download limit or not shared)"; exit 3; fi; ` +
		`s=$(stat -c%s ingest/take); echo "fetched $s bytes in $SECONDS s"; ` +
		`if [ "$s" -gt ${PART_OVER} ]; then split -b ${PART_B} -d -a 3 ingest/take ingest/take.vfpart; rm ingest/take; fi`;
	const tmp = `${f}.tmp`;
	const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "stage", "--job", job, "--skill", "host", "--no-skill", "--no-preflight", "--compute", "gpu", "--minutes", "30",
		"--title", `ingest ${basename(job)}`, "--cmd", JSON.stringify(["bash", "-c", sh]), "--get", "ingest", "--keep-remote", tmp], { stdio: "inherit" });
	const files = readJson(tmp, {});
	rmSync(tmp, { force: true });
	if (r.status !== 0 || !Object.keys(files).length) throw new Error(`ingest of ${link} failed (see above)`);
	have[key] = Object.fromEntries(Object.entries(files).map(([rel, x]) => [rel.replace(/^ingest\//, ""), x]));
	writeJson(f, have);
	say(`take stored in the factory: ${fmtB(Object.values(files).reduce((a, x) => a + x.size, 0))} (${f})`);
	return have[key];
}

const fmtEta = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`);

/** The shared chunk helper shipped in every footage/stage bundle as .vf/chunks.cjs: skill render.js finds it through
 *  VF_CHUNKS (new pod agents) or $VF_BUNDLE/.vf/chunks.cjs (any pod), so the chunk cache needs no new pod image. */
function chunkHelper() {
	const f = join(REPO, "renderer", "agent", "vf-chunks.cjs");
	return existsSync(f) ? [[".vf/chunks.cjs", f]] : [];
}

/** Where a returned file lands: its own path, except a `.log` that would replace a different local log (a stage's
 *  render.log overwrote the step's own render.log and its done/cost lines, 03-render-delivery fix 17): that one is
 *  written next to it as <name>.<stage id>.log. */
export function stageFileDest(job, rel, id, localSha, sha256) {
	const dest = resolve(job, rel);
	if (!id || !/\.log$/i.test(rel) || !localSha || localSha === sha256) return dest;
	return dest.replace(/\.log$/i, `.${id}.log`);
}

/** Download a stage's returned files into the job folder (skipping files already there with the same content). */
async function fetchStageFiles(job, files, id = null) {
	const todo = [];
	for (const [rel, f] of Object.entries(files)) {
		let dest = resolve(job, rel);
		if (!dest.startsWith(job + sep) || !/^[0-9a-f]{64}$/.test(f.sha256)) throw new Error(`stage returned an unsafe path: ${rel}`);
		const have = await shaOf(dest);
		dest = stageFileDest(job, rel, id, have, f.sha256);
		if (dest !== resolve(job, rel)) say(`  ${rel} returned as ${basename(dest)} (the local ${basename(rel)} is kept)`);
		if (have !== f.sha256 && (await shaOf(dest)) !== f.sha256) todo.push([dest, f]);
	}
	const errs = await pool(todo, PAR, ([dest, f]) => downloadBlob(`footage:${f.sha256}`, f.sha256, dest, 0o644));
	// downloadBlob checked each file's sha: remember it, so a later bundle that ships the file never hashes it again
	const failedDl = new Set(errs.map(([it]) => it));
	for (const it of todo) {
		if (failedDl.has(it)) continue; // an older file may still sit there
		const [dest, f] = it, st = statOrNull(dest);
		if (st && st.size === f.size) CACHE[dest] = { size: st.size, mtime: st.mtimeMs, sha: f.sha256 };
	}
	writeJson(CACHE_F, CACHE);
	// the pod stored every returned file under its sha: a later bundle that ships one (host.mp4) needs no upload check
	{
		const seenF = join(LOCAL, "footage", "seen.json"), seen = readJson(seenF, {});
		for (const f of Object.values(files)) seen[f.sha256] = Date.now();
		mkdirSync(dirname(seenF), { recursive: true });
		writeJson(seenF, seen);
	}
	if (errs.length) throw new Error(`${errs.length} downloads failed (run vf stage --resume to retry): ${errs[0][1].message}`);
	return Object.keys(files).length;
}

// ---------------------------------------------------------------- small helpers
const argv = process.argv.slice(2);
const flag = (f) => argv.includes(f);
const opt = (f, d) => (argv.indexOf(f) >= 0 ? argv[argv.indexOf(f) + 1] : d);
let QUIET = flag("--quiet");
const say = (...a) => QUIET || console.log(...a);
const warn = (...a) => console.error(...a);
const readJson = (f, d) => {
	try {
		return JSON.parse(readFileSync(f, "utf8"));
	} catch {
		return d;
	}
};
const writeJson = (f, o) => {
	const tmp = `${f}.tmp-${process.pid}`;
	writeFileSync(tmp, JSON.stringify(o));
	renameSync(tmp, f);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtB = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.ceil(n / 1e3)} KB`);
const keyOf = (root, path) => `${root}\u0000${path}`;
// Synced paths are "/"-separated on the server and in state on every OS (a Windows machine must produce the same
// keys as a Mac). walk() builds them with "/"; these convert at the disk boundary. `p` is a parameter for tests.
/** A user-typed relative path (may use "\\" on Windows) -> key. */
export const toKey = (rel, p = path) => rel.split(p.sep).join("/");
/** key -> file under base. Refuses escapes, and on Windows keys that cannot be a file name there. */
export function diskPath(base, rel, p = path) {
	if (p.sep === "\\" && /[\\:*?"<>|]/.test(rel)) throw new Error(`not a valid Windows file name: ${rel}`);
	const abs = p.join(base, ...rel.split("/"));
	if (!abs.startsWith(base + p.sep)) throw new Error(`path escapes root: ${rel}`);
	return abs;
}
const splitKey = (k) => k.split("\u0000");

async function pool(items, n, fn) {
	let i = 0;
	const errs = [];
	await Promise.all(
		Array.from({ length: Math.min(n, items.length) }, async () => {
			while (i < items.length) {
				const it = items[i++];
				try {
					await fn(it);
				} catch (e) {
					errs.push([it, e]);
				}
			}
		}),
	);
	return errs;
}

// ---------------------------------------------------------------- auth + HTTP
// Team members sign in with a personal access key (the installer saves it to ~/.video-factory/key); the owner and
// CI use a GitHub token. GitHub API calls (old release-asset storage, gc of it) always need the GitHub token.
const KEY_FILE = join(homedir(), ".video-factory", "key");
// Machines with an access key but no Kie key file (VAs) reach Kie through the factory: the style's kie.mjs/music.mjs
// read this file and send the access key, and the factory logs who generated what (control-plane/src/usage.ts).
function writeKieProxy() {
	const f = join(homedir(), ".video-factory", "kie.json");
	const want = { api: `${CFG.api}/sync/kie/api/v1` };
	if (JSON.stringify(readJson(f, null)) !== JSON.stringify(want)) writeJson(f, want);
}
const KEY_RE = /^vfk_[A-Za-z0-9]{32}$/;
function accessKey() {
	let k = process.env.VF_KEY ?? "";
	if (!k && existsSync(KEY_FILE)) k = readFileSync(KEY_FILE, "utf8");
	return KEY_RE.test(k.trim()) ? k.trim() : null;
}
let GH_TOK;
function ghToken() {
	if (GH_TOK) return GH_TOK;
	GH_TOK = process.env.VF_GITHUB_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
	if (!GH_TOK) {
		try {
			GH_TOK = execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 30_000 }).trim();
		} catch {}
	}
	if (!GH_TOK) throw new Error("no GitHub token: run `gh auth login` (or set GH_TOKEN)");
	return GH_TOK;
}
let TOKEN;
function token() {
	if (TOKEN) return TOKEN;
	TOKEN = process.env.VF_GITHUB_TOKEN || accessKey();
	if (!TOKEN) {
		try {
			TOKEN = ghToken();
		} catch {
			throw new Error("not signed in: paste your personal install line from the owner again (or, for the owner, run `gh auth login`)");
		}
	}
	return TOKEN;
}

async function retry(fn, what, tries = 4) {
	let waited = 0;
	for (let a = 1; ; a++) {
		try {
			return await fn();
		} catch (e) {
			// GitHub rate limits: wait as long as GitHub says (up to 30 min in total), then carry on
			if (e.waitMs && waited < 30 * 60_000) {
				const ms = Math.min(e.waitMs, 30 * 60_000 - waited);
				warn(`GitHub rate limit; waiting ${Math.ceil(ms / 1000)} s before continuing`);
				await sleep(ms);
				waited += ms;
				a--;
				continue;
			}
			if (a >= tries || e.noRetry) throw e;
			await sleep(500 * 2 ** a);
		}
	}
}
function rateLimitWait(r) {
	const after = Number(r.headers.get("retry-after"));
	if (after > 0) return after * 1000 + 1000;
	if (r.headers.get("x-ratelimit-remaining") === "0") return Math.max(5_000, Number(r.headers.get("x-ratelimit-reset")) * 1000 - Date.now() + 2000);
	return 60_000; // secondary limit without a hint: GitHub asks for at least a minute
}

async function api(method, path, body) {
	return retry(async () => {
		const r = await fetch(CFG.api + path, {
			method,
			headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json", "X-VF-Client": CLIENT },
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.timeout(60_000),
		});
		const j = await r.json().catch(() => ({}));
		if (r.status >= 500) throw new Error(`${method} ${path}: ${r.status}`);
		if (r.status === 401)
			throw Object.assign(new Error(token().startsWith("vfk_") ? "the factory refused your access key (it was removed or replaced): ask the owner for a new install line" : `the factory refused the GitHub token (needs Write access to ${CFG.repo})`), { noRetry: true });
		return { status: r.status, json: j };
	}, path);
}

async function gh(method, url, { body, headers = {}, raw = false } = {}) {
	return retry(async () => {
		const r = await fetch(url.startsWith("http") ? url : `https://api.github.com${url}`, {
			method,
			headers: { Authorization: `Bearer ${ghToken()}`, Accept: "application/vnd.github+json", "User-Agent": "vf-sync", "X-GitHub-Api-Version": "2022-11-28", ...headers },
			body,
			duplex: body instanceof ReadableStream ? "half" : undefined,
			redirect: "manual",
			signal: AbortSignal.timeout(30 * 60_000),
		});
		if (r.status >= 500) throw new Error(`${method} ${url}: ${r.status}`);
		if (r.status === 429 || (r.status === 403 && /rate limit/i.test(await r.clone().text()))) {
			await r.body?.cancel();
			throw Object.assign(new Error(`${method} ${url}: rate limited`), { waitMs: rateLimitWait(r) });
		}
		if (raw) return r;
		const j = await r.json().catch(() => null);
		return { status: r.status, json: j, link: r.headers.get("link") };
	}, url);
}

async function ghAll(path) {
	const out = [];
	for (let url = path + (path.includes("?") ? "&" : "?") + "per_page=100"; url; ) {
		const r = await gh("GET", url);
		if (r.status !== 200) throw new Error(`GET ${url}: ${r.status} ${JSON.stringify(r.json)?.slice(0, 200)}`);
		out.push(...r.json);
		url = /<([^>]+)>;\s*rel="next"/.exec(r.link ?? "")?.[1];
	}
	return out;
}

// ---------------------------------------------------------------- blob store: draft GitHub releases vf-blobs-0..f
let RELS; // Promise<Map<shard name, release id>>
const CREATING = new Map();
async function releaseFor(sha) {
	const name = `vf-blobs-${sha[0]}`;
	RELS ??= ghAll(`/repos/${CFG.repo}/releases`).then((all) => {
		const m = new Map();
		for (const r of all.filter((r) => r.name?.startsWith("vf-blobs-")).sort((a, b) => a.id - b.id)) if (!m.has(r.name)) m.set(r.name, r.id);
		return m;
	});
	const rels = await RELS;
	if (rels.has(name)) return rels.get(name);
	// one creation per shard even with many parallel uploads
	if (!CREATING.has(name))
		CREATING.set(name, (async () => {
			const r = await gh("POST", `/repos/${CFG.repo}/releases`, {
				body: JSON.stringify({ tag_name: name, name, draft: true, body: "Video Factory sync blobs, managed by scripts/vf.mjs (docs/SYNC.md). Do not edit or publish." }),
			});
			if (r.status !== 201) throw new Error(`create release ${name}: ${r.status} ${JSON.stringify(r.json)}`);
			rels.set(name, r.json.id);
			return r.json.id;
		})());
	return CREATING.get(name);
}

/** All blob assets across every vf-blobs-* release (duplicates of a shard included). */
async function allAssets() {
	const rels = (await ghAll(`/repos/${CFG.repo}/releases`)).filter((r) => r.name?.startsWith("vf-blobs-"));
	return (await Promise.all(rels.map(async (r) => (await ghAll(`/repos/${CFG.repo}/releases/${r.id}/assets`)).map((a) => ({ ...a, release: r.id }))))).flat();
}

// Where file bytes go: the server's object storage (Cloudflare R2; "b2:<sha>" assets, a name kept from Backblaze) through signed links, else the
// original GitHub release assets (numeric ids). Downloads follow whatever each index entry says.
let INFO;
const storageInfo = async () => (INFO ??= (await api("GET", "/sync/info")).json ?? {});
async function uploadB2(abs, sha) {
	return retry(async () => {
		const r = await api("POST", `/sync/blob/${sha}/upload`);
		if (r.status !== 200) throw new Error(`upload link for ${sha}: ${r.status} ${r.json.error ?? ""}`);
		if (r.json.exists) return r.json.asset;
		const headers = r.json.checksum ? { "x-amz-checksum-sha256": Buffer.from(sha, "hex").toString("base64") } : {};
		const put = await fetch(r.json.url, { method: "PUT", headers, body: await openAsBlob(abs), signal: AbortSignal.timeout(60 * 60_000) });
		if (put.status !== 200) throw new Error(`upload ${abs}: ${put.status} ${(await put.text()).slice(0, 200)}`);
		return r.json.asset;
	}, "upload");
}
async function uploadBlob(abs, sha, size) {
	if (size === 0) return 0;
	if ((await storageInfo()).storage === "b2") return uploadB2(abs, sha);
	const rel = await releaseFor(sha);
	const r = await gh("POST", `https://uploads.github.com/repos/${CFG.repo}/releases/${rel}/assets?name=${sha}`, {
		body: await openAsBlob(abs),
		headers: { "Content-Type": "application/octet-stream" },
	});
	if (r.status === 201) {
		if (r.json.size !== size) throw new Error(`upload size mismatch for ${abs}`);
		return r.json.id;
	}
	if (r.status === 422) {
		// already uploaded earlier (e.g. a push that died before committing): reuse it
		const a = (await allAssets()).find((x) => x.name === sha && x.release === rel);
		if (a && a.size === size && a.state === "uploaded") return a.id;
		if (a) await gh("DELETE", `/repos/${CFG.repo}/releases/assets/${a.id}`); // half-uploaded leftover
		throw new Error(`asset ${sha} was in a bad state; retry the push`);
	}
	throw new Error(`upload ${abs}: ${r.status} ${JSON.stringify(r.json)?.slice(0, 300)}`);
}

async function fetchAsset(asset, dest) {
	if (typeof asset === "string" && /^(b2|footage):/.test(asset)) // footage:<sha> = a pod stage's returned file
		return retry(async () => {
			const r = await fetch(`${CFG.api}/sync/${asset.startsWith("b2:") ? "blob" : "footage"}/${asset.split(":")[1]}`, { headers: { Authorization: `Bearer ${token()}`, "X-VF-Client": CLIENT }, redirect: "manual", signal: AbortSignal.timeout(60_000) });
			if (r.status === 401) throw Object.assign(new Error("the factory refused your access: ask the owner for a new install line"), { noRetry: true });
			if (r.status !== 302) throw new Error(`download link for ${asset}: ${r.status}`);
			const body = await fetch(r.headers.get("location"), { signal: AbortSignal.timeout(120 * 60_000) }); // signed link: no token; big returns on slow lines
			if (body.status !== 200) throw new Error(`download ${asset}: ${body.status}`);
			await pipeline(Readable.fromWeb(body.body), createWriteStream(dest));
		}, "download");
	await retry(async () => {
		const r = await gh("GET", `/repos/${CFG.repo}/releases/assets/${asset}`, { headers: { Accept: "application/octet-stream" }, raw: true });
		let body = r;
		// the redirect goes to signed storage: follow it without our GitHub token
		if (r.status === 302 || r.status === 301) body = await fetch(r.headers.get("location"), { signal: AbortSignal.timeout(120 * 60_000) });
		if (body.status !== 200) throw new Error(`download asset ${asset}: ${body.status}`);
		await pipeline(Readable.fromWeb(body.body), createWriteStream(dest));
	}, "download");
}

// Small files travel packed: one release asset holds many files back to back (GitHub limits uploads per hour).
// A pack is fetched once per run into .vf/local/packs/ and members are sliced out by offset.
const PACK_DIR = join(LOCAL, "packs");
const PACK_MAX = 64_000_000;
const BIG = 8_000_000; // files this size or larger get their own asset
const PACKS = new Map();
function packFile(asset) {
	if (!PACKS.has(asset))
		PACKS.set(asset, (async () => {
			mkdirSync(PACK_DIR, { recursive: true });
			const f = packPath(asset);
			if (!existsSync(f)) {
				const part = `${f}.part-${process.pid}`;
				await fetchAsset(asset, part);
				renameSync(part, f);
			}
			return f;
		})());
	return PACKS.get(asset);
}
const packPath = (asset) => join(PACK_DIR, String(asset).replace(/[^0-9A-Za-z_-]/g, "_")); // "b2:<sha>" has a ':' Windows forbids
const clearPacks = () => (PACKS.clear(), rmSync(PACK_DIR, { recursive: true, force: true }));

/** expectLocal (sha or null): what `dest` held when the pull decided to replace it. If it changed meanwhile (an edit saved
 *  during the download), nothing is overwritten: the error leaves the version unsynced and the next pull sees a conflict. */
async function downloadBlob(asset, sha, dest, mode, off = null, size = 0, expectLocal) {
	mkdirSync(dirname(dest), { recursive: true });
	const tmp = join(dirname(dest), `.vf-tmp-${randomBytes(6).toString("hex")}`);
	try {
		if (asset === 0) writeFileSync(tmp, "");
		else if (off == null) await fetchAsset(asset, tmp);
		else {
			const pack = await packFile(asset);
			const buf = Buffer.alloc(size);
			const fd = openSync(pack, "r");
			try {
				readSync(fd, buf, 0, size, off);
			} finally {
				closeSync(fd);
			}
			writeFileSync(tmp, buf);
		}
		const got = await hashFile(tmp);
		if (got !== sha) {
			if (off != null) (PACKS.delete(asset), rmSync(packPath(asset), { force: true })); // refetch next time
			throw new Error(`checksum mismatch for ${dest} (asset ${asset})`);
		}
		chmodSync(tmp, mode & 0o111 ? 0o755 : 0o644);
		if (expectLocal !== undefined && (await shaOf(dest)) !== expectLocal) throw new Error(`${dest} changed during the download; kept, will sync next time`);
		renameSync(tmp, dest);
	} finally {
		if (existsSync(tmp)) unlinkSync(tmp);
	}
}

// ---------------------------------------------------------------- hashing with a stat cache
const CACHE = readJson(CACHE_F, {});
function hashFile(abs, range = null) {
	return new Promise((res, rej) => {
		const h = createHash("sha256");
		createReadStream(abs, range ? { start: range.start, end: range.end - 1 } : {}).on("error", rej).on("data", (d) => h.update(d)).on("end", () => res(h.digest("hex")));
	});
}
async function shaOf(abs, st) {
	st ??= statOrNull(abs);
	if (!st) return null;
	const c = CACHE[abs];
	if (c && c.size === st.size && c.mtime === st.mtimeMs) return c.sha;
	const sha = await hashFile(abs);
	CACHE[abs] = { size: st.size, mtime: st.mtimeMs, sha };
	return sha;
}
function lstatSyncOrNull(p) {
	try {
		return lstatSync(p);
	} catch {
		return null;
	}
}
function statOrNull(abs) {
	try {
		const s = lstatSync(abs);
		return s.isFile() ? s : null;
	} catch {
		return null;
	}
}

// ---------------------------------------------------------------- roots
function resolveTarget(t) {
	// Only two places can ever be written: the user's Claude skills folder and this repo (server enforces the same).
	const m = /^(~\/\.claude\/skills|@repo)\/(.+)$/.exec(t);
	// no dot segments either: a root at @repo/.git/hooks would run a pushed file on the next git merge
	if (!m || m[2].split("/").some((s) => !s || s.startsWith("."))) throw new Error(`refusing root target ${t}`);
	const base = m[1] === "@repo" ? MAIN : join(homedir(), ".claude", "skills");
	return join(base, m[2]);
}
const globRe = (g) => new RegExp("^" + g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]") + "$");
function excluder(root) {
	const pats = [...DEFAULT_EXCLUDE, ...(root.exclude ?? [])].map((p) => ({ slash: p.includes("/"), re: globRe(p.replace(/\/$/, "")) }));
	return (rel) => {
		const segs = rel.split("/");
		return pats.some((p) => (p.slash ? segs.some((_, i) => p.re.test(segs.slice(0, i + 1).join("/"))) : segs.some((s) => p.re.test(s))));
	};
}
function walk(base, excluded) {
	const out = new Map();
	const skipped = [];
	const rec = (dir, rel) => {
		for (const d of readdirSync(dir, { withFileTypes: true })) {
			const r = rel ? `${rel}/${d.name}` : d.name;
			if (excluded(r)) continue;
			const abs = join(dir, d.name);
			if (d.isSymbolicLink()) skipped.push(r);
			else if (d.isDirectory()) rec(abs, r);
			else if (d.isFile()) out.set(r, abs);
		}
	};
	rec(base, "");
	return { files: out, skipped };
}

// ---------------------------------------------------------------- lock
// The lock file appears atomically with our pid already in it (hard link of a pid file; open "wx" where a drive has
// no hard links), so nobody ever reads an empty lock. A lock is stale when its process is gone or it is over 6 h old
// (a reused pid after a crash); taking one over renames it away first and puts it back if it turned out to be live.
function lock(waitMs = 0) {
	const mine = `${LOCK_F}.${process.pid}`;
	writeFileSync(mine, String(process.pid));
	const take = () => {
		try {
			linkSync(mine, LOCK_F);
		} catch (e) {
			if (e.code === "EEXIST") return false;
			const fd = openSync(LOCK_F, "wx"); // throws EEXIST the same way
			writeFileSync(fd, String(process.pid));
			closeSync(fd);
		}
		return true;
	};
	try {
		for (const until = Date.now() + waitMs; ; ) {
			let got = false;
			try {
				got = take();
			} catch (e) {
				if (e.code !== "EEXIST") throw e;
			}
			if (got) {
				const release = () => {
					try {
						if (readFileSync(LOCK_F, "utf8") === String(process.pid)) unlinkSync(LOCK_F);
					} catch {}
				};
				process.on("exit", release);
				return release;
			}
			let pid = 0, age = 0;
			try {
				pid = Number(readFileSync(LOCK_F, "utf8"));
				age = Date.now() - statSync(LOCK_F).mtimeMs;
			} catch {
				continue; // released meanwhile
			}
			let alive = false;
			try {
				alive = !!pid && process.kill(pid, 0);
			} catch {}
			if (!alive || age > 6 * 3600_000) {
				const away = `${LOCK_F}.stale-${process.pid}`;
				try {
					renameSync(LOCK_F, away);
					if (Number(readFileSync(away, "utf8")) !== pid) linkSync(away, LOCK_F); // someone else's fresh lock: put it back
				} catch {}
				rmSync(away, { force: true });
				continue;
			}
			if (Date.now() > until) return null;
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000); // sync 1 s sleep (no `sleep` binary on Windows)
		}
	} finally {
		rmSync(mine, { force: true });
	}
}

// ---------------------------------------------------------------- git fast-forward
function git(...a) {
	return execFileSync("git", ["-C", REPO, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" } }).trim();
}
function gitFastForward() {
	try {
		git("rev-parse", "--abbrev-ref", "@{u}");
	} catch {
		return "git: no upstream branch, skipped";
	}
	try {
		git("fetch", "-q");
		const behind = Number(git("rev-list", "--count", "HEAD..@{u}"));
		const ahead = Number(git("rev-list", "--count", "@{u}..HEAD"));
		if (!behind) return ahead ? `git: ${ahead} local commit(s) not pushed` : "git: up to date";
		if (ahead) {
			// Local commits (a team machine cannot push them) must not stop this machine from getting updates: replay them
			// on top. Anything that does not apply cleanly (or uncommitted edits in the way) is left exactly as it was.
			try {
				git("rebase", "-q", "@{u}");
				return `git: rebased ${ahead} local commit(s) onto ${behind} new one(s)`;
			} catch {
				try {
					git("rebase", "--abort");
				} catch {}
				// A team machine (access key, no push rights) can never publish these commits: keep them on a side branch and
				// follow main again, so it keeps getting every fix. The owner decides by hand (their commits are real work).
				if (accessKey())
					try {
						const side = `vf-local-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "")}`;
						git("branch", side);
						git("reset", "-q", "--keep", "@{u}");
						return `git: this machine's ${ahead} local commit(s) did not fit the new main; kept on branch ${side}, main updated`;
					} catch {}
				return `git: diverged (${ahead} ahead, ${behind} behind) and could not rebase cleanly: merge or rebase by hand`;
			}
		}
		git("merge", "--ff-only", "-q", "@{u}");
		return `git: fast-forwarded ${behind} commit(s)`;
	} catch (e) {
		return `git: could not fast-forward (${String(e.stderr || e.message).trim().split("\n")[0]})`;
	}
}

// ---------------------------------------------------------------- state
function loadState() {
	const s = readJson(STATE_F, null) ?? { ver: 0, files: {}, conflicts: {}, roots: [] };
	s.conflicts ??= {};
	return s;
}
function saveState(s) {
	writeJson(STATE_F, s);
	writeJson(CACHE_F, CACHE);
}

async function fetchRoots(state) {
	const r = await api("GET", "/sync/roots");
	if (r.status !== 200) throw new Error(`roots: ${r.status}`);
	state.roots = r.json.roots;
	const names = new Set(state.roots.map((x) => x.name));
	for (const bag of [state.files, state.conflicts]) for (const k of Object.keys(bag)) if (!names.has(splitKey(k)[0])) delete bag[k];
	return new Map(state.roots.map((x) => [x.name, x]));
}

// ---------------------------------------------------------------- pull
async function pull(state) {
	const report = { git: flag("--files-only") ? "git: not checked (mid-session pull)" : gitFastForward(), downloaded: 0, bytes: 0, deleted: 0, conflicts: [], errors: [] };
	let roots = await fetchRoots(state);
	// Conflicts held for files this machine never synced (a set-up-again machine, before the fresh-state rule below
	// existed) are outdated copies, not edits: list everything again so the rule replaces them (old copies backed up).
	const unsynced = Object.keys(state.conflicts).filter((k) => !state.files[k] && state.conflicts[k] !== "deleted");
	if (unsynced.length) {
		for (const k of unsynced) delete state.conflicts[k];
		state.ver = 0;
	}
	// in a worktree, point its @repo folders (style-kits/) at the main checkout's synced copy
	if (REPO !== MAIN)
		for (const r of roots.values()) {
			const m = /^@repo\/(.+)$/.exec(r.target);
			if (m && !existsSync(join(REPO, m[1])) && !lstatSyncOrNull(join(REPO, m[1]))) {
				mkdirSync(dirname(join(REPO, m[1])), { recursive: true });
				try {
					symlinkSync(join(MAIN, m[1]), join(REPO, m[1]), "junction"); // type only used on Windows: a junction needs no admin/dev mode
				} catch (e) {
					warn(`worktree: could not link ${m[1]} to the main checkout (${e.code}); use it from ${MAIN}`);
				}
			}
		}
	const latest = new Map();
	let maxVer = state.ver;
	for (let after = ""; ; ) {
		const r = await api("GET", `/sync/files?since=${state.ver}&limit=1000${after ? `&after=${after}` : ""}`);
		if (r.status !== 200) throw new Error(`files: ${r.status}`);
		for (const row of r.json.rows) latest.set(keyOf(row.root, row.path), row), (maxVer = Math.max(maxVer, row.ver));
		if (!r.json.more) break;
		const last = r.json.rows.at(-1);
		after = `${last.ver}:${last.rid}`;
	}
	if ([...latest.values()].some((r) => !roots.has(r.root))) roots = await fetchRoots(state); // a root added meanwhile
	// A rename that only changes letter case arrives as "add Foo.md" + "delete foo.md". On a case-insensitive disk (Mac,
	// Windows) both name the same file: the delete must re-case it, never unlink it (that lost the file for everyone).
	const added = new Map([...latest.values()].filter((r) => r.sha).map((r) => [keyOf(r.root, r.path).toLowerCase(), r]));
	const twinOf = (r) => (r.sha ? null : added.get(keyOf(r.root, r.path).toLowerCase())) ?? null;
	const rows = [...latest.values()];
	// Twin deletes run after every add has landed, one phase later, so they can tell "same file" (inode) from "two files".
	const errs = [];
	for (const phase of [rows.filter((r) => !twinOf(r)), rows.filter((r) => twinOf(r))]) errs.push(...(await pool(phase, PAR, async (r) => {
		const k = keyOf(r.root, r.path);
		const root = roots.get(r.root);
		if (!root) return; // root removed: leave local files alone
		const base = resolveTarget(root.target);
		const abs = diskPath(base, r.path);
		const old = state.files[k];
		const local = await shaOf(abs);
		const remote = r.sha ? { sha: r.sha, size: r.size, mode: r.mode, asset: r.asset, off: r.off ?? null } : null;
		const set = () => (remote ? (state.files[k] = remote) : delete state.files[k], delete state.conflicts[k]);
		if (local === (r.sha ?? null)) return set(); // already identical
		// remote unchanged since our last sync (e.g. our own commit): local edits wait for push. With no record (fresh state),
		// a local file against a deletion is a conflict, not "unchanged": a stale copy must not resurrect a deleted file.
		if (old && old.sha === r.sha) return;
		// No record of this file (a fresh state: new machine, or the project folder was deleted and set up again while
		// ~/.claude/skills kept old copies): the shared version wins and the local copy is backed up, not a conflict.
		const stale = !old && local !== null && remote; // a deletion elsewhere stays a conflict (below)
		if (stale) {
			const bak = join(LOCAL, "replaced", r.root, r.path);
			mkdirSync(dirname(bak), { recursive: true });
			copyFileSync(abs, bak);
			report.replaced = (report.replaced ?? 0) + 1;
		}
		const unchangedLocally = local === null || stale ? true : old?.sha === local;
		if (!unchangedLocally) {
			// both sides changed: keep the local file, park the remote copy, wait for `vf resolve`
			state.conflicts[k] = r.sha ?? "deleted";
			report.conflicts.push(`${r.root}:${r.path}`);
			if (remote) await downloadBlob(remote.asset, remote.sha, join(LOCAL, "conflicts", r.root, r.path), remote.mode, remote.off, remote.size).catch(() => {});
			return;
		}
		if (!remote) {
			const twin = twinOf(r);
			const twinAbs = twin && diskPath(base, twin.path);
			if (local !== null && twinAbs && statSync(abs).ino === statOrNull(twinAbs)?.ino) {
				renameSync(abs, twinAbs); // same file on a case-insensitive disk: give it the new case, keep it
				delete CACHE[abs];
				return set();
			}
			if (local !== null) {
				unlinkSync(abs);
				delete CACHE[abs];
				pruneDirs(dirname(abs), base);
				report.deleted++;
			}
			return set();
		}
		await downloadBlob(remote.asset, remote.sha, abs, remote.mode, remote.off, remote.size, local);
		CACHE[abs] = { size: remote.size, mtime: statSync(abs).mtimeMs, sha: remote.sha };
		report.downloaded++;
		report.bytes += remote.size;
		set();
	})));
	for (const [r, e] of errs) report.errors.push(`${r.root}:${r.path}: ${e.message}`);
	if (!errs.length) state.ver = maxVer; // a failed file is retried on the next pull
	clearPacks();
	saveState(state);
	return report;
}
function pruneDirs(dir, base) {
	while (dir.startsWith(base + sep)) {
		try {
			rmdirSync(dir); // only succeeds when empty
		} catch {
			return;
		}
		dir = dirname(dir);
	}
}
/** sha -> where its bytes already are ({asset, off}); lets identical content be committed without re-uploading. */
function assetIndex(state) {
	const m = new Map();
	for (const [k, f] of Object.entries(state.files)) if (f.sha && f.asset != null && !state.conflicts[k]) m.set(f.sha, { asset: f.asset, off: f.off ?? null });
	return m;
}

// ---------------------------------------------------------------- local changes
const WIN_BAD = /[<>:"|?*\x00-\x1f]|[. ]$|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i; // same rule as the server
async function localChanges(state, roots, { allowMassDelete = false, auto = false } = {}) {
	const changes = [];
	const notes = [];
	const held = [];
	for (const root of roots.values()) {
		const base = resolveTarget(root.target);
		const known = Object.entries(state.files).filter(([k]) => splitKey(k)[0] === root.name);
		if (!existsSync(base)) {
			// never treat a missing folder (unmounted drive, not installed yet) as "delete everything"
			if (known.length) notes.push(`${root.name}: ${base} is missing; run \`vf pull\` to restore it (nothing pushed)`);
			continue;
		}
		const excluded = excluder(root);
		const { files, skipped } = walk(base, excluded);
		if (skipped.length) notes.push(`${root.name}: skipped ${skipped.length} symlink(s), e.g. ${skipped[0]}`);
		for (const rel of [...files.keys()])
			if (rel.split("/").some((s) => WIN_BAD.test(s))) (files.delete(rel), notes.push(`${root.name}:${rel} not synced: Windows cannot hold that name (rename it)`));
		const rootChanges = [];
		await pool([...files], PAR, async ([rel, abs]) => {
			const k = keyOf(root.name, rel);
			if (state.conflicts[k]) return;
			const st = statOrNull(abs);
			if (!st) return;
			if (st.size > MAX_FILE) return void notes.push(`${root.name}:${rel} is over 1.9 GB, not synced`);
			const sha = await shaOf(abs, st);
			const old = state.files[k];
			// Windows has no exec bits: keep the mode the file already has in the index
			const mode = WIN ? (old?.mode ?? 0o644) : st.mode & 0o111 ? 0o755 : 0o644;
			if (old?.sha !== sha) rootChanges.push({ root: root.name, path: rel, sha, size: st.size, mode, prev: old?.sha ?? null, abs });
		});
		const deletes = known.filter(([k, f]) => f.sha && !files.has(splitKey(k)[1]) && !excluded(splitKey(k)[1]) && !state.conflicts[k]);
		if (deletes.length > 20 && deletes.length > known.length / 2 && !allowMassDelete) {
			notes.push(`${root.name}: ${deletes.length} of ${known.length} files are gone locally; refusing to delete them everywhere (use --allow-mass-delete if intended)`);
		} else if (auto && deletes.length > 5) {
			// after-turn pushes never spread a big deletion on their own: one `vf push` confirms it
			held.push(`${root.name}: ${deletes.length} deleted files not deleted everywhere yet; if intended run: node scripts/vf.mjs push`);
		} else for (const [k, f] of deletes) rootChanges.push({ root: root.name, path: splitKey(k)[1], sha: null, prev: f.sha });
		changes.push(...rootChanges.sort((a, b) => a.path.localeCompare(b.path)));
	}
	return { changes, notes, held };
}

// ---------------------------------------------------------------- push
async function push(state, opts = {}) {
	const pr = await pull(state);
	const tracked = opts.only ? [] : await autoTrack(state);
	const roots = new Map(state.roots.map((x) => [x.name, x]));
	if (opts.only) for (const n of [...roots.keys()]) if (n !== opts.only) roots.delete(n);
	const { changes, notes, held } = await localChanges(state, roots, opts);
	notes.unshift(...tracked);
	const reseal = opts.only ? [] : (await resealChanges(state, roots)).filter((c) => !changes.some((x) => x.root === c.root && x.path === c.path));
	if (reseal.length) notes.push(`re-stored ${reseal.length} file(s) so no key file shares a pack`);
	const report = { pull: pr, uploaded: 0, bytes: 0, committed: 0, notes, conflicts: [], errors: [...held] };
	if (!changes.length && !reseal.length) return saveState(state), report;
	const assets = assetIndex(state);
	for (const c of reseal) assets.delete(c.sha);
	const need = [...new Map([...changes.filter((c) => c.sha && !assets.has(c.sha)), ...reseal].map((c) => [c.sha, c])).values()];
	const total = need.reduce((a, c) => a + c.size, 0);
	if (need.length) say(`uploading ${need.length} file(s), ${fmtB(total)}`);
	await uploadAll(need, assets, report, total);
	await commitChanges(state, [...changes, ...reseal], assets, report);
	if (report.conflicts.length) {
		// someone else changed these first: pull marks real conflicts (or no-ops when identical) for `vf resolve`
		await pull(state);
	}
	writeJson(LAST_F, { at: Date.now(), kind: "push", ...summary(state, report) });
	return report;
}

// A new style skill reaches every machine without anyone running `vf track`: a folder in ~/.claude/skills whose SKILL.md
// has the live-preferences step every factory style opens with (docs/prompts) is registered on the next push. Skills
// without it (personal ones) are never uploaded. To stop syncing one, remove that step, then `vf untrack` it.
const STYLE_MARK = "Live owner preferences come first";
async function autoTrack(state) {
	const dir = join(homedir(), ".claude", "skills");
	const notes = [];
	let ents = [];
	try {
		ents = readdirSync(dir, { withFileTypes: true });
	} catch {
		return notes;
	}
	for (const d of ents) {
		const target = `~/.claude/skills/${d.name}`;
		if (!d.isDirectory() || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(d.name) || state.roots.some((r) => r.name === d.name || r.target === target)) continue;
		let md = "";
		try {
			md = readFileSync(join(dir, d.name, "SKILL.md"), "utf8");
		} catch {
			continue;
		}
		if (!md.includes(STYLE_MARK)) continue;
		const r = await api("PUT", "/sync/roots", { name: d.name, target, exclude: [] });
		if (r.status !== 200) {
			notes.push(`could not start syncing new skill ${d.name}: ${r.json.error ?? r.status}`);
			continue;
		}
		state.roots.push({ name: d.name, target, exclude: [] });
		notes.push(`new style skill ${d.name}: now syncing to every machine`);
	}
	return notes;
}

const secretFile = (root, path) => root === "vf-secrets" || /(^|\/)secrets\/[^/]+\.key$/.test(path); // same rule as the Worker's (src/usage.ts)

/** Files packed together with a key file (synced before 2026-12-05): uploaded again (keys on their own, the rest in new
 *  packs) so a read-only key can pull every file without ever being handed a pack that holds a key. */
async function resealChanges(state, roots) {
	const bad = new Set(Object.entries(state.files).filter(([k, f]) => f.off != null && secretFile(...splitKey(k))).map(([, f]) => String(f.asset)));
	if (!bad.size) return [];
	const out = [];
	for (const [k, f] of Object.entries(state.files)) {
		if (!bad.has(String(f.asset)) || state.conflicts[k]) continue;
		const [root, path] = splitKey(k);
		const r = roots.get(root);
		const abs = r && join(resolveTarget(r.target), path);
		if (abs && statOrNull(abs)?.size === f.size && (await hashFile(abs)) === f.sha) out.push({ root, path, sha: f.sha, size: f.size, mode: f.mode, prev: f.sha, abs });
	}
	return out;
}

/** Upload file bytes: big files one asset each, small files packed into ~64 MB assets (GitHub limits uploads per hour). */
async function uploadAll(need, assets, report, total) {
	// big files: one asset each; small files: packed into ~64 MB assets (few uploads, GitHub rate limits)
	// style samples always get their own object: list_styles hands out a plain signed link to each (no byte range)
	// key files (secrets/*.key, vf-secrets) too: a pack is fetched whole, and read-only (VA) keys must never get a key
	const own = (c) => c.size >= BIG || c.root === "samples" || secretFile(c.root, c.path);
	const big = need.filter(own);
	const small = need.filter((c) => !own(c));
	const groups = [];
	for (const c of small) {
		if (c.size === 0) (assets.set(c.sha, { asset: 0, off: null }), report.uploaded++);
		else if (!groups.length || groups.at(-1).size + c.size > PACK_MAX) groups.push({ size: c.size, items: [c] });
		else (groups.at(-1).size += c.size), groups.at(-1).items.push(c);
	}
	const progress = (n, b) => {
		report.uploaded += n;
		report.bytes += b;
		if (!QUIET) say(`  ${report.uploaded}/${need.length} files (${fmtB(report.bytes)} of ${fmtB(total)})`);
	};
	const upErr = [];
	upErr.push(...(await pool(groups, 3, async (g) => {
		const parts = [];
		const members = [];
		let off = 0;
		for (const c of g.items) {
			const buf = readFileSync(c.abs);
			if (buf.length !== c.size || createHash("sha256").update(buf).digest("hex") !== c.sha) {
				report.errors.push(`${c.root}:${c.path}: file changed while uploading; will retry next push`);
				continue;
			}
			parts.push(buf);
			members.push([c, off]);
			off += buf.length;
		}
		if (!members.length) return;
		const body = Buffer.concat(parts);
		mkdirSync(PACK_DIR, { recursive: true });
		const f = join(PACK_DIR, `up-${randomBytes(6).toString("hex")}`);
		writeFileSync(f, body);
		try {
			const id = await uploadBlob(f, createHash("sha256").update(body).digest("hex"), body.length);
			for (const [c, o] of members) assets.set(c.sha, { asset: id, off: o });
			progress(members.length, body.length);
		} finally {
			rmSync(f, { force: true });
		}
	})).map(([g, e]) => [g.items[0], e]));
	upErr.push(...(await pool(big, 4, async (c) => {
		const id = await uploadBlob(c.abs, c.sha, c.size);
		const st = statOrNull(c.abs);
		if (!st || st.size !== c.size || (await shaOf(c.abs, st)) !== c.sha) throw new Error("file changed while uploading; will retry next push");
		assets.set(c.sha, { asset: id, off: null });
		progress(1, c.size);
	})));
	for (const [c, e] of upErr) report.errors.push(`${c.root}:${c.path}: ${e.message}`);
}

/** Commit changes to the index in chunks; updates state for every change the server accepted. */
async function commitChanges(state, changes, assets, report) {
	const ready = changes.filter((c) => c.sha === null || assets.has(c.sha));
	for (let i = 0; i < ready.length; i += CHUNK) {
		let chunk = ready.slice(i, i + CHUNK).map(({ abs, ...c }) => (c.sha ? { ...c, ...assets.get(c.sha) } : c));
		// The server refuses a whole chunk when any change in it is stale: mark those as conflicts (so they show and stop
		// blocking) and send the rest again. A raced write reports `applied` (everything else went through).
		for (let tries = 0; chunk.length && tries < 3; tries++) {
			const r = await api("POST", "/sync/commit", { changes: chunk });
			if (r.status === 400) throw new Error(`commit rejected: ${r.json.error}`);
			const lost = new Map((r.json.conflicts ?? []).map((x) => [keyOf(x.root, x.path), x.current]));
			const where = new Map((r.json.conflicts ?? []).map((x) => [keyOf(x.root, x.path), x]));
			const applied = r.status === 200 || r.json.applied != null;
			for (const c of chunk) {
				const k = keyOf(c.root, c.path);
				// the server already has exactly this content (our state had missed it): nothing to settle
				if (lost.has(k) && lost.get(k) !== c.sha) (state.conflicts[k] = lost.get(k) ?? "deleted"), report.conflicts.push(`${c.root}:${c.path}`);
				else if (applied || lost.has(k)) {
					const srv = lost.has(k) && where.get(k).asset != null ? where.get(k) : c; // the server's copy of these bytes, when it says
					if (c.sha) state.files[k] = { sha: c.sha, size: c.size, mode: c.mode, asset: srv.asset, off: srv.off ?? null };
					else delete state.files[k];
					report.committed++;
				}
			}
			if (applied || !lost.size) break;
			chunk = chunk.filter((c) => !lost.has(keyOf(c.root, c.path)));
		}
		saveState(state);
	}
}

function summary(state, rep) {
	return { ver: state.ver, conflicts: Object.keys(state.conflicts).map((k) => splitKey(k).join(":")), errors: rep.errors ?? [], git: rep.git ?? rep.pull?.git };
}

// ---------------------------------------------------------------- preferences + docs
async function fetchPrefs(fast = false) {
	// fast: one try with a deadline (true = 4 s for the prompt hook, a number of ms for session start), never retries
	const r = fast
		? await fetch(CFG.api + "/sync/prefs", { headers: { Authorization: `Bearer ${token()}`, "X-VF-Client": CLIENT }, signal: AbortSignal.timeout(fast === true ? 4000 : fast) }).then(async (x) => ({ status: x.status, json: await x.json() }))
		: await api("GET", "/sync/prefs");
	if (r.status !== 200) throw new Error(`prefs: ${r.status}`);
	return r.json.prefs;
}
async function prefsText(prefs, style = null) {
	return formatPrefs(prefs ?? (await fetchPrefs()), style);
}

async function publishDocs() {
	const list = ["PROJECT_INSTRUCTIONS.md", "CONTRACT.md", "KIT_WORKFLOW.md", "ENGINE_FLAT2D.md", "SYNC.md"]
		.filter((f) => existsSync(join(REPO, "docs", f)))
		.map((f) => ({ name: f, body: readFileSync(join(REPO, "docs", f), "utf8") }));
	if (existsSync(join(REPO, "docs", "team-setup.html"))) list.push({ name: "team-setup.html", body: readFileSync(join(REPO, "docs", "team-setup.html"), "utf8") }); // GET /team
	for (const f of ["install.sh", "install.ps1"]) // served at GET /install and /install.ps1
		if (existsSync(join(REPO, "scripts", f))) list.push({ name: f, body: readFileSync(join(REPO, "scripts", f), "utf8") });
	for (const sub of ["styles", "prompts"]) {
		const d = join(REPO, "docs", sub);
		if (existsSync(d)) for (const f of readdirSync(d).filter((x) => x.endsWith(".md"))) list.push({ name: `${sub}/${f}`, body: readFileSync(join(d, f), "utf8") });
	}
	const r = await api("PUT", "/sync/docs", { docs: list, prune: true });
	if (r.status !== 200) throw new Error(`docs publish: ${r.status} ${JSON.stringify(r.json)}`);
	return list.length;
}

// ---------------------------------------------------------------- access keys (owner only: needs the owner's GitHub sign-in)
async function accessCmd(sub, name) {
	if (sub === "list") {
		const r = await api("GET", "/sync/access");
		if (r.status !== 200) throw new Error(r.json.error ?? `access list: ${r.status}`);
		const d = (t) => (t ? new Date(t).toISOString().slice(0, 10) : "-");
		if (!r.json.keys.length) return console.log("no access keys yet: node scripts/vf.mjs access add \"Name\"");
		for (const k of r.json.keys) console.log(`${k.revoked_at ? "removed" : "active "}  ${k.name.padEnd(24)} ${(k.role === "read" ? "read-only" : k.role === "owner" ? "owner" : "member").padEnd(9)}  made ${d(k.created_at)}  last used ${d(k.last_used_at)}`);
		return;
	}
	if (!name || (sub !== "add" && sub !== "remove")) throw new Error('usage: vf access add "Name" [--read-only | --owner] | vf access remove "Name" | vf access list');
	// --read-only: uses every style and renders, but cannot change skills, kits, samples or preferences
	const r = await api("POST", sub === "add" ? "/sync/access" : "/sync/access/revoke", { name, ...(flag("--read-only") ? { role: "read" } : flag("--owner") ? { role: "owner" } : {}) });
	if (r.status !== 200) throw new Error(r.json.error ?? `access ${sub}: ${r.status}`);
	if (sub === "remove") return console.log(`removed ${name}'s access: their key stops working everywhere now`);
	const k = r.json.key;
	// Kept this short on purpose (owner): the installer does everything else (Claude app, tools, sync, checks) and only
	// prints "Done" when setup is complete.
	console.log(`Access for ${name} is ready${r.json.role === "read" ? " (read-only: can make videos, cannot change styles or preferences)" : r.json.role === "owner" ? " (owner: everything the owner can do, including keys, the usage dashboard and retiring preferences)" : ""}. Keep this private: anyone with it gets in (until you run: node scripts/vf.mjs access remove "${name}").

Send ${name} this message:
----------------------------------------------------------------
Video Factory setup
1. Paste this line and press Enter.
   Windows (PowerShell): irm "${CFG.api}/install.ps1?key=${k}" | iex
   Mac (Terminal): curl -fsSL "${CFG.api}/install?key=${k}" | bash
2. Click Yes and sign in to Claude when asked. Wait for "Done".
3. Claude app > Code tab > open the video-factory folder > Trust.
----------------------------------------------------------------
claude.ai too (only if they want it): Settings > Connectors > Add custom connector, URL ${CFG.api}/mcp , key ${k}`);
}

// ---------------------------------------------------------------- shared big assets (models, sound library)
// Large files every machine needs but git should not carry. The owner publishes each once (`vf assets publish <name>`):
// its files go to object storage as footage/<sha256> plus a manifest, and .vf/assets.json (git) names the manifest.
// A machine fetches them (`vf assets get <name>`, and setup) 8 at a time at full speed, every file checked against its
// sha256 and moved into place only when complete; the marker file (e.g. library.json) lands last, so a cut-off fetch
// is resumed, never mistaken for a finished one. Setup falls back to the original sources if this fails.
const ASSETS_F = join(REPO, ".vf", "assets.json");
const ASSET_DIRS = {
	"whisper-model": () => (process.env.WHISPER_MODEL ? dirname(process.env.WHISPER_MODEL) : join(homedir(), ".whisper-models")),
	"sound-library": () => process.env.SOUND_LIB ?? join(homedir(), "AviationSoundLibrary"),
	"voice-models": () => process.env.KOKORO_DIR ?? join(homedir(), ".cache", "kokoro"),
};
const ASSET_MARKER = { "sound-library": "library.json" };
/** One big file as 8 parallel byte ranges written in place (a single stream ran at ~5 MB/s on a CI runner). */
async function rangedGet(url, file, size, parts = 8) {
	const fh = await fsOpen(file, "w");
	try {
		const step = Math.ceil(size / parts);
		await Promise.all(
			Array.from({ length: parts }, async (_, i) => {
				const a = i * step, b = Math.min(size, a + step) - 1;
				if (a > b) return;
				const res = await fetch(url, { headers: { Range: `bytes=${a}-${b}` }, signal: AbortSignal.timeout(30 * 60_000) });
				if (res.status !== 206) throw new Error(`range ${a}-${b}: ${res.status}`);
				let pos = a;
				for await (const chunk of res.body) (await fh.write(chunk, 0, chunk.length, pos), (pos += chunk.length));
				if (pos !== b + 1) throw new Error(`range ${a}-${b} ended at ${pos}`);
			}),
		);
	} finally {
		await fh.close();
	}
}
async function fetchFootage(sha, dest, size = 0) {
	mkdirSync(dirname(dest), { recursive: true });
	const tmp = `${dest}.vf-tmp-${process.pid}`;
	try {
		await retry(async () => {
			const r = await fetch(`${CFG.api}/sync/footage/${sha}`, { headers: { Authorization: `Bearer ${token()}`, "X-VF-Client": CLIENT }, redirect: "manual", signal: AbortSignal.timeout(60_000) });
			if (r.status === 401) throw Object.assign(new Error("the factory refused your access: ask the owner for a new install line"), { noRetry: true });
			if (r.status !== 302) throw new Error(`download link for ${sha}: ${r.status}`);
			const url = r.headers.get("location");
			if (size >= 64_000_000) await rangedGet(url, tmp, size);
			else {
				const body = await fetch(url, { signal: AbortSignal.timeout(30 * 60_000) });
				if (body.status !== 200) throw new Error(`download ${sha}: ${body.status}`);
				await pipeline(Readable.fromWeb(body.body), createWriteStream(tmp));
			}
			if ((await hashFile(tmp)) !== sha) throw new Error(`checksum mismatch for ${dest}`);
		}, "download");
		renameSync(tmp, dest);
	} finally {
		rmSync(tmp, { force: true });
	}
}
async function getAsset(name) {
	const a = readJson(ASSETS_F, {})[name];
	if (!a?.sha || !ASSET_DIRS[name]) throw new Error(`asset ${name} is not published`);
	const base = ASSET_DIRS[name]();
	const mf = join(LOCAL, "assets", `${a.sha}.json`);
	if (!existsSync(mf)) await fetchFootage(a.sha, mf);
	const files = Object.entries(readJson(mf, {}).files ?? {});
	const todo = [];
	for (const [rel, f] of files) if ((await shaOf(diskPath(base, rel))) !== f.sha) todo.push([rel, f]);
	const marker = ASSET_MARKER[name];
	let bytes = 0;
	const fetchAll = async (list) => {
		const errs = await pool(list, PAR, async ([rel, f]) => (await fetchFootage(f.sha, diskPath(base, rel), f.size), (bytes += f.size)));
		if (errs.length) throw new Error(`${errs.length} file(s) of ${name} failed, e.g. ${errs[0][0][0]}: ${errs[0][1].message}`);
	};
	await fetchAll(todo.filter(([rel]) => rel !== marker));
	await fetchAll(todo.filter(([rel]) => rel === marker));
	writeJson(CACHE_F, CACHE);
	return `${name}: ${todo.length} of ${files.length} file(s) fetched (${fmtB(bytes)})`;
}
async function publishAsset(name) {
	if (!ASSET_DIRS[name]) throw new Error(`unknown asset ${name} (known: ${Object.keys(ASSET_DIRS).join(", ")})`);
	const base = realpathSync(ASSET_DIRS[name]());
	const { files } = walk(base, excluder({}));
	const out = {};
	let bytes = 0, done = 0;
	const errs = await pool([...files], PAR, async ([rel, abs]) => {
		if (rel.split("/").some((s) => WIN_BAD.test(s))) return void warn(`skipped (Windows cannot hold the name): ${rel}`);
		const sha = await shaOf(abs);
		await uploadFootage(abs, sha);
		out[rel] = { sha, size: statSync(abs).size };
		bytes += out[rel].size;
		if (++done % 200 === 0) say(`  ${done}/${files.size}`);
	});
	if (errs.length) throw new Error(`${errs.length} upload(s) failed (run again to resume): ${errs[0][1].message}${errs[0][1].cause ? ` (${errs[0][1].cause.code ?? ""} ${errs[0][1].cause.message ?? errs[0][1].cause})` : ""}`);
	if (ASSET_MARKER[name] && !out[ASSET_MARKER[name]]) throw new Error(`${name} has no ${ASSET_MARKER[name]}: not a finished copy`);
	const mf = join(LOCAL, "assets", `publish-${name}.json`);
	mkdirSync(dirname(mf), { recursive: true });
	writeFileSync(mf, JSON.stringify({ v: 1, name, files: out }));
	const sha = await hashFile(mf);
	await uploadFootage(mf, sha);
	// never let the footage cleanup take a shared asset (it did once: new machines fell back to slow sources)
	const keep = await api("POST", "/sync/footage-keep", { label: name, shas: [sha, ...Object.values(out).map((f) => f.sha)] });
	if (keep.status !== 200) throw new Error(`could not mark ${name} as kept: ${keep.json.error ?? keep.status}`);
	const all = readJson(ASSETS_F, {});
	all[name] = { sha, files: Object.keys(out).length, bytes };
	writeFileSync(ASSETS_F, JSON.stringify(all, null, 1) + "\n");
	writeJson(CACHE_F, CACHE);
	return `${name}: ${Object.keys(out).length} file(s), ${fmtB(bytes)}, manifest ${sha.slice(0, 12)}; commit .vf/assets.json`;
}

// ---------------------------------------------------------------- setup (new machine / new account)
// Never hangs (every step has a timeout), never stops halfway (each step's failure is collected), safe to re-run
// (finished work is skipped), and ends with "setup complete" or a "still to fix" list (exit code 1).
// Windows: npm/npx are .cmd shims, which Node only starts through a shell (cmd.exe). Their args here are plain
// words (paths go in cwd/env), so they need no quoting; refuse anything that would.
function exec(cmd, args, o = {}) {
	if (!WIN || (cmd !== "npm" && cmd !== "npx")) return execFileSync(cmd, args, { windowsHide: true, ...o });
	if (args.some((a) => /[\s"&|<>^%]/.test(a))) throw new Error(`${cmd}: argument needs shell quoting: ${args.join(" ")}`);
	return execSync([cmd, ...args].join(" "), { windowsHide: true, ...o });
}
// python3 on macOS; on Windows the py launcher (python3.exe there is usually the Microsoft Store stub)
let PY;
// Windows: python3 first (the installer points it at a working 3.12, uv's standalone one when the Windows installer failed)
const python = () => (PY ??= WIN ? (have("python3", ["--version"]) ? ["python3"] : have("py", ["-3", "--version"]) ? ["py", "-3"] : ["python"]) : ["python3"]);
function have(cmd, args = ["--version"]) {
	try {
		exec(cmd, args, { stdio: "ignore", timeout: 30_000, killSignal: "SIGKILL" });
		return true;
	} catch {
		return false;
	}
}
const run = (cmd, args, o = {}) => exec(cmd, args, { stdio: QUIET ? "ignore" : ["ignore", "inherit", "inherit"], killSignal: "SIGKILL", ...o });
/** Run a command without blocking Node (other setup work and downloads go on meanwhile); after `ms`, kill it and everything
 *  it started (Windows: taskkill /T; elsewhere: its process group). capture: resolve with its stdout. shell: for npm's
 *  .cmd shim on Windows (arguments must be plain words). */
function runKillable(cmd, args, { cwd, ms = 900_000, env, shell = false, capture = false } = {}) {
	return new Promise((res, rej) => {
		if (shell && args.some((a) => /[\s"&|<>^%]/.test(a))) return rej(new Error(`${cmd}: argument needs shell quoting: ${args.join(" ")}`));
		const pipe = capture || QUIET;
		// with shell (npm's .cmd shim on Windows) pass one command line: Node 24+ warns about shell + an argument list
		const p = spawn(shell ? [cmd, ...args].join(" ") : cmd, shell ? [] : args, { cwd, env, shell, stdio: pipe ? ["ignore", "pipe", "pipe"] : ["ignore", "inherit", "inherit"], windowsHide: true, detached: !WIN });
		let out = "", err = "";
		p.stdout?.on("data", (d) => (out += d));
		p.stderr?.on("data", (d) => (err = (err + d).slice(-4000)));
		const t = setTimeout(() => {
			try {
				if (WIN) execFileSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
				else process.kill(-p.pid, "SIGKILL");
			} catch {}
		}, ms);
		p.on("error", (e) => (clearTimeout(t), rej(e)));
		p.on("close", (code, sig) => {
			clearTimeout(t);
			if (code === 0) return res(out);
			const why = sig || code === null ? `stopped after ${Math.round(ms / 60_000)} min` : `exit ${code}`;
			rej(Object.assign(new Error(`${why}${err.trim() ? `: ${err.trim().split("\n").at(-1).slice(0, 300)}` : ""}`), { stdout: out }));
		});
	});
}
// node_modules is current when npm's own record of the install is newer than the lockfile (catches half-done installs).
function depsCurrent(dir) {
	const rec = join(dir, "node_modules", ".package-lock.json");
	return existsSync(rec) && statSync(rec).mtimeMs >= statSync(join(dir, "package-lock.json")).mtimeMs;
}
// Big per-machine downloads the skills need (public and large, so not synced). Resumes a partial download.
function fetchTo(url, dest, minBytes) {
	if (existsSync(dest) && statSync(dest).size >= minBytes) return;
	mkdirSync(dirname(dest), { recursive: true });
	say(`  downloading ${url.split("/").at(-1)}...`);
	try {
		run("curl", ["-fL", "-C", "-", "--retry", "3", "--connect-timeout", "30", "--speed-limit", "10000", "--speed-time", "60", "-o", `${dest}.part`, url]);
	} catch (e) {
		if (e.status === 22 || e.status === 33) rmSync(`${dest}.part`, { force: true }); // HTTP error / can't resume: start over next time
		throw e;
	}
	if (statSync(`${dest}.part`).size < minBytes) throw new Error(`${url}: download too small`);
	renameSync(`${dest}.part`, dest);
}
// Registers the factory's MCP connector for every Claude Code session of this user (sign-in happens on first use).
// Claude Code sessions outside this folder (video job folders) get no project hooks, so setup adds two user-level ones
// that call a small shim in ~/.video-factory: download skill updates when a session starts, upload skill edits after
// each turn. The shim does nothing inside this project (its own hooks run there) or when the project is not reachable
// (drive unplugged), so other projects see no output and no delay.
const USER_HOOK = `// Video Factory: sync for Claude Code sessions outside the project folder. Written by \`vf setup\` (scripts/vf.mjs).
import { existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
let repo = "";
try { repo = readFileSync(join(homedir(), ".video-factory", "repo"), "utf8").trim(); } catch {}
const vf = join(repo, "scripts", "vf.mjs");
const norm = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
const here = norm(resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd()));
if (repo && existsSync(vf) && here !== norm(repo) && !here.startsWith(norm(repo) + sep))
	spawn(process.execPath, [vf, "hook", { stop: "stop", prompt: "bg-pull-files" }[process.argv[2]] ?? "bg-pull"], { detached: true, stdio: "ignore", cwd: repo, windowsHide: true }).unref();
`;
const userSettingsFile = () => join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "settings.json");
/** Machines set up before these hooks existed (or after the repo moved) get them at the next session start, unasked. */
function userHooksCurrent() {
	try {
		const dir = join(homedir(), ".video-factory");
		return readFileSync(join(dir, "hook.mjs"), "utf8") === USER_HOOK && readFileSync(join(dir, "repo"), "utf8") === MAIN && readFileSync(userSettingsFile(), "utf8").includes('video-factory/hook.mjs\\" prompt');
	} catch {
		return false;
	}
}
function userHooks() {
	const dir = join(homedir(), ".video-factory");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "repo"), MAIN);
	const shim = join(dir, "hook.mjs");
	writeFileSync(shim, USER_HOOK);
	const f = userSettingsFile();
	let s = {};
	if (existsSync(f)) s = JSON.parse(readFileSync(f, "utf8")); // unreadable settings: fail this step, never overwrite them
	s.hooks ??= {};
	for (const [event, arg] of [["SessionStart", "session-start"], ["UserPromptSubmit", "prompt"], ["Stop", "stop"]]) {
		const keep = (s.hooks[event] ?? []).filter((g) => !JSON.stringify(g).includes(".video-factory/hook.mjs") && !JSON.stringify(g).includes(".video-factory\\\\hook.mjs"));
		s.hooks[event] = [...keep, { hooks: [{ type: "command", command: `node "${shim.split(sep).join("/")}" ${arg}`, timeout: 10 }] }];
	}
	mkdirSync(dirname(f), { recursive: true });
	writeFileSync(`${f}.tmp-${process.pid}`, JSON.stringify(s, null, 2) + "\n");
	renameSync(`${f}.tmp-${process.pid}`, f);
	return "added (skills stay in sync in video job folders too)";
}
function connectMcp() {
	const claude = [join(homedir(), ".local", "bin", WIN ? "claude.exe" : "claude"), "claude"].find((c) => have(c));
	if (!claude) throw new Error(`claude command not found (install: ${WIN ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash"})`);
	const key = accessKey(); // team member: the key goes in as a header, so Claude needs no separate sign-in
	if (have(claude, ["mcp", "get", "video-factory"])) {
		// a replaced key (owner ran `access add` again) must reach the connector too, or it keeps sending the dead one
		const cur = readJson(join(homedir(), ".claude.json"), {}).mcpServers?.["video-factory"]?.headers?.Authorization;
		if (!key || cur === `Bearer ${key}`) return "already added";
		try {
			run(claude, ["mcp", "remove", "--scope", "user", "video-factory"], { stdio: "ignore", timeout: 60_000 });
		} catch {}
	}
	run(claude, ["mcp", "add", "--transport", "http", "--scope", "user", "video-factory", `${CFG.api}/mcp`, ...(key ? ["--header", `Authorization: Bearer ${key}`] : [])], { stdio: "ignore", timeout: 60_000 });
	return key ? "added (signed in with your access key)" : "added (Claude asks you to sign in with GitHub the first time it uses it; type /mcp if needed)";
}
// The factory's RunPod key syncs as secrets/runpod.key (root vf-secrets, git-ignored, owner 2026-12-04); renders use
// the Worker's own copy (secret RUNPOD_API_KEY), this one is for runpodctl and scripts on this machine.
function installRunpodKey() {
	const src = join(REPO, "secrets", "runpod.key");
	if (!existsSync(src)) return "not synced yet (secrets/runpod.key missing)";
	const key = readFileSync(src, "utf8").trim();
	const dir = join(homedir(), ".runpod"), cfg = join(dir, "config.toml");
	const want = `apikey = '${key}'\napiurl = 'https://api.runpod.io/graphql'\n`;
	if (existsSync(cfg) && readFileSync(cfg, "utf8") === want) return "up to date (~/.runpod/config.toml)";
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	writeFileSync(cfg, want, { mode: 0o600 });
	return "installed (~/.runpod/config.toml)";
}

async function setup(state, release = () => {}) {
	const bad = [];
	const step = async (what, fn) => {
		try {
			return await fn();
		} catch (e) {
			const msg = `${what}: ${String(e.message ?? e).split("\n")[0]}`;
			warn(`  FAILED ${msg}`);
			bad.push(msg);
		}
	};
	const [maj, min] = process.versions.node.split(".").map(Number);
	const noSync = flag("--no-sync"); // CI: no Write token, so no pull; everything else still runs
	const signedIn = noSync || !!accessKey() || have("gh", ["auth", "token"]);
	const [py, ...pyArgs] = python();
	const checks = [
		["node 22.18 or newer", maj > 22 || (maj === 22 && min >= 18)],
		["git", have("git")],
		[accessKey() ? "access key" : "GitHub sign-in (gh auth login)", signedIn],
		["ffmpeg", have("ffmpeg", ["-version"])],
		["yt-dlp", have("yt-dlp")],
		[WIN ? "python (py -3)" : "python3", have(py, [...pyArgs, "--version"])],
	];
	for (const [n, ok] of checks) {
		say(`${ok ? "ok     " : "MISSING"}  ${n}`);
		if (!ok) bad.push(`missing: ${n}`);
	}
	if (!signedIn) return finishSetup(bad);

	say(noSync ? "\nsync skipped (--no-sync)" : "\nsyncing files (skills + style kits)...");
	const rep = noSync ? null : await step("sync", () => pull(state));
	release(); // the rest (npm, browsers, models) can take long: let sessions sync meanwhile
	if (rep) {
		say(`  ${rep.git}; ${rep.downloaded} file(s) downloaded (${fmtB(rep.bytes)})${rep.replaced ? `; ${rep.replaced} outdated local file(s) replaced (old copies in .vf/local/replaced)` : ""}`);
		for (const e of rep.errors) bad.push(`sync: ${e}`);
		// a real conflict (the same file changed here and on another machine) never stops setup: the local file is kept,
		// the other copy is parked, and the next Claude session resolves it (the session-start context lists it)
		if (rep.conflicts?.length) say(`  ${rep.conflicts.length} file(s) changed both here and elsewhere: kept this machine's copy; Claude settles them in the next session`);
	}

	await step("RunPod key", () => say(`  RunPod key: ${installRunpodKey()}`));

	const skills = state.roots.filter((r) => r.target.startsWith("~/.claude/skills/")).map((r) => resolveTarget(r.target));
	const names = new Set(skills.map((s) => s.split(sep).at(-1)));
	say(`\nskills synced: ${[...names].join(", ") || "(none)"}`);

	// Everything below overlaps: npm installs (3 at a time), the render browser, the big downloads (network) and the
	// paper-style voice venv run at once, and none of it blocks Node, so a download never waits for an install.
	say("\ninstalling dependencies, render browser and models (all at once)...");
	const t0 = Date.now();
	const secs = () => `${Math.round((Date.now() - t0) / 1000)} s`;
	const npm = (d) =>
		step(`npm ci ${d}`, async () => {
			await runKillable("npm", ["ci", "--no-audit", "--no-fund", ...(d.endsWith("control-plane") ? ["--legacy-peer-deps"] : [])], { cwd: d, shell: WIN, capture: true });
			say(`  packages ready: ${d} (${secs()})`);
		});
	const renderer = join(REPO, "renderer"), cp = join(REPO, "control-plane");
	const npmDirs = depsCurrent(cp) ? [] : [cp];
	for (const root of state.roots) {
		const base = resolveTarget(root.target);
		if (!existsSync(base)) continue;
		// style/ holds reference material (approved-look code is copied into runs without its packages): nothing to install
		for (const rel of walk(base, excluder(root)).files.keys())
			if (rel.endsWith("package-lock.json") && !/(^|\/)style\//.test(rel) && !depsCurrent(join(base, dirname(rel)))) npmDirs.push(join(base, dirname(rel)));
	}
	// Playwright's unzip can stall (seen on a fresh Windows PC: forever at "100%"). Its CLI runs with node itself (through
	// npx/cmd.exe a timeout kills only the shell), the whole process tree is killed after 3 min (a normal unzip takes
	// under one), one retry. Optional: renders run on RunPod, and a local fallback render uses Google Chrome without it.
	const renderBrowser = async () => {
		for (let i = 1; i <= 2; i++)
			try {
				await runKillable(process.execPath, [join(renderer, "node_modules", "playwright", "cli.js"), "install", "chromium-headless-shell"], { cwd: renderer, ms: 180_000, capture: true });
				return say(`  render browser ready (${secs()})`);
			} catch (e) {
				warn(`  render browser try ${i}: ${e.message}`);
			}
		say("  render browser skipped: local fallback renders will use Google Chrome; setup tries again next time");
	};
	const models = async () => {
		// Published copies first, all at once (about a minute); the original sources stay the fallback below.
		const model = process.env.WHISPER_MODEL ?? join(homedir(), ".whisper-models", "ggml-large-v3-turbo.bin");
		const lib = process.env.SOUND_LIB ?? join(homedir(), "AviationSoundLibrary");
		const kok = process.env.KOKORO_DIR ?? join(homedir(), ".cache", "kokoro");
		const wanted = [
			names.size && !existsSync(model) && "whisper-model",
			names.has("aviation") && !existsSync(join(lib, "library.json")) && "sound-library",
			names.has("paper-style") && !(existsSync(join(kok, "kokoro-v1.0.onnx")) && existsSync(join(kok, "voices-v1.0.bin"))) && "voice-models",
		].filter((n) => n && readJson(ASSETS_F, {})[n]);
		for (const r of await Promise.allSettled(wanted.map((n) => getAsset(n))))
			say(r.status === "fulfilled" ? `  ${r.value} (${secs()})` : `  (published copy failed, using the original source: ${r.reason.message})`);
		if (names.size) await step("whisper model", () => fetchTo("https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin", model, 1_000_000_000));
		// the shared sound library (aviation's fetcher; fathom mixes from it too)
		const fetchLib = skills.find((s) => s.endsWith(`${sep}aviation`));
		if (fetchLib && !existsSync(join(lib, "library.json")))
			await step("sound library", () => runKillable(py, [...pyArgs, join(fetchLib, "scripts", "sound", "fetch_library.py")], { ms: 1_800_000 }));
		// atrium adds trains, crowds, footsteps, doors and room tone to the same library
		const atrium = skills.find((s) => s.endsWith(`${sep}atrium`));
		if (fetchLib && atrium && !existsSync(join(lib, "sfx", "train")))
			await step("atrium effects", () => runKillable(py, [...pyArgs, join(atrium, "scripts", "fetch_sfx.py")], { ms: 900_000 }));
		const paper = skills.find((s) => s.endsWith(`${sep}paper-style`));
		if (paper) {
			const rel = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0";
			await step("voice model", () => fetchTo(`${rel}/kokoro-v1.0.onnx`, join(kok, "kokoro-v1.0.onnx"), 300_000_000));
			await step("voice list", () => fetchTo(`${rel}/voices-v1.0.bin`, join(kok, "voices-v1.0.bin"), 20_000_000));
		}
	};
	const paperVenv = async () => {
		const paper = skills.find((s) => s.endsWith(`${sep}paper-style`));
		const venv = paper && join(paper, "audio", ".venv");
		if (!paper || have(join(venv, WIN ? "Scripts/python.exe" : "bin/python"), ["-c", "import kokoro_onnx, soundfile"])) return;
		await step("paper-style audio venv", async () => {
			await runKillable("uv", ["venv", "--allow-existing", "--python", "3.12", venv], { ms: 300_000, capture: true });
			await runKillable("uv", ["pip", "install", "kokoro-onnx", "soundfile"], { env: { ...process.env, VIRTUAL_ENV: venv }, capture: true });
			say(`  paper-style audio venv ready (${secs()})`);
		});
	};
	await Promise.all([
		(async () => (depsCurrent(renderer) || (await npm(renderer)), await step("render browser (playwright)", renderBrowser)))(),
		pool(npmDirs, 3, npm),
		flag("--no-models") ? null : models(),
		flag("--no-models") ? null : paperVenv(),
	]);
	// skills whose scripts/ use the engine's packages (oversimplified, toyautopsy) share them through a link (not synced)
	for (const s of skills) {
		const nm = join(s, "engine", "node_modules"), link = join(s, "scripts", "node_modules");
		if (existsSync(nm) && existsSync(join(s, "scripts")) && !existsSync(link)) await step(`link ${s.split(sep).at(-1)}/scripts/node_modules`, () => symlinkSync(nm, link, WIN ? "junction" : "dir"));
	}
	say(`  all installed (${secs()})`);

	say("\nchecking each skill...");
	const seen = new Set();
	const checked = skills.filter((s) => existsSync(join(s, "scripts", "check_setup.py")));
	const outs = await Promise.all(checked.map((s) => runKillable(py, [...pyArgs, join(s, "scripts", "check_setup.py")], { ms: 120_000, capture: true }).catch((e) => e.stdout ?? "")));
	checked.forEach((s, i) => {
		const name = s.split(sep).at(-1);
		const out = outs[i];
		if (!/ALL GOOD|to fix:/.test(out)) return void bad.push(`${name}: its setup check did not run (${[py, ...pyArgs].join(" ")} ${join(s, "scripts", "check_setup.py")})`);
		const left = out.split("\n").filter((l) => l.startsWith("MISSING")).map((l) => l.replace(/^MISSING\s+/, ""));
		say(`  ${name}: ${left.length ? `${left.length} missing` : "all good"}`);
		for (const l of left) {
			// CI (VF_CI=1, set only by our workflows) has no browser, so the installer skips the Claude sign-in there.
			if (process.env.VF_CI && /^claude sign-in/i.test(l)) { say(`  ${name}: ${l.split("  ")[0]} skipped in CI`); continue; }
			if (!seen.has(l)) seen.add(l), bad.push(`${name}: ${l}`);
		}
	});

	const uh = await step("Claude Code hooks for job folders", userHooks);
	if (uh) say(`\njob-folder sync: ${uh}`);
	const mcp = await step("Claude Code connector", connectMcp);
	if (mcp) say(`\nconnector for Claude Code: ${mcp}`);
	const live = await fetchPrefs().catch(() => null);
	say(live ? `\nlive owner preferences: ${live.length} (every Claude session here shows them; list: node scripts/vf.mjs prefs)` : "\nlive owner preferences: could not load (node scripts/vf.mjs prefs)");
	// The RunPod path, once per machine (~1 cent, under 2 min), so nobody has to ask for "stage check" by hand.
	const podOk = join(homedir(), ".video-factory", "runpod-ok");
	if (!bad.length && !process.env.VF_CI && !existsSync(podOk))
		await step("RunPod check (node scripts/vf.mjs stage check)", async () => {
			say("\nRunPod check: one small pod job, about 1 cent, under 2 minutes...");
			const out = execFileSync(process.execPath, [fileURLToPath(import.meta.url), "stage", "check"], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 10 * 60_000 });
			if (!out.includes("RunPod path OK")) throw new Error(out.trim().split("\n").pop() || "no answer from the pod");
			writeFileSync(podOk, new Date().toISOString());
			say("RunPod path OK from this machine.");
		});
	writeJson(LAST_F, { at: Date.now(), kind: "setup", ...(rep ? summary(state, rep) : {}), bad });
	return finishSetup(bad);
}
function finishSetup(bad) {
	if (!bad.length) return console.log("\nsetup complete: everything checks out");
	console.log(`\nstill to fix:\n${bad.map((b) => `  - ${b}`).join("\n")}\nFix these (or ask Claude to), then run setup again: it only redoes what is missing.`);
	process.exitCode = 1;
}

// ---------------------------------------------------------------- hooks (Claude Code: .claude/settings.json)
function spawnSelf(args) {
	const out = openSync(LOG_F, "a");
	const p = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], { detached: true, stdio: ["ignore", out, out], cwd: REPO, windowsHide: true });
	p.unref();
	return p.pid;
}
async function hookSessionStart() {
	// Never block or fail the session: pull in the background, wait up to 40 s, then print the live context.
	// Always pull: if a push is still running, the pull waits for it (up to 2 min) instead of being skipped.
	let note = "";
	if (!userHooksCurrent())
		try {
			userHooks();
		} catch {} // unreadable settings: left alone; `vf setup` reports it
	const pid = spawnSelf(["pull", "--quiet", "--log"]);
	const until = Date.now() + 30_000; // + at most 15 s for prefs below: inside the hook's 60 s limit even on a hung network
	for (;;) {
		let alive = false;
		try {
			alive = process.kill(pid, 0);
		} catch {}
		if (!alive) break;
		if (Date.now() > until) {
			note = " (still syncing in the background; skills/kits may update during this session)";
			break;
		}
		await sleep(500);
	}
	const last = readJson(LAST_F, {});
	const lines = [`[Video Factory sync] ${last.git ?? ""}; files at version ${last.ver ?? "?"}${note}.`];
	const nc = last.conflicts?.length ?? 0;
	if (nc)
		lines.push(
			`SYNC CONFLICTS (${nc}; both sides changed these; run \`node scripts/vf.mjs resolve <root:path> --keep local|remote\`, or \`resolve --all --keep ...\`): ` +
				last.conflicts.slice(0, 10).join(", ") + (nc > 10 ? `, and ${nc - 10} more (node scripts/vf.mjs status)` : ""),
		);
	writeKieProxy(); // every machine: skills send Kie calls through the factory (logged for the cost dashboard)
	if (accessKey())
		try { // the key's role, for hookStop (read-only keys never push) and this line
			const info = await api("GET", "/sync/info");
			if (info.status === 200) writeJson(join(LOCAL, "role.json"), { role: info.json.role ?? "member" });
			if (info.json?.role === "read") lines.push("This machine has a READ-ONLY (VA) access key: make videos with every style, but changes to skills, kits and preferences stay on this machine (ask the owner to change a style). API keys are not on this machine by design: the style scripts use Kie.ai through the factory (~/.video-factory/kie.json), which logs every call. Every video started here is logged for the owner: always pass a real title and brief (acquire_gpu brief, `vf stage --title ... --brief ...`).");
		} catch {}
	if (accessKey())
		lines.push("This machine uses a team access key: it cannot push to git. Do not commit to the repo here; share new styles as skills (they sync by themselves) and preferences with `vf pref add`.");
	if (last.errors?.length) lines.push(`Sync errors (${last.errors.length}; details: node scripts/vf.mjs status): ${last.errors.slice(0, 3).map((e) => e.slice(0, 160)).join("; ")}`);
	try {
		const prefs = await fetchPrefs(15_000);
		rememberPrefs(hookSessionId(), prefs);
		lines.push(
			"Owner preferences (LIVE, shared by every Claude account; they override older notes). Save new lasting ones with " +
				'`node scripts/vf.mjs pref add <global|style-id> "<rule>"`, never in local memory:\n' +
				prefsSessionText(prefs),
		);
	} catch (e) {
		lines.push(`(could not load live preferences: ${e.message})`);
	}
	console.log(lines.join("\n"));
}
// Preferences saved from any account reach sessions that are already open: each prompt compares the live list with what
// this session was shown and prints only what changed (one 4 s request; silent if offline or unchanged).
const SEEN_D = join(LOCAL, "prefs-seen");
function hookSessionId() {
	try {
		const id = JSON.parse(process.stdin.isTTY ? "{}" : readFileSync(0, "utf8")).session_id ?? "";
		return /^[\w-]{1,100}$/.test(id) ? id : "";
	} catch {
		return "";
	}
}
function rememberPrefs(sid, prefs) {
	if (!sid) return;
	mkdirSync(SEEN_D, { recursive: true });
	writeJson(join(SEEN_D, `${sid}.json`), prefs.map((p) => p.id));
	for (const f of readdirSync(SEEN_D)) if (Date.now() - (statOrNull(join(SEEN_D, f))?.mtimeMs ?? Date.now()) > 14 * 86400_000) rmSync(join(SEEN_D, f), { force: true });
}
/** Open sessions get other machines' skill/kit edits too: a background, files-only pull (git stays as the session
 *  started, so code never shifts under it) at most once a minute. A local copy that differs is kept as a conflict,
 *  never overwritten, so a skill being edited here is safe. */
function bgPull() {
	const f = join(REPO, ".vf", "local", "bg-pull-at");
	try {
		if (Date.now() - statSync(f).mtimeMs < 60_000) return;
	} catch {}
	mkdirSync(dirname(f), { recursive: true });
	writeFileSync(f, "");
	spawnSelf(["pull", "--quiet", "--log", "--files-only"]);
}
async function hookPrompt() {
	bgPull();
	const sid = hookSessionId();
	if (!sid) return;
	let prefs;
	try {
		prefs = await fetchPrefs(true);
	} catch {
		return;
	}
	const seen = readJson(join(SEEN_D, `${sid}.json`), null);
	rememberPrefs(sid, prefs);
	if (!seen) return; // a session from before this hook: start tracking now
	const live = new Set(prefs.map((p) => p.id));
	const added = prefs.filter((p) => !seen.includes(p.id));
	const gone = seen.filter((id) => !live.has(id));
	if (!added.length && !gone.length) return;
	console.log(
		"[Video Factory] Owner preferences changed since this session started (live from another account; follow them now):" +
			added.map((p) => `\n  new #${p.id} (${p.scope}) ${p.text}`).join("") +
			(gone.length ? `\n  retired, no longer apply: ${gone.map((id) => `#${id}`).join(", ")}` : ""),
	);
}

// Every turn's edits get pushed: at most one push runs and one more waits behind it for the lock. The waiting one walks
// the folders only once it holds the lock, so it carries every edit made meanwhile; further Stops see it queued and
// add nothing. (The old "at most every 90 s, skip while busy" rule left a session's last edits unpushed.)
function hookStop() {
	if (readJson(join(LOCAL, "role.json"), {}).role === "read") return; // read-only key: nothing to share, never push
	let queued = false;
	try {
		queued = process.kill(Number(readFileSync(QUEUE_F, "utf8")), 0);
	} catch {}
	if (!queued) spawnSelf(["push", "--quiet", "--log", "--auto"]);
}

// ---------------------------------------------------------------- style samples (synced root "samples" -> samples/)
/** `vf samples`: a local page with every style's ~90 s sample (samples/<style>.mp4, synced to every machine), opened
 *  in the browser, so a new user can watch them all and pick a style. Lists the styles that have no sample yet. */
// vf usage [--days 30] [--by key:<name>]   owner only: every video each person started (when, title, brief, style,
// cost) and their Kie.ai generations by project; --by lists that person's generations one by one with the prompt.
async function usageCmd() {
	const by = opt("--by");
	const r = await api("GET", `/sync/usage?days=${Number(opt("--days", 30))}${by ? `&by=${encodeURIComponent(by)}` : ""}`);
	if (r.status !== 200) throw new Error(r.json.error ?? `usage: ${r.status}`);
	const t = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
	const who = new Map();
	const of = (n) => who.get(n) ?? who.set(n, { jobs: [], kie: [] }).get(n);
	for (const j of r.json.jobs) of(j.created_by ?? "(not recorded, before 2026-12-05)").jobs.push(j);
	for (const k of r.json.kie) of(k.by).kie.push(k);
	console.log(`since ${t(r.json.since)} UTC`);
	for (const [name, x] of who) {
		const cost = x.jobs.reduce((a, j) => a + (j.cost_usd ?? 0), 0);
		console.log(`\n== ${name}: ${x.jobs.length} job(s), $${cost.toFixed(2)} GPU, ${x.kie.reduce((a, k) => a + k.calls, 0)} Kie generation(s)`);
		for (const j of x.jobs) console.log(`  ${t(j.created_at)}  ${j.style.padEnd(8)} ${j.state.padEnd(9)} $${(j.cost_usd ?? 0).toFixed(2)}  ${j.title}${j.brief ? `\n      ${j.brief}` : ""}`);
		for (const k of x.kie) console.log(`  kie ${String(k.calls).padStart(4)} x ${k.model ?? "?"}  ${k.project ?? "(no project)"}  ${t(k.first_at)} .. ${t(k.last_at)}`);
	}
	for (const c of r.json.calls ?? []) console.log(`  ${t(c.at)}  ${c.model ?? c.path}  ${c.project ?? ""}  ${c.prompt ?? ""}`.slice(0, 300));
}

// vf timer start <job folder> [--title "..."] [--at <time>] [--force]   marks when a video was started: when the owner
// asked in this Claude session (any key; the earliest mark wins; a folder holding another video's timer is refused).
// vf timers [--days 30] [--by <name>] [--all]   owner only: every video, who made it, when it started and finished, how long it took.
/** When the owner asked for the video, from this Claude Code session's transcript
 *  (~/.claude/projects/<dir>/<CLAUDE_CODE_SESSION_ID>.jsonl). See requestTimeFrom. */
function requestTime() {
	const sid = process.env.CLAUDE_CODE_SESSION_ID;
	const root = join(homedir(), ".claude", "projects");
	if (!sid || !existsSync(root)) return null;
	const file = readdirSync(root).map((d) => join(root, d, `${sid}.jsonl`)).find((p) => existsSync(p));
	if (!file) return null;
	return requestTimeFrom(readFileSync(file, "utf8"));
}

/** A message that hands over the voiceover or the talking-head take: an audio/video file, a Drive link, an attachment. */
export const TAKE_MSG = /\.(mp3|wav|m4a|aac|flac|ogg|opus|mp4|mov|m4v|mkv|webm)\b|drive\.google\.com\/|dropbox\.com\/|we\.tl\/|wetransfer\.com\//i;

/**
 * From a session transcript (jsonl text): the time of the owner's message since the session's previous `vf timer start`
 * that carries the voiceover or take (TAKE_MSG, or a non-text attachment), else the first message the owner typed since
 * then (later follow-ups and answers don't move it), else the one the previous start claimed. Notices, command output and
 * tool answers are not the owner typing. The VO anchor keeps unrelated work earlier in the chat off the video's clock
 * (doomsday-1211 started 13-15 min early, 05-workflow-2h item 12).
 */
export function requestTimeFrom(jsonl) {
	const START = /(^|[;&|(]\s*)(node\s+\S*vf\.mjs|\S*\/vf|vf)\s+timer\s+start\b/m;
	let cur = null, take = null, used = null; // cur/take: first owner message / first VO message not yet claimed by a timer start
	for (const line of String(jsonl).split("\n")) {
		if (!line.includes('"type":"user"') && !line.includes("timer start")) continue;
		let d;
		try {
			d = JSON.parse(line);
		} catch {
			continue;
		}
		if (d.isSidechain) continue;
		const c = d.message?.content;
		if (d.type === "assistant") {
			if (Array.isArray(c) && c.some((x) => x.type === "tool_use" && START.test(String(x.input?.command ?? ""))) && (take ?? cur) != null) (used = take ?? cur), (cur = take = null);
			continue;
		}
		if (d.type !== "user" || d.isMeta || d.toolUseResult) continue;
		if (Array.isArray(c) && c.some((x) => x.type === "tool_result")) continue;
		const text = typeof c === "string" ? c : Array.isArray(c) ? c.filter((x) => x.type === "text").map((x) => x.text).join(" ") : null;
		const attached = Array.isArray(c) && c.some((x) => !["text", "image"].includes(x.type));
		if (text == null || /^\s*<(task-notification|bash-|local-command|side-sessions|ci-monitor|command-)|^\s*Caveat:/.test(text)) continue;
		const t = Date.parse(d.timestamp);
		if (!Number.isFinite(t)) continue;
		if (cur == null) cur = t;
		if (take == null && (attached || TAKE_MSG.test(text))) take = t;
	}
	return take ?? cur ?? used;
}

// Video timers' heartbeat: `vf timer start` leaves .vf/local/beats/<session>; the PostToolUse hook then tells the factory
// this session is working on its video, at most every 2 min, so a video stopped mid-way stops counting as running.
const BEAT_D = join(LOCAL, "beats");
async function hookBeat() {
	const sid = hookSessionId();
	const f = sid && join(BEAT_D, sid);
	if (!f || !existsSync(f) || Date.now() - statSync(f).mtimeMs < 120_000) return;
	writeFileSync(f, "");
	await fetch(CFG.api + "/sync/video-beat", { method: "POST", headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json", "X-VF-Client": CLIENT }, body: JSON.stringify({ session: sid }), signal: AbortSignal.timeout(4000) }).catch(() => {});
}

async function timerCmd(sub) {
	if (sub === "start") {
		const folder = argv.slice(2).find((a) => !a.startsWith("--") && a !== opt("--title") && a !== opt("--at") && a !== opt("--session"));
		if (!folder) throw new Error('usage: vf timer start <job folder> [--title "Video title"] [--at <ISO time the owner asked>] [--force]');
		const at = opt("--at") ? Date.parse(opt("--at")) : requestTime();
		const SID = opt("--session") ?? process.env.CLAUDE_CODE_SESSION_ID;
		if (opt("--at") && !Number.isFinite(at)) throw new Error(`--at: not a time: ${opt("--at")}`);
		const r = await api("POST", "/sync/video-start", { folder: resolve(folder), ...(opt("--title") ? { title: opt("--title") } : {}), ...(at ? { at } : {}), ...(flag("--force") ? { force: true } : {}), ...(SID ? { session: SID } : {}) });
		if (r.status !== 200) throw new Error(r.json.error ?? `timer: ${r.status}`);
		if (SID) mkdirSync(BEAT_D, { recursive: true }), writeFileSync(join(BEAT_D, SID), "");
		return console.log(`timer for ${r.json.folder}${r.json.title ? ` ("${r.json.title}")` : ""} started ${new Date(r.json.at).toLocaleString()}${at ? (opt("--at") ? " (given)" : " (when the owner asked, from this session)") : " (now: no Claude session transcript found)"}`);
	}
	const r = await api("GET", `/sync/timers?days=${Number(opt("--days", 30))}`);
	if (r.status !== 200) throw new Error(r.json.error ?? `timers: ${r.status}`);
	const t = (ms) => (ms ? new Date(ms).toLocaleString([], { dateStyle: "short", timeStyle: "short" }) : "-");
	const dur = (ms) => { const m = Math.round(ms / 6e4); return m >= 1440 ? `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h` : `${Math.floor(m / 60)}h ${m % 60}m`; };
	const by = opt("--by")?.toLowerCase();
	const all = r.json.videos.filter((v) => !by || v.by.toLowerCase().includes(by)).sort((a, b) => b.started - a.started);
	// asked: started when the owner asked (exact); activity: first recorded work, so the time taken is at least this; unknown: not claimed
	const ge = (v) => (v.start_src === "activity" ? ">=" : "");
	const start = (v) => (v.start_src === "asked" ? `asked ${t(v.started)}` : v.start_src === "activity" ? `first work ${t(v.started)}` : "start not recorded");
	const line = (v) => console.log(`${v.by.padEnd(16)} ${(v.skill ?? "").padEnd(16)} ${start(v).padEnd(29)} ${v.status === "stopped" ? `stopped, last work ${t(v.last)}` : v.started == null ? (v.status === "finished" ? `finished ${t(v.finished)}` : "running") : v.status === "finished" ? `took ${ge(v)}${dur(v.took_ms)}` : `running ${ge(v)}${dur(r.json.now - v.started)}`}  ${v.title}`);
	const real = all.filter((v) => !v.test), tests = all.filter((v) => v.test);
	const n = (s, xs = real) => xs.filter((v) => v.status === s).length;
	console.log(`videos since ${t(r.json.since)}: ${real.length} (${n("finished")} finished, ${n("running")} running, ${n("stopped")} stopped before the end)`);
	real.forEach(line);
	const timed = real.filter((v) => v.status === "finished" && v.start_src === "asked");
	console.log(timed.length ? `average, request to final render: ${dur(timed.reduce((a, v) => a + v.took_ms, 0) / timed.length)} (${timed.length} timed videos)` : "average: no finished video timed from the request yet");
	if (flag("--all")) console.log(`\nsamples and tests: ${tests.length}`), tests.forEach(line);
	else if (tests.length) console.log(`(+${tests.length} style samples and tests hidden; --all shows them)`);
}

// vf deliver <final.mp4> "<video title>" [--copy] [--to <folder>]   pref #12: the finished video into ~/Downloads, named
// with its title. Windows and macOS refuse some characters in file names (a title like "How Did This Happen? The
// Challenger Explosion" failed on Windows): they are replaced, and an existing different file is never overwritten.
/** A video title as a file name both Windows and macOS accept (no extension). */
export function safeTitle(title) {
	let t = String(title ?? "").normalize("NFC")
		.replace(/[\u0000-\u001f]/g, " ")
		.replace(/[?*"<>|]/g, (c) => ({ "?": "", "*": "", '"': "'", "<": "(", ">": ")", "|": "-" })[c])
		.replace(/\s*[:/\\]\s*/g, " - ")
		.replace(/\s+/g, " ").trim()
		.replace(/[. ]+$/, ""); // Windows drops trailing dots and spaces
	if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(t)) t = `${t} video`;
	if (t.length > 180) t = t.slice(0, 180).replace(/[. ]+$/, "");
	return t || "video";
}
/** The free target path: <dir>/<title>.mp4, else "<title> (2).mp4"... (same content already there: that path, exists). */
export function deliverTarget(dir, title, ext, sameAs = () => false, exists = existsSync) {
	const base = safeTitle(title);
	for (let n = 1; ; n++) {
		const p = join(dir, `${base}${n > 1 ? ` (${n})` : ""}${ext}`);
		if (!exists(p)) return { path: p, exists: false };
		if (sameAs(p)) return { path: p, exists: true };
	}
}
async function deliverCmd() {
	const args = argv.slice(1).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--to");
	const [file, title] = args;
	if (!file || !title) throw new Error('usage: vf deliver <final.mp4> "<video title>" [--copy] [--to <folder>]');
	const src = resolve(file);
	if (!existsSync(src) || !statSync(src).size) throw new Error(`no video at ${src}`);
	const dir = resolve(opt("--to", join(homedir(), "Downloads")));
	mkdirSync(dir, { recursive: true });
	const ext = (src.match(/\.[A-Za-z0-9]+$/)?.[0] ?? ".mp4").toLowerCase();
	const size = statSync(src).size, sha = await shaOf(src);
	const t = deliverTarget(dir, title, ext, (p) => statSync(p).size === size && hashFileSync(p) === sha);
	if (t.exists) return console.log(`already delivered: ${t.path}`);
	if (flag("--copy")) copyFileSync(src, t.path);
	else {
		try {
			renameSync(src, t.path);
		} catch (e) {
			if (e.code !== "EXDEV") throw e;
			copyFileSync(src, t.path); // another drive: copy, check, then remove the source
			if (statSync(t.path).size !== size) throw new Error(`copy to ${t.path} is incomplete; ${src} kept`);
			rmSync(src);
		}
	}
	console.log(`delivered: ${t.path} (${fmtB(size)})`);
}
function hashFileSync(p) {
	const h = createHash("sha256"), fd = openSync(p, "r"), b = Buffer.alloc(8 << 20);
	try {
		for (let n; (n = readSync(fd, b, 0, b.length, null)) > 0; ) h.update(b.subarray(0, n));
	} finally {
		closeSync(fd);
	}
	return h.digest("hex");
}

function samplesCmd() {
	const dir = join(MAIN, "samples");
	const have = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".mp4")).map((f) => f.slice(0, -4)).sort() : [];
	const reg = Object.fromEntries([...readFileSync(join(REPO, "packages/contract/src/styles.ts"), "utf8").matchAll(/^ {2}"?([a-z0-9-]+)"?: \{ version.*?label: "([^"]*)", summary: "([^"]*)"/gm)].map((m) => [m[1], m[3]]));
	for (const id of ["custom", "footage", "stage"]) delete reg[id];
	const SK = join(homedir(), ".claude/skills");
	const skills = Object.fromEntries((existsSync(SK) ? readdirSync(SK) : []).filter((n) => existsSync(join(SK, n, "style")) && existsSync(join(SK, n, "SKILL.md")))
		.map((n) => [n, (readFileSync(join(SK, n, "SKILL.md"), "utf8").match(/^description:\s*(.+)$/m)?.[1] ?? "")]));
	const items = have.map((id) => ({ id, kind: id in skills ? "Skill" : "Built-in", desc: skills[id] ?? reg[id] ?? "",
		added: statSync(join(dir, id + ".mp4")).mtimeMs, src: pathToFileURL(join(dir, id + ".mp4")).href }));
	const missing = [...new Set([...Object.keys(reg), ...Object.keys(skills)])].filter((id) => !have.includes(id)).sort();
	const html = stylesPage({ items, missing });
	const out = join(LOCAL, "samples.html");
	mkdirSync(LOCAL, { recursive: true });
	writeFileSync(out, html);
	console.log(`${have.length} style samples: ${out}${missing.length ? `\nno sample yet: ${missing.join(", ")}` : ""}`);
	if (!flag("--no-open")) spawn(WIN ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open", WIN ? ["/c", "start", "", out] : [out], { detached: true, stdio: "ignore" }).unref();
}

// ---------------------------------------------------------------- main
async function main() {
	const [cmd, sub] = argv;
	const log = flag("--log");
	if (log) console.log(`--- ${new Date().toISOString()} ${argv.join(" ")}`);
	if (cmd === "hook" && sub === "session-start") return hookSessionStart();
	if (cmd === "hook" && sub === "stop") return hookStop();
	if (cmd === "hook" && sub === "prompt") return hookPrompt();
	if (cmd === "hook" && sub === "beat") return hookBeat();
	if (cmd === "hook" && sub === "bg-pull") return void spawnSelf(["pull", "--quiet", "--log"]);
	if (cmd === "hook" && sub === "bg-pull-files") return bgPull();
	if (cmd === "hooks") return console.log(`job-folder sync: ${userHooks()}`);
	if (cmd === "samples") return samplesCmd();
	if (cmd === "deliver") return deliverCmd();
	if (cmd === "prefs" && flag("--history")) { // every preference, retired too, with who added / retired it
		const r = await api("GET", "/sync/prefs?all=1");
		const d = (t) => (t ? new Date(t).toISOString().slice(0, 10) : "");
		for (const p of r.json.prefs.sort((a, b) => a.id - b.id))
			console.log(`#${p.id} ${p.scope}: ${p.text.slice(0, 90)}${p.text.length > 90 ? "..." : ""}\n    added ${d(p.created_at)} by ${p.added_by ?? "(not recorded)"}${p.retired_at ? `; retired ${d(p.retired_at)} by ${p.retired_by ?? "(not recorded)"}${p.retired_reason ? ` (${p.retired_reason})` : ""}` : ""}`);
		return;
	}
	if (cmd === "prefs") return console.log(await prefsText(null, argv.slice(1).find((a) => !a.startsWith("--")) ?? null)); // vf prefs [<style>]
	// vf balance [--min 2]: the RunPod balance; exit 1 below --min (USD), so a video asks for a top-up at T0, not at render
	if (cmd === "balance") {
		const r = await api("GET", "/sync/balance"), b = r.json.runpod, min = Number(opt("--min", 2));
		if (r.status !== 200 || typeof b !== "number") throw new Error(r.json.error ?? `RunPod balance unknown (${r.status})`);
		console.log(b < min ? `RUNPOD LOW: balance $${b.toFixed(2)} (< $${min}): ask the owner to top up at runpod.io now, before the render` : `RunPod balance $${b.toFixed(2)}`);
		return void (process.exitCode = b < min ? 1 : 0);
	}
	if (cmd === "usage") return usageCmd();
	if (cmd === "timer" || cmd === "timers") return timerCmd(cmd === "timer" ? sub : "list");
	if (cmd === "access") return accessCmd(sub, argv.slice(2).filter((a) => !a.startsWith("--")).join(" ").trim());
	if (cmd === "pref" && sub === "add") {
		const [scope, ...words] = argv.slice(2).filter((a) => !a.startsWith("--"));
		const r = await api("POST", "/sync/prefs", { scope, text: words.join(" ") });
		if (r.status !== 200) throw new Error(r.json.error);
		return console.log(r.json.duplicate ? `already saved as #${r.json.id}` : `saved #${r.json.id} (${scope}); live for every account now`);
	}
	if (cmd === "pref" && sub === "retire") {
		const r = await api("POST", "/sync/prefs/retire", { id: Number(argv[2]), reason: argv.slice(3).join(" ") });
		if (r.status !== 200) throw new Error(r.json.error);
		return console.log(`retired #${argv[2]}`);
	}
	if (cmd === "docs" && sub === "publish") return console.log(`published ${await publishDocs()} doc(s)`);
	if (cmd === "footage") return footageCmd();
	if (cmd === "assets" && (sub === "get" || sub === "publish") && argv[2]) return console.log(await (sub === "get" ? getAsset : publishAsset)(argv[2]));
	if (cmd === "assets") return console.log(`usage: vf assets get|publish <${Object.keys(ASSET_DIRS).join("|")}>\npublished: ${JSON.stringify(readJson(ASSETS_F, {}))}`);
	if (cmd === "stage") return stageCmd();
	if (cmd === "upload-take" && sub) return uploadTake(resolve(sub));
	if (cmd === "ingest" && sub) {
		const job = resolve(opt("--job") ?? "");
		if (!opt("--job")) throw new Error("vf ingest <drive link|url> --job <dir>");
		mkdirSync(job, { recursive: true });
		return console.log(JSON.stringify(await ingest(sub, job)));
	}

	const auto = flag("--auto"); // the Stop hook's push: mark it queued while it waits (up to 30 min) behind a running sync
	if (auto) writeFileSync(QUEUE_F, String(process.pid));
	const release = lock(auto ? 30 * 60_000 : 120_000);
	try {
		if (auto && readFileSync(QUEUE_F, "utf8") === String(process.pid)) unlinkSync(QUEUE_F);
	} catch {}
	if (!release) {
		process.exitCode = 1;
		noteFailure("another vf sync held the lock too long; it will run again after the next turn");
		return console.error("another vf sync is running; try again shortly");
	}
	const state = loadState();
	try {
		if (cmd === "setup") return await setup(state, release);
		if (cmd === "pull") {
			const r = await pull(state);
			writeJson(LAST_F, { at: Date.now(), kind: "pull", ...summary(state, r) });
			say(`${r.git}\nfiles: version ${state.ver}; ${r.downloaded} downloaded (${fmtB(r.bytes)}), ${r.deleted} deleted${r.replaced ? `; ${r.replaced} outdated local file(s) replaced (old copies in .vf/local/replaced)` : ""}`);
			if (r.conflicts.length) warn(`conflicts (local kept, remote copy in .vf/local/conflicts): ${r.conflicts.join(", ")}`);
			if (r.errors.length) (warn(`errors:\n  ${r.errors.join("\n  ")}`), (process.exitCode = 1));
			return;
		}
		if (cmd === "push") {
			const r = await push(state, { allowMassDelete: flag("--allow-mass-delete"), only: opt("--root"), auto: flag("--auto") });
			say(`${r.pull.git}\nuploaded ${r.uploaded} (${fmtB(r.bytes)}), committed ${r.committed} change(s); files at version ${state.ver}`);
			for (const n of r.notes) warn(`note: ${n}`);
			if (r.conflicts.length) warn(`conflicts (run vf resolve): ${r.conflicts.join(", ")}`);
			if (r.errors.length) (warn(`errors:\n  ${r.errors.join("\n  ")}`), (process.exitCode = 1));
			return;
		}
		if (cmd === "status") {
			const roots = await fetchRoots(state);
			const { changes, notes } = await localChanges(state, roots);
			saveState(state);
			console.log(`server roots: ${[...roots.values()].map((r) => `${r.name} -> ${r.target}`).join(", ") || "(none)"}`);
			console.log(`last synced version ${state.ver}; ${Object.keys(state.files).length} file(s) tracked`);
			for (const c of changes.slice(0, 200)) console.log(`  ${c.sha ? (c.prev ? "modified" : "new     ") : "deleted "} ${c.root}:${c.path}`);
			if (changes.length > 200) console.log(`  ... ${changes.length - 200} more`);
			if (!changes.length) console.log("  no local changes");
			for (const n of notes) console.log(`note: ${n}`);
			for (const k of Object.keys(state.conflicts)) console.log(`CONFLICT ${splitKey(k).join(":")}`);
			return;
		}
		if (cmd === "track") {
			const [name, target] = argv.slice(1).filter((a) => !a.startsWith("--"));
			const exclude = (opt("--exclude", "") || "").split(",").filter(Boolean);
			resolveTarget(target);
			const r = await api("PUT", "/sync/roots", { name, target, exclude });
			if (r.status !== 200) throw new Error(r.json.error);
			const p = await push(state, { only: name });
			return say(`tracking ${name} -> ${target}; uploaded ${p.uploaded} (${fmtB(p.bytes)}), committed ${p.committed}`);
		}
		if (cmd === "migrate-storage") {
			// Owner, once: copy every stored file/pack from GitHub release assets to the server's object storage (R2) and point the index at it,
			// so team members with only an access key can download everything. Packs move whole (offsets stay valid).
			if ((await storageInfo()).storage !== "b2") throw new Error("object storage is not configured on the server yet");
			await pull(state);
			const byAsset = new Map();
			for (const [k, f] of Object.entries(state.files))
				if (f.sha && typeof f.asset === "number" && f.asset !== 0 && !state.conflicts[k]) (byAsset.get(f.asset) ?? byAsset.set(f.asset, []).get(f.asset)).push(k);
			if (!byAsset.size) return say("nothing left on GitHub storage: every file is in object storage");
			say(`moving ${byAsset.size} stored item(s) from GitHub to object storage...`);
			const dir = join(LOCAL, "migrate");
			mkdirSync(dir, { recursive: true });
			const moved = new Map();
			const errs = await pool([...byAsset.keys()], 4, async (a) => {
				const tmp = join(dir, String(a));
				await fetchAsset(a, tmp);
				const sha = await hashFile(tmp);
				moved.set(a, await uploadB2(tmp, sha));
				rmSync(tmp, { force: true });
			});
			const changes = [];
			for (const [a, keys] of byAsset)
				if (moved.has(a))
					for (const k of keys) {
						const f = state.files[k];
						const [root, path] = splitKey(k);
						changes.push({ root, path, sha: f.sha, size: f.size, mode: f.mode, asset: moved.get(a), off: f.off ?? null, prev: f.sha });
					}
			const report = { uploaded: 0, bytes: 0, committed: 0, conflicts: [], errors: [] };
			for (let i = 0; i < changes.length; i += CHUNK) {
				const chunk = changes.slice(i, i + CHUNK);
				const r = await api("POST", "/sync/commit", { changes: chunk });
				if (r.status !== 200) {
					report.errors.push(`commit: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
					continue;
				}
				for (const c of chunk) state.files[keyOf(c.root, c.path)] = { sha: c.sha, size: c.size, mode: c.mode, asset: c.asset, off: c.off };
				state.ver = Math.max(state.ver, r.json.ver ?? state.ver);
				report.committed += chunk.length;
			}
			saveState(state);
			for (const [a, e] of errs) report.errors.push(`asset ${a}: ${e.message}`);
			say(`moved ${moved.size}/${byAsset.size} item(s); ${report.committed} file(s) now point at object storage`);
			if (report.errors.length) (warn(`errors (run migrate-storage again to retry):\n  ${report.errors.slice(0, 20).join("\n  ")}`), (process.exitCode = 1));
			return;
		}
		if (cmd === "repack") {
			// Re-store small files that were uploaded one asset each into packs, so a new machine downloads
			// a few dozen assets instead of thousands (GitHub allows 5000 API calls per hour).
			await pull(state);
			const roots = new Map(state.roots.map((x) => [x.name, x]));
			const items = [];
			for (const [k, f] of Object.entries(state.files)) {
				if (!f.sha || f.off != null || f.asset === 0 || f.size >= BIG || state.conflicts[k]) continue;
				const [rn, path] = splitKey(k);
				if (!roots.has(rn)) continue;
				const abs = diskPath(resolveTarget(roots.get(rn).target), path);
				if ((await shaOf(abs)) === f.sha) items.push({ root: rn, path, sha: f.sha, size: f.size, mode: f.mode, prev: f.sha, abs });
			}
			const need = [...new Map(items.map((c) => [c.sha, c])).values()];
			const report = { uploaded: 0, bytes: 0, committed: 0, conflicts: [], errors: [] };
			const total = need.reduce((a, c) => a + c.size, 0);
			say(`repacking ${items.length} small file(s) (${fmtB(total)})`);
			const assets = new Map();
			await uploadAll(need, assets, report, total);
			await commitChanges(state, items.filter((c) => assets.has(c.sha)), assets, report);
			saveState(state);
			say(`repacked ${report.committed} file(s) into packs; run \`vf gc --days 2 --yes\` later to delete the old single-file copies`);
			if (report.errors.length) (warn(`errors:\n  ${report.errors.slice(0, 20).join("\n  ")}`), (process.exitCode = 1));
			return;
		}
		if (cmd === "gc") {
			// Deletes blob assets no current file uses (old versions, failed pushes) once older than --days (default 30).
			// Keeps release storage far below GitHub's 1000-assets-per-release cap. Old versions are gone after this.
			const days = Number(opt("--days", "30"));
			if ((await storageInfo()).storage === "b2") {
				const r = await api("POST", "/sync/blobs/gc", { days, dry: !flag("--yes") });
				if (r.status !== 200) throw new Error(r.json.error ?? `gc: ${r.status}`);
				say(`storage: ${r.json.deleted} unused file(s) older than ${days} days ${r.json.dry ? "found (rerun with --yes to delete)" : "deleted"}; ${r.json.kept} kept`);
			}
			const used = new Set();
			for (let after = ""; ; ) {
				const r = (await api("GET", `/sync/files?since=0&limit=1000${after ? `&after=${after}` : ""}`)).json;
				for (const row of r.rows) if (row.asset) used.add(row.asset);
				if (!r.more) break;
				after = `${r.rows.at(-1).ver}:${r.rows.at(-1).rid}`;
			}
			const old = (await allAssets()).filter((a) => !used.has(a.id) && Date.now() - Date.parse(a.created_at) > days * 86400_000);
			if (!flag("--yes")) return say(`${old.length} unused asset(s) older than ${days} days (${fmtB(old.reduce((x, a) => x + a.size, 0))}); rerun with --yes to delete`);
			await pool(old, PAR, (a) => gh("DELETE", `/repos/${CFG.repo}/releases/assets/${a.id}`));
			return say(`deleted ${old.length} unused asset(s)`);
		}
		if (cmd === "untrack") {
			const r = await api("DELETE", `/sync/roots?name=${encodeURIComponent(argv[1] ?? "")}`);
			if (r.status !== 200) throw new Error(r.json.error);
			for (const k of Object.keys(state.files)) if (splitKey(k)[0] === argv[1]) delete state.files[k];
			saveState(state);
			return say(`stopped syncing ${argv[1]} (local files kept on every machine)`);
		}
		if (cmd === "resolve") {
			const keep = opt("--keep");
			if (keep !== "local" && keep !== "remote") throw new Error("usage: vf resolve <root:path|--all> --keep local|remote");
			const want = flag("--all") ? Object.keys(state.conflicts) : [keyOf(...toKey(argv[1]).split(/:(.*)/s).slice(0, 2))];
			const roots = await fetchRoots(state);
			for (const k of want) {
				if (!state.conflicts[k]) continue;
				const [rn, path] = splitKey(k);
				const r = (await api("GET", `/sync/files?since=0&limit=1000`)).json; // small helper fetch: find current row
				let row = r.rows.find((x) => x.root === rn && x.path === path);
				for (let after = r.more ? `${r.rows.at(-1).ver}:${r.rows.at(-1).rid}` : ""; !row && after; ) {
					const n = (await api("GET", `/sync/files?since=0&limit=1000&after=${after}`)).json;
					row = n.rows.find((x) => x.root === rn && x.path === path);
					after = n.more ? `${n.rows.at(-1).ver}:${n.rows.at(-1).rid}` : "";
				}
				const abs = diskPath(resolveTarget(roots.get(rn).target), path);
				if (keep === "remote") {
					if (row?.sha) await downloadBlob(row.asset, row.sha, abs, row.mode, row.off ?? null, row.size);
					else if (existsSync(abs)) unlinkSync(abs);
				}
				if (row?.sha) state.files[k] = { sha: row.sha, size: row.size, mode: row.mode, asset: row.asset, off: row.off ?? null };
				else delete state.files[k];
				delete state.conflicts[k];
				say(`resolved ${rn}:${path} (kept ${keep})`);
			}
			saveState(state);
			if (keep === "local") say("now run `vf push` to send your versions");
			return;
		}
		console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 11).join("\n").replace(/^\/\/ ?/gm, ""));
		console.log("\nsee docs/SYNC.md");
	} finally {
		release();
	}
}

function noteFailure(msg) {
	if (argv[0] === "pull" || argv[0] === "push") writeJson(LAST_F, { ...readJson(LAST_F, {}), at: Date.now(), kind: argv[0], errors: [`${argv[0]} failed: ${msg}`] });
}
if (!process.env.VF_NO_MAIN) // set only by tests that import the path helpers
	main().catch((e) => {
		noteFailure(e.message);
		warn(`vf: ${e.message}`);
		process.exitCode = 1;
	});
