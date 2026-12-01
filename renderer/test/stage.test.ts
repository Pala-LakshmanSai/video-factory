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
import { checkManifest, collectReturns, runCmd, uploadReturns } from "../agent/footage.ts";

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
