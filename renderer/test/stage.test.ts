// Style "stage": the command runs once, the files under `returns` are collected (sha256) and PUT to their links, also
// after a failure (whatever the command wrote before failing comes back).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { FootageManifest } from "../../packages/contract/src/index.ts";
import { checkManifest, collectReturns, runCmd, shareStyleRender, uploadReturns } from "../agent/footage.ts";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

function sink() {
	const got = new Map<string, Buffer>();
	const srv = createServer((req, res) => {
		const parts: Buffer[] = [];
		req.on("data", (c) => parts.push(c)).on("end", () => {
			got.set(req.url!.slice(1), Buffer.concat(parts));
			res.writeHead(req.method === "PUT" ? 200 : 405).end();
		});
	});
	return new Promise<{ base: string; got: Map<string, Buffer>; close: () => void }>((r) => srv.listen(0, () => r({ base: `http://127.0.0.1:${(srv.address() as { port: number }).port}`, got, close: () => srv.close() })));
}

const manifest = (cmd: string[]): FootageManifest => ({ v: 1, skill: "demo", cwd: "job", cmd, out: "", returns: ["out", "words.json", "missing.txt"], files: {} });

test("stage manifests: returns instead of out, still path-checked", () => {
	checkManifest(manifest(["true"]));
	assert.throws(() => checkManifest({ ...manifest(["true"]), returns: ["../x"] }), /returns/);
	assert.throws(() => checkManifest({ ...manifest(["true"]), returns: [] }), /returns/);
	assert.throws(() => checkManifest({ ...manifest(["true"]), returns: undefined, out: "" }), /unsafe path/); // footage still needs out
});

test("run, collect (dirs recursed, missing skipped, VF_BUNDLE set), upload once per distinct sha", async () => {
	const dir = mkdtempSync(join(tmpdir(), "vf-stage-"));
	mkdirSync(join(dir, "job"));
	writeFileSync(join(dir, "shared.txt"), "from --with");
	const script = 'mkdir -p out/sub && cp "$VF_BUNDLE/shared.txt" out/a.txt && echo same > out/sub/b.txt && echo same > words.json && echo ran';
	const r = await runCmd(dir, manifest(["bash", "-c", script]), () => {});
	assert.equal(r.code, 0, r.tail);
	const files = await collectReturns(join(dir, "job"), ["out", "words.json", "missing.txt"]);
	assert.deepEqual([...files.keys()].sort(), ["out/a.txt", "out/sub/b.txt", "words.json"]);
	assert.equal(files.get("out/a.txt")!.sha256, sha("from --with"));
	const s = await sink();
	try {
		const asked: string[][] = [];
		await uploadReturns(files, async (shas) => (asked.push(shas), Object.fromEntries(shas.map((h) => [h, `${s.base}/${h}`]))), () => {});
		assert.equal(asked.flat().length, 2); // b.txt and words.json share content
		assert.equal(s.got.get(sha("same\n"))!.toString(), "same\n");
		assert.equal(s.got.get(sha("from --with"))!.toString(), "from --with");
	} finally {
		s.close();
	}
});

test("a failing command reports its exit code and output tail; what it wrote is still collectable", async () => {
	const dir = mkdtempSync(join(tmpdir(), "vf-stage-"));
	mkdirSync(join(dir, "job"));
	const r = await runCmd(dir, manifest(["bash", "-c", "mkdir -p out && echo half > out/1.png && echo 'kie: 402' >&2 && exit 3"]), () => {});
	assert.equal(r.code, 3);
	assert.match(r.tail, /kie: 402/);
	assert.deepEqual([...(await collectReturns(join(dir, "job"), ["out"])).keys()], ["out/1.png"]);
});

test("vf stage bundles: --only/--exclude/--with layout, missing --only skipped, npm wrap, voice preset without a local model", async () => {
	// @ts-expect-error plain .mjs helper shared with scripts/vf.mjs
	const { stageBundle, voiceStage } = await import("../../scripts/footage-bundle.mjs");
	const job = mkdtempSync(join(tmpdir(), "vf-job-"));
	mkdirSync(join(job, "assets/cast"), { recursive: true });
	mkdirSync(join(job, "assets/cast/node_modules"), { recursive: true });
	writeFileSync(join(job, "assets/cast/a.png"), "a");
	writeFileSync(join(job, "assets/cast/node_modules/x.js"), "x");
	writeFileSync(join(job, "assets/cast/build"), "generated");
	const extra = join(job, "..", `lib-${Date.now()}`);
	mkdirSync(join(extra, "sfx"), { recursive: true });
	writeFileSync(join(extra, "sfx/boom.wav"), "b");
	const b = stageBundle({ job, skill: "demo", only: ["assets/cast", "audio/music"], exclude: ["build"], withs: [`${extra}=home/lib`], cmd: ["node", "x.mjs"], returns: ["assets/cut"], npm: true });
	assert.deepEqual([...b.files.keys()].sort(), ["job/assets/cast/a.png", "with/home/lib/sfx/boom.wav"]);
	assert.equal(b.manifest.cwd, "job");
	assert.deepEqual(b.manifest.cmd.slice(0, 2), ["bash", "-c"]);
	assert.deepEqual(b.manifest.cmd.slice(-2), ["node", "x.mjs"]);
	assert.throws(() => stageBundle({ job, skill: "demo", cmd: ["true"], returns: ["../up"] }), /relative to the job folder/);
	const audio = join(job, "vo.mp3");
	writeFileSync(audio, "v");
	const old = process.env.WHISPER_MODEL;
	process.env.WHISPER_MODEL = "/nonexistent/ggml-large-v3-turbo.bin";
	try {
		const skills = mkdtempSync(join(tmpdir(), "vf-skills-"));
		mkdirSync(join(skills, "gta/scripts"), { recursive: true });
		writeFileSync(join(skills, "gta/scripts/prepare_voice.py"), "");
		const v = voiceStage({ audio, job, skill: "doomsday", skillsRoot: skills, args: ["--script", audio] });
		assert.deepEqual(v.files.get("with/models/ggml-large-v3-turbo.bin"), { sha256: "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69", size: 1624555275 });
		assert.ok(v.files.has("skill/scripts/prepare_voice.py")); // doomsday uses gta's script
		assert.match(v.manifest.cmd[2], /prepare_voice\.py "\$VF_BUNDLE\/with\/in\/vo\.mp3" --job \. '--script' "\$VF_BUNDLE\/with\/in\/vo\.mp3"/);
		assert.deepEqual(v.manifest.returns, ["voiceover.wav", "analysis", "parts", "parts.json"]);
	} finally {
		process.env.WHISPER_MODEL = old;
	}
});

test("time limit: the command and its children are stopped, the result says so", async () => {
	const dir = mkdtempSync(join(tmpdir(), "vf-stage-"));
	mkdirSync(join(dir, "job"));
	const t0 = Date.now();
	const r = await runCmd(dir, manifest(["bash", "-c", "echo partial > words.json; sleep 30 & sleep 30; wait"]), () => {}, 1);
	assert.equal(r.timedOut, true);
	assert.ok(Date.now() - t0 < 10_000, "stopped near the limit, children included");
	const got = await collectReturns(join(dir, "job"), ["words.json"]);
	assert.equal(got.size, 1); // what it wrote before the limit still comes back
});

test("a file that cannot be uploaded is reported back; the rest are kept", async () => {
	const s = await sink();
	try {
		const dir = mkdtempSync(join(tmpdir(), "vf-stage-"));
		writeFileSync(join(dir, "ok.txt"), "ok");
		writeFileSync(join(dir, "bad.txt"), "bad");
		const files = new Map([["ok.txt", { abs: join(dir, "ok.txt"), sha256: sha("ok"), size: 2 }], ["bad.txt", { abs: join(dir, "bad.txt"), sha256: sha("bad"), size: 3 }]]);
		let asks = 0;
		const failed = await uploadReturns(files, async (shas) => (asks++, Object.fromEntries(shas.map((h) => [h, h === sha("bad") ? "http://127.0.0.1:1/refused" : `${s.base}/${h}`]))), () => {});
		assert.deepEqual([...failed], [sha("bad")]);
		assert.ok(s.got.has(sha("ok")));
		assert.equal(asks, 3); // the first batch + a fresh link for each retry of the failing file
	} finally {
		s.close();
	}
});

test("footage --host: the kept style render is stored once and recorded under its style key; nothing without one", async () => {
	const dir = mkdtempSync(join(tmpdir(), "vf-style-"));
	const key = "c".repeat(64);
	mkdirSync(join(dir, ".vf-style-cache"));
	writeFileSync(join(dir, ".vf-style-cache", `${key}.mp4`), "style video");
	const m: FootageManifest = { ...manifest(["true"]), returns: undefined, out: "job/final.mp4", style_key: key };
	const s = await sink();
	try {
		const recorded: string[][] = [], done = new Set<string>();
		const links = async (shas: string[]) => Object.fromEntries(shas.map((h) => [h, `${s.base}/${h}`]));
		const rec = async (k: string, h: string) => recorded.push([k, h]);
		assert.equal(await shareStyleRender(dir, m, links, rec, done, () => {}), sha("style video"));
		assert.equal(s.got.get(sha("style video"))!.toString(), "style video");
		assert.deepEqual(recorded, [[key, sha("style video")]]);
		assert.equal(await shareStyleRender(dir, m, links, rec, done, () => {}), null); // once per pod
		assert.equal(await shareStyleRender(dir, { ...m, style_key: "d".repeat(64) }, links, rec, new Set(), () => {}), null); // not rendered here
		assert.equal(await shareStyleRender(dir, { ...m, style_key: undefined }, links, rec, new Set(), () => {}), null);
		// a control plane without the route (not deployed yet): logged, never thrown
		const logs: string[] = [];
		const old = async () => {
			throw new Error("/style-cache: 404");
		};
		assert.equal(await shareStyleRender(dir, m, links, old, new Set(), (l) => logs.push(String(l))), null);
		assert.match(logs.join("\n"), /style render not stored .*404/);
	} finally {
		s.close();
	}
});

const linux = { skip: process.platform !== "linux" && "reads /proc" };

test("hang detector: a silent command using no CPU is stopped and reported as stalled", linux, async () => {
	const dir = mkdtempSync(join(tmpdir(), "vf-stage-"));
	mkdirSync(join(dir, "job"));
	const t0 = Date.now();
	const r = await runCmd(dir, manifest(["bash", "-c", "sleep 30 & sleep 30; wait"]), () => {}, 0, 2);
	assert.equal(r.stalled, true);
	assert.ok(Date.now() - t0 < 10_000, "stopped near the stall limit, children included");
});

test("hang detector: a silent command that is busy on the CPU is left alone", linux, async () => {
	const dir = mkdtempSync(join(tmpdir(), "vf-stage-"));
	mkdirSync(join(dir, "job"));
	const r = await runCmd(dir, manifest(["bash", "-c", "end=$((SECONDS+4)); while [ $SECONDS -lt $end ]; do :; done"]), () => {}, 0, 1);
	assert.equal(r.stalled, false);
	assert.equal(r.code, 0);
});
