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
