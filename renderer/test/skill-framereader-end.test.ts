// Regression (engine-fix-test-1209, 2026-12-09): a still or shot placed exactly on a clip's last frame (or at its end)
// decoded nothing and threw "FrameReader: no frames decoded". Every skill engine's FrameReader must back up and hold
// the clip's last frame instead (the coldfusion retry). Loads each synced engine (~/.claude/skills/*/engine/lib/media.js,
// aviation's ffmpeg.js) and reads a 2.9 s test clip at its end; needs ffmpeg and the engine's node_modules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = process.env.VF_SKILLS_DIR || path.join(os.homedir(), '.claude', 'skills');
const files = fs.existsSync(root)
  ? fs.readdirSync(root).flatMap((d) => ['media.js', 'ffmpeg.js'].map((f) => path.join(root, d, 'engine', 'lib', f)))
      .filter((f) => fs.existsSync(f) && /class FrameReader/.test(fs.readFileSync(f, 'utf8')))
  : [];
// engines without their own node_modules borrow a sibling engine's (@napi-rs/canvas, via util.js)
process.env.NODE_PATH = files.map((f) => path.join(f, '..', '..', 'node_modules')).filter((d) => fs.existsSync(d)).join(path.delimiter);
(require('node:module') as any)._initPaths();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fr-end-'));
const clip = path.join(dir, 'clip.mp4');
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30', '-t', '2.9', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', clip]);

for (const file of files) {
  const name = path.basename(path.dirname(path.dirname(path.dirname(file))));
  test(`a read on the clip's last frame holds that frame: ${name}`, async () => {
    const { FrameReader } = require(file);
    for (const srcIn of [2.9 - 1 / 30, 2.9, 0.1 * 29]) {
      const r = new FrameReader(clip, srcIn, 3);
      try {
        for (let i = 0; i < 3; i++) assert.equal((await r.next()).length, r.frameBytes, `srcIn ${srcIn} frame ${i}`);
      } finally { r.close(); }
    }
  });
}
