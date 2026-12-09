// scripts/preflight.mjs (vf footage / vf stage checks before any upload or pod), the host style-render reuse wrapper
// and the scoped session-start preferences. Unit level: temp folders only, no network, no pods.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// @ts-ignore plain JS modules
const P = await import("../../scripts/preflight.mjs");
// @ts-ignore plain JS module
const { hostWrapper, styleKeyOf } = await import("../../scripts/footage-bundle.mjs");
// @ts-ignore plain JS module
const { prefsSessionText, prefsText } = await import("../../scripts/prefs-text.mjs");

const tmp = () => mkdtempSync(join(tmpdir(), "vf-preflight-"));
const put = (dir: string, rel: string, body: string | Buffer) => {
	const f = join(dir, rel);
	mkdirSync(join(f, ".."), { recursive: true });
	writeFileSync(f, body);
	return f;
};
const has = (cmd: string, args: string[]) => {
	try {
		execFileSync(cmd, args, { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
};
const PY = has("python3", ["--version"]) ? ["python3"] : has("python", ["--version"]) ? ["python"] : null;

test("js syntax: an engine file that does not parse is named with its line; job scripts are checked, assets are not", async () => {
	const d = tmp();
	const entries = [
		["job/engine/lib/ok.js", put(d, "engine/lib/ok.js", "module.exports = 1;\n")],
		["job/engine/lib/bad.js", put(d, "engine/lib/bad.js", "const a = 1;\nconst b = ;\n")],
		["job/job/edit.js", put(d, "job/edit.js", "export const x = 1;\n")],
		["job/style/page.js", put(d, "style/page.js", "this is not js")], // a browser asset, not checked
	];
	assert.deepEqual(P.jsToCheck(entries).map(([r]: string[]) => r).sort(), ["job/engine/lib/bad.js", "job/engine/lib/ok.js", "job/job/edit.js"]);
	const errs = await P.checkJs(entries);
	assert.equal(errs.length, 1);
	assert.match(errs[0], /^job\/engine\/lib\/bad\.js:2: SyntaxError/);
});

test("python syntax: one process, the broken file and line", { skip: !PY }, async () => {
	const d = tmp();
	const r = await P.checkPy([["skill/scripts/a.py", put(d, "a.py", "x = 1\n")], ["skill/scripts/b.py", put(d, "b.py", "def f(:\n  pass\n")]], PY);
	assert.equal(r.skipped, null);
	assert.equal(r.errs.length, 1);
	assert.match(r.errs[0], /^skill\/scripts\/b\.py:1: SyntaxError/);
});

test("load test: edit.js build() gives the style cut times; a missing local file fails; a missing npm package is a note", async () => {
	const d = tmp();
	put(d, "job/picks.json", "{}");
	const ok = put(d, "job/edit.js", "const P = require('./picks.json');\nmodule.exports = { build: async () => ({ duration: 10, shots: [{ t0: 0, t1: 4 }, { t0: 4, t1: 10 }] }) };\n");
	let r = await P.loadTest([["job/job/edit.js", ok]], null);
	assert.deepEqual(r.errs, []);
	assert.deepEqual(r.edits[0].cuts, [0, 4, 10]);
	const d2 = tmp();
	const bad = put(d2, "job/edit.js", "require('./picks.json');\nmodule.exports = { build() {} };\n");
	r = await P.loadTest([["job/job/edit.js", bad]], null);
	assert.equal(r.errs.length, 1);
	assert.match(r.errs[0], /does not load: .*picks\.json/);
	const d3 = tmp();
	const pkg = put(d3, "job/edit.js", "require('@napi-rs/not-installed-here');\n");
	r = await P.loadTest([["job/job/edit.js", pkg]], null);
	assert.deepEqual(r.errs, []);
	assert.match(r.notes[0], /package @napi-rs\/not-installed-here is not installed/);
	const d5 = tmp(); // fathom's edit requires the engine's node_modules by path; the pod's npm install fills it
	const abs = put(d5, "job/edit.js", "require(__dirname + '/../engine/node_modules/@napi-rs/canvas');\n");
	r = await P.loadTest([["job/job/edit.js", abs]], null);
	assert.deepEqual(r.errs, []);
	assert.match(r.notes[0], /package @napi-rs\/canvas is not installed/);
	const d4 = tmp(); // a clip the pod fetches (inside-the-ranks-usa's fetch.json) is not an error here
	const pod = put(d4, "job/edit.js", "throw new Error('foot: no asset F01');\n");
	r = await P.loadTest([["job/job/edit.js", pod]], null, new Set(["F01.mp4"]));
	assert.deepEqual(r.errs, []);
	assert.match(r.notes[0], /needs F01\.mp4, which the pod fetches/);
});

test("host windows must sit on whole frames", () => {
	const r = P.hostFrameErrors({ segments: [{ start: 0, end: 3.0 }, { start: 12.345, end: 15 + 1 / 30 }] }, 30);
	assert.equal(r.errs.length, 1);
	assert.match(r.errs[0], /window 2 start 12\.345 s is not on a whole frame at 30 fps \(nearest 12\.3333\)/);
});

test("a style cut 0.3 s after a host out point (or before an in point) is an error; on the edge or inside the window is fine", () => {
	const cuts = { mode: "full", segments: [{ start: 0, end: 3 }, { start: 20, end: 24 }] };
	const r = P.edgeCutErrors(cuts, [3.3, 22, 24, 19.8, 30], 30);
	assert.equal(r.errs.length, 2);
	assert.match(r.errs[0], /3\.300 s is 0\.30 s after host window 1's out point 3/);
	assert.match(r.errs[1], /19\.800 s is 0\.20 s before host window 2's in point 20/);
	assert.deepEqual(P.edgeCutErrors(cuts, [3, 3.5, 20, 24, 24.45], 30).errs, []);
	// corner mode: only the full-screen intro counts
	assert.equal(P.edgeCutErrors({ mode: "corner", segments: [{ start: 0, end: 3 }, { start: 20, end: 24 }] }, [3.2, 24.2], 30).errs.length, 1);
	assert.match(P.edgeCutErrors(cuts, [3.01], 30).warns[0] ?? "", /not on whole frames/);
});

test("fetch list: expired signed links fail, soon-expiring ones warn, plain page links are fine", () => {
	const d = tmp();
	const now = Date.UTC(2026, 11, 7, 12);
	const amz = (date: string, s: number) => `https://x.r2.dev/a.mp4?X-Amz-Date=${date}&X-Amz-Expires=${s}&X-Amz-Signature=ab`;
	assert.equal(P.linkExpiry(amz("20261207T100000Z", 3600)), Date.UTC(2026, 11, 7, 11));
	assert.equal(P.linkExpiry("https://r.googlevideo.com/videoplayback?expire=1796650000&x=1"), 1796650000 * 1000);
	assert.equal(P.linkExpiry("https://www.dvidshub.net/video/960479"), null);
	const f = put(d, "job/fetch.json", JSON.stringify([
		{ url: "https://www.dvidshub.net/video/1", out: "assets/clips/F01.mp4" },
		{ url: amz("20261207T100000Z", 3600), out: "assets/clips/F02.mp4" },
		{ url: amz("20261207T113000Z", 3600), out: "assets/clips/F03.mp4" },
	]));
	const r = P.fetchList([["job/job/fetch.json", f]], now);
	assert.deepEqual([...r.outs].sort(), ["F01.mp4", "F02.mp4", "F03.mp4"]);
	assert.equal(r.errs.length, 1);
	assert.match(r.errs[0], /F02\.mp4 expired/);
	assert.equal(r.warns.length, 1);
	assert.match(r.warns[0], /F03\.mp4 expires in 30 min/);
});

test("clips edit.js names must ship or be fetched (a job that kept only the .json sidecars)", () => {
	const d = tmp();
	const e = put(d, "job/edit.js", "/** o.clip = 'vid/x.mp4' passes that clip */\n// e.g. 'vid/y.mp4'\nshot('vid/p_bowl.mp4'); shot(\"img/a.mp4\"); ref('h-pad.png'); shot('assets/clips/F01.mp4');\n");
	const a = put(d, "job/assets/img/a.mp4", "x");
	const errs = P.missingRefs([["job/job/edit.js", e], ["job/job/assets/img/a.mp4", a]], new Set(["F01.mp4"]));
	assert.equal(errs.length, 1);
	assert.match(errs[0], /names 1 clip\(s\).*vid\/p_bowl\.mp4/);
});

test("files the job's JSON names must ship or be fetched", () => {
	const d = tmp();
	const picks = put(d, "job/picks.json", JSON.stringify({ F01: { f: "F01.mp4", src: 3.2 }, F02: { f: "F02.mp4" }, P01: { f: "P01.jpg" } }));
	const clip = put(d, "job/assets/clips/P01.jpg", "x");
	const errs = P.missingRefs([["job/job/picks.json", picks], ["job/job/assets/clips/P01.jpg", clip]], new Set(["F01.mp4"]));
	assert.equal(errs.length, 1);
	assert.match(errs[0], /names 1 file\(s\) .*: F02\.mp4$/);
});

test("image headers: PNG / JPEG / WebP sizes; over 40 MP warns with the decoded size", () => {
	const d = tmp();
	const png = Buffer.alloc(33);
	png.writeUInt32BE(0x89504e47, 0);
	png.writeUInt32BE(9000, 16);
	png.writeUInt32BE(6000, 20);
	const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x04, 0x38, 0x07, 0x80, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
	const pf = put(d, "big.png", png), jf = put(d, "small.jpg", jpg);
	assert.deepEqual(P.imageSize(pf), { w: 9000, h: 6000 });
	assert.deepEqual(P.imageSize(jf), { w: 1920, h: 1080 });
	const w = P.bigImages([["job/a/big.png", pf], ["job/a/small.jpg", jf]]);
	assert.equal(w.length, 1);
	assert.match(w[0], /big\.png: 9000x6000 \(54 MP\) decodes to ~206 MB per render worker/);
});

test("a job with a host plan, or a host-led skill, without --host is an error (and --no-host allows it)", async () => {
	const d = tmp();
	put(d, "job/host/cuts.json", JSON.stringify({ segments: [{ start: 0, end: 3 }] }));
	const bundle = join(d, "job-cloud");
	const run = put(d, "job-cloud/run.sh", "echo\n");
	const skill = join(d, "skill");
	put(d, "skill/SKILL.md", "---\nname: x\ndescription: Makes a video with a faceless narrator.\n---\n");
	let r = await P.preflight({ kind: "footage", entries: [["job/run.sh", run]], dir: bundle, skillDir: skill });
	assert.equal(r.errors.length, 1);
	assert.match(r.errors[0], /has a host plan .*cuts\.json\) but --host was not given/);
	r = await P.preflight({ kind: "footage", entries: [["job/run.sh", run]], dir: bundle, skillDir: skill, noHost: true });
	assert.deepEqual(r.errors, []);
	put(d, "led/SKILL.md", "---\nname: y\ndescription: Makes a video - a host at a desk mic reacting to posts.\n---\n");
	r = await P.preflight({ kind: "footage", entries: [["job/run.sh", run]], dir: join(d, "elsewhere"), skillDir: join(d, "led") });
	assert.match(r.errors[0], /host-led style but --host was not given/);
});

test("style key: host files never change it; host wrapper renders the style once and reuses it after a host-only fix", { skip: !has("bash", ["-c", "true"]) || !PY }, () => {
	const m = { skill: "x", cwd: "job", cmd: ["bash", "run.sh"], out: "job/final.mp4" };
	const k1 = styleKeyOf(m, [["job/a.mp4", "1".repeat(64)], ["host/cuts.json", "2".repeat(64)]]);
	assert.equal(k1, styleKeyOf(m, [["host/cuts.json", "3".repeat(64)], ["job/a.mp4", "1".repeat(64)]]));
	assert.notEqual(k1, styleKeyOf(m, [["job/a.mp4", "4".repeat(64)]]));
	const d = tmp();
	mkdirSync(join(d, "job"));
	// a stand-in host.py: compose copies the style video and records its arguments
	put(d, "host/host.py", "import shutil, sys\nopen('compose.log', 'a').write(' '.join(sys.argv[1:]) + '\\n')\nshutil.copy(sys.argv[2], sys.argv[5])\n");
	put(d, "host/host.mp4", "h");
	put(d, "host/cuts.json", "{}");
	const script = hostWrapper("final.mp4", "../host", k1).replace(/python3 /g, `${PY![0]} `);
	const go = () => execFileSync("bash", ["-c", script, "host", "bash", "-c", "echo r >> renders.txt; echo style > final.mp4"], { cwd: join(d, "job"), env: { ...process.env, VF_BUNDLE: d } });
	go();
	go(); // the same style key on the same pod: the render is not run again
	assert.equal(readFileSync(join(d, "job/renders.txt"), "utf8"), "r\n");
	assert.equal(readFileSync(join(d, ".vf-style-cache", `${k1}.mp4`), "utf8").trim(), "style");
	assert.equal(readFileSync(join(d, "job/final.mp4"), "utf8").trim(), "style");
	assert.match(readFileSync(join(d, "job/compose.log"), "utf8"), /--fix-flashes/);
	// a stored render shipped in the bundle (host/style.mp4) wins on a fresh pod
	const d2 = tmp();
	mkdirSync(join(d2, "job"));
	for (const f of ["host.py", "host.mp4", "cuts.json"]) put(d2, `host/${f}`, readFileSync(join(d, "host", f)));
	put(d2, "host/style.mp4", "stored");
	execFileSync("bash", ["-c", script, "host", "bash", "-c", "echo r >> renders.txt; echo style > final.mp4"], { cwd: join(d2, "job"), env: { ...process.env, VF_BUNDLE: d2 } });
	assert.equal(readFileSync(join(d2, "job/final.mp4"), "utf8"), "stored");
	assert.equal(readFileSync(join(d2, "host/style.mp4"), "utf8"), "stored");
});

test("session start: global preferences in full, style ones as a one-line index; vf prefs <style> = global + that style", () => {
	const prefs = [
		{ id: 1, scope: "global", text: "Never overlap texts." },
		{ id: 2, scope: "wonny", text: "No music bed." },
		{ id: 3, scope: "wonny", text: "Posts at full height." },
		{ id: 4, scope: "doomsday", text: "Film dialogue inserts." },
	];
	const s = prefsSessionText(prefs);
	assert.match(s, /#1 Never overlap texts\./);
	assert.doesNotMatch(s, /No music bed/);
	assert.match(s, /style prefs: doomsday 1, wonny 2 — `node scripts\/vf\.mjs prefs <style>`/);
	assert.match(s, /FIRST STEP .*node scripts\/vf\.mjs prefs <style>/);
	const w = prefsText(prefs, "wonny");
	assert.match(w, /^global:\n {2}#1 Never overlap texts\.\nwonny:\n {2}#2 No music bed\.\n {2}#3 Posts at full height\.$/);
	assert.doesNotMatch(w, /doomsday/);
	assert.match(prefsText(prefs), /doomsday:\n {2}#4/); // no style: every scope, as before
	assert.match(prefsText(prefs, "gta"), /no preferences saved for style "gta"/);
});

test("missingScripts: a stage command naming a script the bundle lacks fails before upload (sheets.sh, 2026-12-06)", () => {
	const entries = [["job/edit.js", "/x"], ["job/fix.sh", "/x"], ["skill/scripts/catalog.py", "/x"], ["with/in/a.mp4", "/x"]];
	assert.deepEqual(P.missingScripts(["bash", "fix.sh"], entries), []);
	assert.deepEqual(P.missingScripts(["python3", "../skill/scripts/catalog.py", "."], entries), []);
	assert.deepEqual(P.missingScripts(["bash", "-c", "set -e; bash ./fix.sh && node edit.js > out.txt"], entries), []);
	assert.deepEqual(P.missingScripts(["bash", "-c", "python3 /app/tools/x.py; node $SKILL/r.js; bash *.sh; A=b.sh true"], entries), []);
	const e = P.missingScripts(["bash", "-c", "bash sheets.sh && python3 ../skill/scripts/nope.py"], entries);
	assert.equal(e.length, 2);
	assert.match(e[0], /sheets\.sh/);
	assert.match(e[1], /nope\.py/);
});
