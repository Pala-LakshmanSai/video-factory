// Regression (gs-amazon-1209, 2026-12-09): a float shot end like 316.90000000000003 closed a clip reader one frame
// before the compositor's "live" filter dropped the shot, so the next frame reopened the reader past the clip end
// ("FrameReader: no frames decoded"). Every skill engine's live filter must use the same epsilon as its close test.
// Reads the synced skills (~/.claude/skills/*/engine/lib/compositor.js); runs with `node --test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = process.env.VF_SKILLS_DIR || path.join(os.homedir(), '.claude', 'skills');
const files = fs.existsSync(root)
  ? fs.readdirSync(root).map((d) => path.join(root, d, 'engine', 'lib', 'compositor.js')).filter((f) => fs.existsSync(f))
  : [];

for (const file of files) {
  test(`float shot end does not reopen a closed reader: ${path.basename(path.dirname(path.dirname(path.dirname(file))))}`, () => {
    const src = fs.readFileSync(file, 'utf8');
    const lives = [...src.matchAll(/shots\.filter\(\(s\) => ([^)]*?t >= s\.a0 && t < s\.a1[^)]*?)\)/g)].map((m) =>
      new Function('s', 't', `return ${m[1].replace(/\(s\.layer \|\| 'main'\) === 'main' && |s\.layer === 'ghost' && /g, '')};`));
    const close = src.match(/if \(\(\(?f \+ 1\) \/ FPS (>= s\.a1[^)]*)\)/);
    assert.ok(lives.length && close, 'live filter / close test not found (engine changed shape: update this test)');
    const closed = new Function('f', 'FPS', 's', `return (f + 1) / FPS ${close[1]};`);
    for (const FPS of [24, 25, 30, 60]) for (const a1 of [316.90000000000003, 0.1 + 0.2, 12.300000000000001, 47.99999999999999]) {
      const s = { a0: a1 - 2, a1 };
      for (let f = Math.floor(s.a0 * FPS); f < Math.ceil(a1 * FPS) + 2; f++)
        for (const live of lives) assert.ok(!(closed(f - 1, FPS, s) && live(s, f / FPS)), `shot a1=${a1} @${FPS} fps: frame ${f} live after its reader closed`);
    }
  });
}
