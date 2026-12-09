// Style "footage": bundle download (sha-verified, kept across rounds), the skill command run, preview frames.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { FootageManifest } from "../../packages/contract/src/index.ts";
import { checkManifest, fetchBundle, previewFrames, runBundle } from "../agent/footage.ts";

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
// A tiny "skill": a python script that reads the job's edit and writes an mp4 with ffmpeg, using VF_THREADS.
const SCRIPT = Buffer.from(`import json, os, subprocess, sys
e = json.load(open(sys.argv[1]))
os.makedirs(os.path.dirname(e["out"]), exist_ok=True)
assert int(os.environ["VF_THREADS"]) >= 1
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=30:duration=" + str(e["seconds"]),
  "-c:v", "libx264", "-pix_fmt", "yuv420p", e["out"]], check=True)
print("wrote", e["out"])
`);
const EDIT = Buffer.from(JSON.stringify({ seconds: 2, out: "out/final.mp4" }));

function serve(files: Map<string, Buffer>) {
	const hits: string[] = [];
	const srv = createServer((req, res) => {
		const k = req.url!.slice(1);
		hits.push(k);
		const b = files.get(k);
		res.writeHead(b ? 200 : 404).end(b);
	});
	return new Promise<{ base: string; hits: string[]; close: () => void }>((r) => srv.listen(0, () => r({ base: `http://127.0.0.1:${(srv.address() as { port: number }).port}`, hits, close: () => srv.close() })));
}

test("manifest checks reject unsafe paths and bad argv", () => {
	const m = { v: 1, skill: "x", cwd: ".", cmd: ["python3"], out: "job/o.mp4", files: {} } as FootageManifest;
	checkManifest(m);
	assert.throws(() => checkManifest({ ...m, out: "../o.mp4" }), /unsafe path/);
	assert.throws(() => checkManifest({ ...m, files: { "/etc/passwd": { sha256: "0".repeat(64), size: 1 } } }), /unsafe path/);
	assert.throws(() => checkManifest({ ...m, cmd: [] }), /argv/);
	assert.throws(() => checkManifest({ ...m, cwd: "a/../.." }), /unsafe cwd/);
});

test("fetch, verify, keep across rounds, run, preview", async () => {
	const blobs = new Map([[sha(SCRIPT), SCRIPT], [sha(EDIT), EDIT]]);
	const s = await serve(blobs);
	try {
		const manifest: FootageManifest = {
			v: 1, skill: "demo", cwd: "job", cmd: ["python3", "../skill/render.py", "edit.json"], out: "job/out/final.mp4",
			files: { "skill/render.py": { sha256: sha(SCRIPT), size: SCRIPT.length }, "job/edit.json": { sha256: sha(EDIT), size: EDIT.length } },
		};
		const links = Object.fromEntries([...blobs.keys()].map((k) => [k, `${s.base}/${k}`]));
		const dir = mkdtempSync(join(tmpdir(), "vf-footage-"));
		const have = new Map<string, string>();
		await fetchBundle(dir, async () => ({ manifest, links }), have, () => {});
		assert.deepEqual(readFileSync(join(dir, "job/edit.json")), EDIT);
		assert.equal(s.hits.length, 2);
		await fetchBundle(dir, async () => ({ manifest, links }), have, () => {}); // same bundle again: nothing re-fetched
		assert.equal(s.hits.length, 2);
		const out = await runBundle(dir, manifest, () => {});
		assert.equal(out, join(dir, "job/out/final.mp4"));
		const frames = await previewFrames(out, 2, join(dir, "pv"), 4);
		assert.deepEqual([...frames.keys()], ["scene-1-0", "scene-1-1", "scene-1-2", "scene-1-3"]);
		for (const f of frames.values()) assert.equal(f[0], 0xff); // JPEG
		// A corrupted download is rejected (and retried with fresh links, then reported).
		blobs.set(sha(SCRIPT), Buffer.from("tampered"));
		await assert.rejects(fetchBundle(mkdtempSync(join(tmpdir(), "vf-footage-")), async () => ({ manifest, links }), new Map(), () => {}), /does not match/);
		// A failing command reports its output tail.
		await assert.rejects(runBundle(dir, { ...manifest, cmd: ["python3", "-c", "import sys; print('boom'); sys.exit(3)"] }, () => {}), /exited 3 \(vcpus [\s\S]*boom/);
	} finally {
		s.close();
	}
});

test("big files arrive as parts, are joined before the command, and are not fetched again", async () => {
	const big = Buffer.from("0123456789abcdefghij"), parts = [big.subarray(0, 8), big.subarray(8, 16), big.subarray(16)];
	const blobs = new Map(parts.map((b) => [sha(b), Buffer.from(b)]));
	const s = await serve(blobs);
	try {
		const files = Object.fromEntries(parts.map((b, i) => [`with/in/take.mp4.vfpart00${i}`, { sha256: sha(b), size: b.length }]));
		const manifest: FootageManifest = { v: 1, skill: "host", cwd: "job", cmd: ["true"], out: "", returns: ["x"], files };
		const links = Object.fromEntries([...blobs.keys()].map((k) => [k, `${s.base}/${k}`]));
		const dir = mkdtempSync(join(tmpdir(), "vf-footage-")), have = new Map<string, string>();
		await fetchBundle(dir, async () => ({ manifest, links }), have, () => {});
		assert.deepEqual(readFileSync(join(dir, "with/in/take.mp4")), big);
		assert.equal(existsSync(join(dir, "with/in/take.mp4.vfpart000")), false);
		await fetchBundle(dir, async () => ({ manifest, links }), have, () => {}); // next stage on the same pod
		assert.equal(s.hits.length, 3);
	} finally {
		s.close();
	}
});

test("normalizeLoudness: a quiet mix leaves at -14 LUFS, video copied, silent/no-audio files untouched", async () => {
	const { normalizeLoudness } = await import("../agent/footage.ts");
	const { must } = await import("../engine/ffmpeg.ts");
	const d = mkdtempSync(join(tmpdir(), "loud-"));
	const f = join(d, "a.mp4"), n = join(d, "n.mp4");
	await must("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=10:duration=6", "-f", "lavfi", "-i", "sine=f=440:d=6,volume=0.03[q];sine=f=90:d=6,volume=0.9,apulsator=hz=2:amount=1[p];[q][p]amix=normalize=0",
		"-c:v", "libx264", "-c:a", "aac", "-shortest", f]);
	await must("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=10:duration=2", "-c:v", "libx264", n]);
	await normalizeLoudness(f, () => undefined);
	await normalizeLoudness(n, () => undefined); // no audio: no-op, no throw
	const r = await must("ffmpeg", ["-hide_banner", "-nostats", "-i", f, "-af", "ebur128=peak=true", "-f", "null", "-"]);
	const i = Number(/I:\s+(-?[\d.]+) LUFS/.exec(r.stderr.slice(r.stderr.lastIndexOf("Summary")))?.[1]);
	const tp = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(r.stderr.slice(r.stderr.lastIndexOf("Summary")))?.[1]);
	assert.ok(Math.abs(i + 14) <= 0.7, `integrated ${i}`);
	assert.ok(tp <= -1.5, `true peak ${tp}`);
	const v = await must("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", f]);
	assert.equal(v.stdout.trim(), "h264");
});

test("normalizeLoudness: transient bursts the AAC encoder overshoots still leave at <= -1.5 dBTP, -14 LUFS", async () => {
	const { normalizeLoudness } = await import("../agent/footage.ts");
	const { must, truePeak } = await import("../engine/ffmpeg.ts");
	const f = join(mkdtempSync(join(tmpdir(), "loudtp-")), "b.mp4");
	// Decaying noise hits: from a -3.5 dB limiter ceiling the default AAC encode lands near +0.8 dBTP (found on a real mix).
	await must("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=10:duration=8", "-f", "lavfi", "-i", "aevalsrc='(random(0)*2-1)*exp(-20*mod(t,0.5))|(random(1)*2-1)*exp(-20*mod(t,0.5))':s=48000:d=8",
		"-c:v", "libx264", "-c:a", "pcm_s16le", "-shortest", f.replace(".mp4", ".mov")]);
	await must("ffmpeg", ["-v", "error", "-y", "-i", f.replace(".mp4", ".mov"), "-c:v", "copy", "-c:a", "aac", "-b:a", "320k", f]);
	await normalizeLoudness(f, () => undefined);
	const r = await must("ffmpeg", ["-hide_banner", "-nostats", "-i", f, "-af", "ebur128", "-f", "null", "-"]);
	const i = Number(/I:\s+(-?[\d.]+) LUFS/.exec(r.stderr.slice(r.stderr.lastIndexOf("Summary")))?.[1]);
	const tp = await truePeak(f);
	assert.ok(tp !== null && tp <= -1.5, `true peak ${tp}`);
	assert.ok(Math.abs(i + 14) <= 0.7, `integrated ${i}`);
});
