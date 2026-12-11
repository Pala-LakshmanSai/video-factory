// Preflight for `vf footage` / `vf stage` (owner 2026-12-07): everything that failed a cloud job near the end of a full
// render is checked here, on this machine, before a file uploads or a pod is rented. The inside-the-ranks-usa Fort Hood
// video took 11 cloud jobs; 7 failed late (an engine syntax error, a bundle made without --host, a fetch failure, host
// one-frame flashes found by compose after a 28-min render, host cuts off whole frames, a source cut 0.3 s after a host
// out-point). Each check prints one line per problem; `--no-preflight` skips them all.
//
//   preflight({kind, entries, manifest, seconds, hostDir, dir, skillDir, python, repo, noHost, noHostScan, fps, log})
//     -> {errors[], warnings[], notes[], checks[]}
// entries: [[bundle path, local abs path | {sha256, size}]] (what would upload). No network, no pods.
import { execFile } from "node:child_process";
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix } from "node:path";

export const EDGE_GAP = 0.4; // a style cut this close to a host edge (and not on it) flashes (host.py flicker_scan's `short`)
export const BIG_MP = 40; // images over this many megapixels: warn (decoded RGBA per render worker)
const MEDIA = /\.(mp4|mov|m4v|webm|mkv|jpe?g|png|webp|gif|wav|mp3|m4a|aac|flac|ogg)$/i;
const IMG = /\.(jpe?g|png|webp)$/i;
const REF_JSON = ["picks.json", "footage.json", "edit.json", "gfx.json", "beats.json", "shots.json"];
const REF_KEYS = new Set(["f", "file", "src", "src2", "path", "img", "image", "clip", "video", "png", "photo", "still"]);

const run = (cmd, args, o = {}) =>
	new Promise((res) => {
		execFile(cmd, args, { maxBuffer: 64 << 20, windowsHide: true, ...o }, (err, stdout, stderr) =>
			res({ code: err ? (typeof err.code === "number" ? err.code : err.killed ? "timeout" : 1) : 0, stdout: String(stdout), stderr: String(stderr), err }));
	});
async function pool(items, n, fn) {
	let i = 0;
	await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
		while (i < items.length) await fn(items[i++]);
	}));
}
const local = (entries) => entries.filter(([, abs]) => typeof abs === "string");
const firstLine = (s) => String(s).split("\n").map((l) => l.trim()).filter(Boolean);

/** node --check every .js/.mjs/.cjs under engine/ or scripts/ and the job's own top-level scripts (edit.js, cues.js). */
export function jsToCheck(entries) {
	return local(entries).filter(([rel, abs]) => {
		if (!/\.(m?js|cjs)$/.test(rel) || rel.split("/").includes("node_modules")) return false;
		const segs = rel.split("/");
		const top = segs.length <= 3 && !segs.slice(0, -1).some((s) => !["job", "skill", "with"].includes(s)); // job/edit.js, job/job/edit.js
		return (top || segs.includes("engine") || segs.includes("scripts")) && statSync(abs).size < 4_000_000;
	});
}
export async function checkJs(entries) {
	const errs = [];
	await pool(jsToCheck(entries), 8, async ([rel, abs]) => {
		const r = await run(process.execPath, ["--check", abs], { timeout: 30_000 });
		if (r.code !== 0) {
			const lines = firstLine(r.stderr);
			const at = lines[0]?.match(/:(\d+)$/)?.[1];
			errs.push(`${rel}${at ? `:${at}` : ""}: ${lines.find((l) => /Error/.test(l)) ?? lines[0] ?? "node --check failed"}`);
		}
	});
	return errs.sort();
}

/** Every .py in the bundle compiles (one python process, no __pycache__ written next to the skill's scripts). */
export async function checkPy(entries, python = ["python3"]) {
	const files = local(entries).filter(([rel]) => rel.endsWith(".py"));
	if (!files.length) return { errs: [], skipped: null };
	const code = "import sys\nbad = 0\nfor f in sys.argv[1:]:\n    try:\n        compile(open(f, 'rb').read(), f, 'exec')\n    except SyntaxError as e:\n        bad += 1\n        print(f'{f}\\t{e.lineno}\\t{e.msg}')\nsys.exit(1 if bad else 0)\n";
	const byAbs = new Map(files.map(([rel, abs]) => [abs, rel]));
	const errs = [];
	for (let i = 0; i < files.length; i += 80) { // a Windows command line holds ~32k characters
		const r = await run(python[0], [...python.slice(1), "-c", code, ...files.slice(i, i + 80).map(([, a]) => a)], { timeout: 60_000 });
		if (r.code !== 0 && !r.stdout.trim()) return { errs: [], skipped: `python not usable here (${firstLine(r.stderr)[0] ?? r.code})` };
		errs.push(...firstLine(r.stdout).map((l) => l.split("\t")).map(([f, ln, msg]) => `${byAbs.get(f) ?? f}:${ln}: SyntaxError: ${msg}`));
	}
	return { errs, skipped: null };
}

const LOADER = `const path = require("path"), fs = require("fs");
const f = path.resolve(process.argv[1]);
(async () => {
	const m = require(f), out = {};
	const e = typeof m.build === "function" ? await m.build() : null;
	if (e && Array.isArray(e.shots)) {
		out.cuts = [...new Set(e.shots.flatMap((s) => [s.t0, s.t1]).filter((x) => typeof x === "number"))].sort((a, b) => a - b);
		out.shots = e.shots.length;
	}
	if (e && typeof e.duration === "number") out.duration = e.duration;
	const cl = [...(Array.isArray(m.clips) ? m.clips : []), ...(Array.isArray(m.sfx) ? m.sfx : [])];
	if (cl.length) out.missing = cl.map((x) => x && (x.f || x.file)).filter((x) => typeof x === "string" && !fs.existsSync(x));
	process.stdout.write("\\n@@PF" + JSON.stringify(out) + "\\n");
})().catch((e) => { process.stdout.write("\\n@@PFERR" + JSON.stringify({ message: String((e && e.stack) || e) }) + "\\n"); process.exitCode = 3; });`;

/**
 * Load test (generalises wonny's bundle.sh): require edit.js (and its build()) / cues.js from the folder that ships,
 * so a missing module or file, or a syntax error in the engine it pulls in, fails here and not on the pod. Returns
 * {errs, warns, notes, edits: [{rel, cuts, duration}]}.
 */
export async function loadTest(entries, skillDir, fetched = new Set()) {
	const errs = [], warns = [], notes = [], edits = [];
	const nodePath = [join(skillDir ?? "", "engine/node_modules"), join(skillDir ?? "", "node_modules"), join(skillDir ?? "", "scripts/node_modules"), process.env.NODE_PATH]
		.filter((p) => p && existsSync(p)).join(process.platform === "win32" ? ";" : ":");
	const loads = local(entries).filter(([rel]) => ["edit.js", "cues.js"].includes(basename(rel)));
	// HOME as on a pod: empty except this skill at .claude/skills/<skill> (the agent links it there). A require of another
	// skill or any file under this machine's own home passed here and failed on the pod (9 stage jobs, 2026-12-01..06).
	const home = loads.length ? podHome(skillDir) : null;
	try {
		for (const [rel, abs] of loads) {
			const r = await run(process.execPath, ["-e", LOADER, abs], { cwd: dirname(abs), timeout: 90_000, env: { ...process.env, NODE_PATH: nodePath, HOME: home.dir, USERPROFILE: home.dir } });
			const ok = r.stdout.match(/@@PF(\{.*\})/), bad = r.stdout.match(/@@PFERR(\{.*\})/);
			if (r.code === "timeout") warns.push(`${rel}: load test took over 90 s, skipped`);
			else if (ok) {
				const o = JSON.parse(ok[1]);
				if (o.missing?.length) warns.push(`${rel}: ${o.missing.length} sound file(s) it names do not exist from the bundle (e.g. ${o.missing.slice(0, 3).join(", ")}); fine only if the pod makes them`);
				if (o.cuts) edits.push({ rel, cuts: o.cuts, duration: o.duration });
			} else {
				const msg = bad ? JSON.parse(bad[1]).message : r.stderr || r.stdout;
				// a bare package name, or an engine/node_modules path the pod's npm install fills (fathom's edit.js)
				const pkg = msg.match(/Cannot find module '(?:[^']*\/node_modules\/)?((?:@[^/']+\/)?[^'./][^/']*)/)?.[1];
				// footage the pod downloads itself (fetch.json/links.json) is not here yet: not an error
				const pod = [...fetched].find((f) => msg.includes(f) || msg.includes(f.replace(/\.[^.]+$/, "")));
				if (pod) notes.push(`${rel}: load test skipped, it needs ${pod}, which the pod fetches (fetch.json/links.json)`);
				else if (!/node_modules[\\/]/.test(msg) && (msg.includes(home.dir) || /[\\/]vf-home-[\w]+[\\/]/.test(msg))) errs.push(`${rel} does not load with the pod's home folder (only this skill is under ~/.claude/skills there): ${firstLine(msg).slice(0, 2).join(" | ").replaceAll(home.dir, "~").slice(0, 400)}. Ship the file in the bundle (--with) and require it by a bundle path`);
				else if (pkg) notes.push(`${rel}: load test skipped, package ${pkg} is not installed on this machine (npm install in the skill's engine to test locally)`);
				else errs.push(`${rel} does not load: ${firstLine(msg).slice(0, 3).join(" | ").slice(0, 400)}`);
			}
		}
	} finally {
		home?.done();
	}
	return { errs, warns, notes, edits };
}

/** A throwaway home folder holding only `.claude/skills/<skill>` -> skillDir (a junction on Windows). */
export function podHome(skillDir) {
	const dir = mkdtempSync(join(tmpdir(), "vf-home-"));
	let link = null;
	if (skillDir && existsSync(skillDir)) {
		link = join(dir, ".claude", "skills", basename(skillDir));
		mkdirSync(dirname(link), { recursive: true });
		try {
			symlinkSync(skillDir, link, process.platform === "win32" ? "junction" : "dir");
		} catch {
			link = null;
		}
	}
	return {
		dir,
		done() {
			// the link first, on its own, so removing the folder can never reach into the real skill
			if (link) {
				try {
					if (lstatSync(link).isSymbolicLink() || process.platform === "win32") (process.platform === "win32" ? rmdirSync : unlinkSync)(link);
				} catch {}
			}
			try {
				if (!link || !existsSync(link)) rmSync(dir, { recursive: true, force: true });
			} catch {}
		},
	};
}

/** Host windows on whole frames (host.py compose seeks and cuts in frames; a window between frames left one flash). */
export function hostFrameErrors(cuts, fps = 30) {
	const errs = [], warns = [];
	const off = (t) => Math.abs(t * fps - Math.round(t * fps)) > 1e-3;
	for (const [i, s] of (cuts.segments ?? []).entries())
		for (const k of ["start", "end"])
			if (off(s[k])) errs.push(`host window ${i + 1} ${k} ${s[k]} s is not on a whole frame at ${fps} fps (nearest ${(Math.round(s[k] * fps) / fps).toFixed(4)}): round it (fr = t => Math.round(t * ${fps}) / ${fps})`);
	for (const [i, o] of (cuts.overlays ?? []).entries()) if (off(o.t0) || off(o.t1)) warns.push(`host overlay ${i + 1} (${o.png}) ${o.t0}-${o.t1} s is not on whole frames at ${fps} fps`);
	return { errs, warns };
}

/**
 * Style-video cuts that land within EDGE_GAP s of a host edge, outside the window, without sitting on it: the viewer
 * sees the host, a sliver of one shot, then the next (a flash compose finds only after the full render). Cuts inside a
 * full-screen window are hidden and fine. Corner mode: only the full-screen intro (the first window from frame 0).
 */
export function edgeCutErrors(cuts, styleCuts, fps = 30, gap = EDGE_GAP) {
	const errs = [];
	const half = 0.5 / fps;
	const segs = (cuts.segments ?? []).filter((s, i) => (cuts.mode ?? "full") === "full" || (i === 0 && s.start <= half));
	for (const [i, s] of segs.entries()) {
		for (const c of styleCuts) {
			const after = c - s.end, before = s.start - c;
			if (after > half && after < gap) errs.push(`style cut at ${c.toFixed(3)} s is ${after.toFixed(2)} s after host window ${i + 1}'s out point ${s.end}: move the cut onto ${s.end} (or the host edge onto it), or ${gap} s away`);
			if (s.start > half && before > half && before < gap) errs.push(`style cut at ${c.toFixed(3)} s is ${before.toFixed(2)} s before host window ${i + 1}'s in point ${s.start}: move the cut onto ${s.start} (or the host edge onto it), or ${gap} s away`);
		}
	}
	const near = styleCuts.filter((c) => segs.some((s) => Math.abs(c - s.start) < 1 || Math.abs(c - s.end) < 1));
	const offFrame = near.filter((c) => Math.abs(c * fps - Math.round(c * fps)) > 1e-3);
	return { errs, warns: offFrame.length ? [`${offFrame.length} style cut(s) next to host edges are not on whole frames (e.g. ${offFrame.slice(0, 3).map((c) => c.toFixed(4)).join(", ")}): round shot times in the edit`] : [] };
}

/** Signed-link expiry from a URL's query (S3 v4, S3 v2 / CloudFront, googlevideo, generic exp); ms or null. */
export function linkExpiry(url) {
	let u;
	try {
		u = new URL(url);
	} catch {
		return null;
	}
	const q = u.searchParams;
	const d = q.get("X-Amz-Date"), e = q.get("X-Amz-Expires");
	if (d && e) {
		const m = d.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
		if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) + Number(e) * 1000;
	}
	for (const k of ["Expires", "expires", "expire", "exp", "se"]) {
		const v = q.get(k);
		if (v && /^\d{10}$/.test(v)) return Number(v) * 1000;
		if (v && k === "se" && !Number.isNaN(Date.parse(v))) return Date.parse(v);
	}
	return null;
}

/** fetch.json / links.json: [{url, out|file|f}] or {name: url | {url, out}}; their outputs and expiry problems. */
export function fetchList(entries, now = Date.now()) {
	const outs = new Set(), errs = [], warns = [];
	for (const [rel, abs] of local(entries).filter(([rel]) => ["fetch.json", "links.json"].includes(basename(rel)))) {
		let j;
		try {
			j = JSON.parse(readFileSync(abs, "utf8"));
		} catch (e) {
			errs.push(`${rel} is not valid JSON: ${e.message}`);
			continue;
		}
		const items = Array.isArray(j) ? j : Object.entries(j).map(([k, v]) => (typeof v === "string" ? { url: v, out: k } : { out: k, ...v }));
		for (const it of items) {
			const out = it?.out ?? it?.file ?? it?.f;
			if (typeof out === "string") outs.add(basename(out));
			const url = it?.url;
			if (typeof url !== "string") continue;
			const exp = linkExpiry(url);
			if (exp && exp < now) errs.push(`${rel}: link for ${out ?? url.slice(0, 60)} expired ${new Date(exp).toISOString()}: fetch a fresh one`);
			else if (exp && exp < now + 2 * 3600_000) warns.push(`${rel}: link for ${out ?? url.slice(0, 60)} expires in ${Math.round((exp - now) / 60_000)} min (the pod may start later)`);
		}
	}
	return { outs, errs, warns };
}

/** Media files the job's own JSON names (picks.json f, footage.json file, ...): each must ship or be in the fetch list. */
export function missingRefs(entries, fetched) {
	const have = new Set(entries.map(([rel]) => basename(rel)));
	const errs = [];
	const walkJ = (v, key, rel, out) => {
		if (typeof v === "string") {
			if (REF_KEYS.has(key) && MEDIA.test(v) && !/^[a-z]+:\/\//i.test(v) && !have.has(basename(v)) && !fetched.has(basename(v))) out.add(v);
		} else if (Array.isArray(v)) for (const x of v) walkJ(x, key, rel, out);
		else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walkJ(x, k, rel, out);
	};
	for (const [rel, abs] of local(entries).filter(([rel]) => REF_JSON.includes(basename(rel)) && rel.split("/").length <= 3)) {
		let j;
		try {
			j = JSON.parse(readFileSync(abs, "utf8"));
		} catch {
			continue;
		}
		const out = new Set();
		walkJ(j, "", rel, out);
		if (out.size) errs.push(`${rel} names ${out.size} file(s) that neither ship nor are in fetch.json/links.json: ${[...out].slice(0, 6).join(", ")}${out.size > 6 ? ", ..." : ""}`);
	}
	// edit.js names its clips as string literals ('vid/p_bowl.mp4'): a job folder that kept only the .json sidecars
	// shipped none of them, and the pod failed three times on the first missing one. Clips only: fathom's shot data also
	// names reference pictures used to make stills, which bundle.sh rightly leaves out.
	for (const [rel, abs] of local(entries).filter(([rel]) => basename(rel) === "edit.js")) {
		const code = readFileSync(abs, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1"); // comments name example files
		const out = new Set([...code.matchAll(/['"`]([\w./-]+\.(?:mp4|mov|webm))['"`]/gi)].map((m) => m[1])
			.filter((v) => !have.has(basename(v)) && !fetched.has(basename(v))));
		if (out.size) errs.push(`${rel} names ${out.size} clip(s) that neither ship nor are in fetch.json/links.json: ${[...out].slice(0, 6).join(", ")}${out.size > 6 ? ", ..." : ""}`);
	}
	return errs;
}

/** Width x height from a PNG / JPEG / WebP header (null when unknown). */
/** Scripts a stage command names (`bash sheets.sh`, `python3 ../skill/scripts/x.py`) that the bundle does not carry.
 *  `sheets.sh` / `fix.sh` failed stage jobs on the pod with "No such file" (2026-12-06) after the upload and a rented pod.
 *  cmd runs in job/; "../x" is bundle-relative. Absolute paths, $VARS and globs are skipped (image or run-time files). */
export function missingScripts(cmd, entries) {
	const have = new Set(entries.map(([rel]) => rel));
	const toks = (cmd ?? []).flatMap((a) => String(a).split(/[\s;&|()<>]+/)).map((a) => a.replace(/^["']+|["']+$/g, ""));
	const miss = new Set();
	for (const t of toks) {
		if (!/\.(sh|py|m?js|cjs|ts)$/.test(t) || /^[/~]|[$*?]/.test(t) || t.includes("=")) continue;
		const p = t.replace(/^\.\//, "");
		const rel = p.startsWith("../") ? p.slice(3) : `job/${p}`;
		if (!have.has(rel) && !have.has(p) && ![...have].some((h) => h.endsWith(`/${p}`))) miss.add(t);
	}
	return [...miss].map((t) => `stage command runs ${t}, but the bundle has no such file (add it to the job folder, --with it, or fix the name)`);
}

/** Shell words of a stage command (argv joined; bash -c strings split on spaces and separators). */
const words = (cmd) => (cmd ?? []).flatMap((a) => String(a).split(/[\s;&|()]+/)).map((a) => a.replace(/^["']+|["']+$/g, "")).filter(Boolean);
/** Bundle path of a cwd-relative (job/) path the command names. */
const jobRel = (p) => (p.startsWith("../") ? posix.normalize(p.slice(3)) : posix.normalize(`job/${p.replace(/^\.\//, "")}`));

/**
 * `kie.mjs batch <jobs.json>`: every local `refs` picture and video `image` is read through its sidecar <file>.json (the
 * hosted URL). Each must ship, or be an `out` of an earlier entry of the same list (kie.mjs writes its sidecar).
 * neo failed on a missing assets/h-traveller1.png.json after the upload and a rented pod (2026-12-02).
 */
export function kieInputErrors(cmd, entries) {
	const have = new Set(entries.map(([rel]) => rel)), byRel = new Map(local(entries));
	const w = words(cmd), errs = [];
	for (let i = 0; i < w.length - 2; i++) {
		if (!/(^|\/)kie\.mjs$/.test(w[i]) || w[i + 1] !== "batch") continue;
		const listRel = jobRel(w[i + 2]), abs = byRel.get(listRel);
		if (!abs) continue; // a list the command makes itself, or missingScripts/--with territory
		let list;
		try {
			list = JSON.parse(readFileSync(abs, "utf8"));
		} catch (e) {
			errs.push(`${listRel} is not valid JSON: ${e.message}`);
			continue;
		}
		const base = posix.dirname(listRel), made = new Set(), miss = new Set();
		for (const job of Array.isArray(list) ? list : []) {
			for (const r of [...(Array.isArray(job?.refs) ? job.refs : []), ...(job?.video && typeof job.image === "string" ? [job.image] : [])]) {
				if (typeof r !== "string" || /^https?:/i.test(r)) continue;
				const rel = posix.normalize(posix.join(base, r));
				if (!made.has(rel) && !have.has(`${rel}.json`)) miss.add(`${r}.json`);
			}
			if (typeof job?.out === "string") made.add(posix.normalize(posix.join(base, job.out)));
		}
		if (miss.size) errs.push(`${listRel}: ${miss.size} reference sidecar(s) neither ship nor are made earlier in the list: ${[...miss].slice(0, 6).join(", ")}${miss.size > 6 ? ", ..." : ""} (kie.mjs reads the hosted URL from <picture>.json)`);
	}
	return errs;
}

/**
 * Output redirections into a folder (`> out/log.txt`, `2> diag/err.log`, `tee out/x`): bash fails at once when the folder
 * is missing. It must ship (a file under it) or be made by a `mkdir -p` earlier in the same command.
 */
export function redirectDirErrors(cmd, entries) {
	const have = entries.map(([rel]) => rel), errs = new Set();
	for (const a of cmd ?? []) {
		const sh = String(a);
		const made = [];
		const re = /\bmkdir\s+(?:-p\s+)?((?:[^\s;&|<>]+\s*)+)|(?:^|[^<>&\d])\d?>>?\s*([^\s;&|<>]+)|\btee\s+(?:-a\s+)?([^\s;&|<>]+)/g;
		for (const m of sh.matchAll(re)) {
			if (m[1]) {
				made.push(...m[1].trim().split(/\s+/).filter((x) => !x.startsWith("-")).map((x) => jobRel(x.replace(/^["']|["']$/g, ""))));
				continue;
			}
			const target = (m[2] ?? m[3]).replace(/^["']|["']$/g, "");
			if (!target.includes("/") || /^[/$~&]|^\/dev\//.test(target)) continue;
			const dir = posix.dirname(jobRel(target));
			if (dir === "job" || dir === ".") continue;
			if (made.some((d) => dir === d || dir.startsWith(`${d}/`))) continue;
			if (have.some((h) => h.startsWith(`${dir}/`))) continue;
			errs.add(`stage command writes ${target}, but folder ${dir.replace(/^job\//, "")}/ is not in the bundle and no earlier \`mkdir -p\` makes it (bash fails at once): add mkdir -p before it`);
		}
	}
	return [...errs];
}

export function imageSize(file) {
	const fd = openSync(file, "r");
	try {
		const b = Buffer.alloc(512 * 1024);
		const n = readSync(fd, b, 0, b.length, 0);
		if (n > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
		if (n > 30 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
			const k = b.toString("ascii", 12, 16);
			if (k === "VP8X") return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
			if (k === "VP8L") { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
			if (k === "VP8 ") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
		}
		if (b[0] === 0xff && b[1] === 0xd8) {
			for (let i = 2; i + 9 < n; ) {
				if (b[i] !== 0xff) { i++; continue; }
				const m = b[i + 1];
				if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
				if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
				i += 2 + b.readUInt16BE(i + 2);
			}
		}
		return null;
	} finally {
		closeSync(fd);
	}
}
export function bigImages(entries, limitMp = BIG_MP) {
	const warns = [];
	for (const [rel, abs] of local(entries).filter(([rel]) => IMG.test(rel))) {
		let s = null;
		try {
			s = imageSize(abs);
		} catch {}
		if (s && (s.w * s.h) / 1e6 > limitMp)
			warns.push(`${rel}: ${s.w}x${s.h} (${((s.w * s.h) / 1e6).toFixed(0)} MP) decodes to ~${Math.round((s.w * s.h * 4) / 2 ** 20)} MB per render worker (x every worker that draws it; a 32-worker pod can run out of memory): downscale to <= 8000 px`);
	}
	return warns;
}

/** A job with a host plan, or a host-led skill, rendered without --host renders black holds in the host windows. */
export function hostPlanWithoutHost({ entries, dir, skillDir }) {
	const found = [
		...local(entries).filter(([rel]) => basename(rel) === "cuts.json").map(([, abs]) => abs),
		...[dir && join(dir, "host/cuts.json"), dir && join(dir.replace(/-cloud$/, ""), "host/cuts.json"), dir && join(dirname(dir), "host/cuts.json")].filter((p) => p && existsSync(p)),
	];
	let led = false;
	try {
		const head = readFileSync(join(skillDir, "SKILL.md"), "utf8").split("\n").slice(0, 12).join("\n");
		led = /talking-head host|a host at a desk/i.test(head.match(/^description:.*$/m)?.[0] ?? "");
	} catch {}
	return { found: [...new Set(found)], led };
}

/** host.py check (rules, jump cuts) and host.py prescan (the take's own flashes in and at its windows) on this machine. */
async function hostScripts(o, add) {
	const py = o.python ?? ["python3"], hp = join(o.repo, "scripts", "host.py"), cuts = join(o.hostDir, "cuts.json"), host = join(o.hostDir, "host.mp4");
	const chk = await run(py[0], [...py.slice(1), hp, "check", cuts, "--length", String(o.seconds || 0), "--host", host], { timeout: 120_000 });
	if (chk.code !== 0) {
		const lines = firstLine(chk.stdout).filter((l) => l.startsWith("- "));
		if (lines.length) for (const l of lines) add.err(`host.py check: ${l.slice(2)}`);
		else add.note(`host.py check could not run here (${firstLine(chk.stderr).pop() ?? chk.code}); run it before rendering`);
	}
	if (o.noHostScan) return add.note("host prescan skipped (--no-host-scan)");
	let segs = [];
	try {
		segs = JSON.parse(readFileSync(cuts, "utf8")).segments ?? [];
	} catch {}
	const secs = segs.reduce((a, s) => a + (s.end - s.start) + 2, 0);
	o.log?.(`preflight: host prescan over ${segs.length} window(s), ${secs.toFixed(0)} s of host video (about ${Math.max(5, Math.round(secs / 40))} s)...`);
	const sc = await run(py[0], [...py.slice(1), hp, "prescan", cuts, "--host", host], { timeout: 300_000 });
	if (sc.code === "timeout") add.warn("host prescan took over 5 min and was stopped; run `host.py prescan` on a pod");
	else if (sc.code !== 0) {
		const l = firstLine(sc.stdout).find((x) => x.startsWith("HOST FLASHES"));
		if (l) add.err(`host take: ${l}`);
		else add.note(`host prescan could not run here (${firstLine(sc.stderr).pop() ?? sc.code}); scan on a pod: host.py prescan`);
	}
}

export async function preflight(o) {
	const errors = [], warnings = [], notes = [], checks = [];
	const add = { err: (x) => errors.push(x), warn: (x) => warnings.push(x), note: (x) => notes.push(x) };
	const fps = o.fps ?? 30;
	const entries = o.entries ?? [];

	const js = await checkJs(entries);
	errors.push(...js.map((e) => `syntax: ${e}`));
	checks.push(`js syntax (${jsToCheck(entries).length} files)`);
	const py = await checkPy(entries, o.python);
	errors.push(...py.errs.map((e) => `syntax: ${e}`));
	if (py.skipped) notes.push(`python syntax not checked: ${py.skipped}`);
	else checks.push("python syntax");
	if (o.kind === "stage") {
		if (o.cmd) {
			errors.push(...missingScripts(o.cmd, o.allEntries ?? entries));
			checks.push("command scripts present");
			errors.push(...kieInputErrors(o.cmd, o.allEntries ?? entries), ...redirectDirErrors(o.cmd, o.allEntries ?? entries));
			checks.push("stage inputs (kie sidecars, output folders)");
		}
		return { errors, warnings, notes, checks };
	}

	const fl = fetchList(entries);
	const lt = js.length ? { errs: [], warns: [], notes: ["load test skipped (fix the syntax errors first)"], edits: [] } : await loadTest(entries, o.skillDir, fl.outs);
	errors.push(...lt.errs);
	warnings.push(...lt.warns);
	notes.push(...lt.notes);
	checks.push("load test");

	errors.push(...fl.errs, ...missingRefs(entries, fl.outs));
	warnings.push(...fl.warns);
	checks.push("references + links");
	warnings.push(...bigImages(entries));
	checks.push("image sizes");

	if (!o.hostDir) {
		const h = hostPlanWithoutHost({ entries, dir: o.dir, skillDir: o.skillDir });
		if (!o.noHost && h.found.length) errors.push(`this job has a host plan (${h.found[0]}) but --host was not given: the host windows would render as black holds. Pass --host <job>/host (or --no-host when this render is faceless on purpose)`);
		else if (!o.noHost && h.led) errors.push(`${basename(o.skillDir)} is a host-led style but --host was not given: pass --host <job>/host (or --no-host when this render has no host on purpose)`);
	} else {
		let cuts = null;
		try {
			cuts = JSON.parse(readFileSync(join(o.hostDir, "cuts.json"), "utf8"));
		} catch (e) {
			errors.push(`host cuts.json unreadable: ${e.message}`);
		}
		if (cuts) {
			const fr = hostFrameErrors(cuts, fps);
			errors.push(...fr.errs);
			warnings.push(...fr.warns);
			checks.push("host frames");
			const ed = lt.edits[0];
			if (ed) {
				const ec = edgeCutErrors(cuts, ed.cuts, fps);
				errors.push(...ec.errs);
				warnings.push(...ec.warns);
				checks.push(`style cuts vs host edges (${ed.cuts.length} cut times from ${ed.rel})`);
			} else if (!js.length) notes.push("style cuts vs host edges not checked: the edit exposes no shot times (no edit.js with build() -> {shots: [{t0, t1}]}); compose's flash check and --fix-flashes still apply");
			await hostScripts({ ...o, fps }, add);
			checks.push("host.py check + prescan");
		}
	}
	return { errors, warnings, notes, checks };
}
