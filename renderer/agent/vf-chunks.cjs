// Shared chunk helper for skill engines' render.js (docs/KIT_WORKFLOW.md "Chunk cache"). Plain CommonJS, no
// dependencies, so any skill's render.js can load it. The pod agent puts its path in VF_CHUNKS (this file in the
// image, or the bundle's own .vf/chunks.cjs, which `vf footage` / `vf stage` ship); render.js falls back to its old
// code when VF_CHUNKS is unset (a Mac, an older pod).
//
//   const H = process.env.VF_CHUNKS && require(process.env.VF_CHUNKS);
//   H.progress(done, total)          print "VF_PROGRESS <done> <total>" (the agent turns it into pct + ETA)
//   H.encoderCap()                   concurrent chunk encoders: no cap (vCPUs) unless VF_MAX_ENCODERS
//   H.memJobs(perMB)                 chunk processes the pod's memory holds at perMB each
//   await H.renderChunks({...})      cached + parallel chunk render; returns the parts to join (see below)
//   await H.qaRanges({...})          a long `render.js qa` split into ranges, one process each (memory stays flat)
//
// Chunk cache: each chunk's key is the sha256 of its frame range + everything that draws in it (the edit's timed
// entries overlapping the range and their neighbours, the edit's untimed entries and scalars, the files they name,
// the engine's code, crf, ffmpeg's version). Kept on the pod (VF_CHUNK_DIR) and in storage under
// footage/chunks/<key>.mp4 (POST $CP_URL/agent/$JOB_ID/chunks, the job's own token), so a fix re-renders only the
// chunks it touches. Conservative: an entry the key cannot see into (a function or class instance without a `_vf`
// description from its factory) is keyed on a pod by its source plus the sha of the whole bundle ($VF_BUNDLE/.vf/files.json),
// so an unchanged bundle reuses every chunk on any pod while a change anywhere re-renders the chunks such code draws in;
// off a pod it makes that chunk uncacheable. When most chunks are, the caller's own partition is used exactly as before. VF_CHUNK_CACHE=0 or edit.chunkCache === false turns the cache off.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const progressOut = (done, total) => process.stdout.write(`VF_PROGRESS ${Math.round(done)} ${Math.round(total)}\n`);

function vcpus() {
  const n = Number(process.env.VF_THREADS);
  return n > 0 ? n : (os.availableParallelism ? os.availableParallelism() : os.cpus().length);
}
/** Concurrent chunk encoders: no cap by default (CLAUDE.md: never reduce render parallelism). A style that crashes
 *  (fathom hit an encoder EPIPE with 32 at once) sets VF_MAX_ENCODERS itself (owner 2026-12-07). */
function encoderCap(n = vcpus()) {
  const env = Number(process.env.VF_MAX_ENCODERS);
  return env > 0 ? env : n;
}
function memBytes() {
  let mem = os.totalmem();
  try { const m = fs.readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim(); if (/^\d+$/.test(m)) mem = Math.min(mem, +m); } catch {}
  return mem;
}
const memJobs = (perMB) => Math.max(1, Math.floor((memBytes() * 0.85) / (perMB * 1048576)));

// ---------------------------------------------------------------- keys
const sha = (x) => crypto.createHash('sha256').update(x).digest('hex');
const UNC = new Error('uncacheable');
const FILE_RE = /\.(mp4|mov|webm|mkv|m4v|png|jpe?g|webp|gif|avif|tiff?|wav|mp3|m4a|flac|aac|json|svg|ttf|otf|woff2?|glb|gltf|blend|exr|hdr)$/i;

let engineMemo = null;
/** sha of every file under the engine folder (render.js, lib/**, fonts...), node_modules aside. */
function engineHash(dir) {
  if (engineMemo && engineMemo.dir === dir) return engineMemo.h;
  const h = crypto.createHash('sha256');
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      const p = path.join(d, e.name), r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile()) h.update(r + '\0').update(fs.readFileSync(p)).update('\0');
    }
  };
  walk(dir, '');
  engineMemo = { dir, h: h.digest('hex') };
  return engineMemo.h;
}

let ffMemo = null;
const ffmpegVersion = () => ffMemo ?? (ffMemo = (() => { try { return execFileSync('ffmpeg', ['-version'], { encoding: 'utf8' }).split('\n')[0]; } catch { return 'unknown'; } })());

// File content hashes: the bundle's manifest shas when the agent wrote them ($VF_BUNDLE/.vf/files.json: path -> [sha,
// size], written just before the command ran; a file the command changed since is hashed), else hashed once per
// (path, size, mtime).
let bundleShas = null, bundleAt = 0;
const fileMemo = new Map();
function fileSha(abs) {
  if (bundleShas === null) {
    bundleShas = {};
    try {
      if (process.env.VF_BUNDLE) {
        const f = path.join(process.env.VF_BUNDLE, '.vf', 'files.json');
        bundleShas = JSON.parse(fs.readFileSync(f, 'utf8'));
        bundleAt = fs.statSync(f).mtimeMs;
      }
    } catch { bundleShas = {}; }
  }
  const st = fs.statSync(abs);
  if (process.env.VF_BUNDLE) {
    const rel = path.relative(process.env.VF_BUNDLE, abs).split(path.sep).join('/'), b = bundleShas[rel];
    if (Array.isArray(b) && b[1] === st.size && st.mtimeMs <= bundleAt) return b[0];
  }
  const k = `${abs}|${st.size}|${st.mtimeMs}`;
  if (!fileMemo.has(k)) {
    const h = crypto.createHash('sha256'), fd = fs.openSync(abs, 'r'), buf = Buffer.alloc(1 << 20);
    try { for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0; ) h.update(buf.subarray(0, n)); } finally { fs.closeSync(fd); }
    fileMemo.set(k, h.digest('hex'));
  }
  return fileMemo.get(k);
}

/** sha of the bundle's file list (path -> sha, size) written by the pod agent; null off a pod. */
const bundleMemo = new Map();
function bundleSha() {
  const b = process.env.VF_BUNDLE;
  if (!b) return null;
  if (!bundleMemo.has(b)) { let h = null; try { h = sha(fs.readFileSync(path.join(b, '.vf', 'files.json'))); } catch {} bundleMemo.set(b, h); }
  return bundleMemo.get(b);
}
/** Code the key cannot see into (a per-video closure, an untagged class instance): keyed with the whole bundle, or
 *  uncacheable when there is no bundle list. Its captured values come from the bundle's own code and files. */
function opaque(ctx) {
  const b = bundleSha();
  if (!b) throw UNC;
  ctx.files['#bundle'] = b;
}

/**
 * JSON-able form of a value for the key. tagged: inside an entry whose factory described itself (`_vf`), so a
 * function's source and a class instance's name are enough (its content arrived through the factory's args).
 */
function ser(v, ctx, tagged, depth, seen) {
  if (depth > 14) throw UNC;
  if (v === null || v === undefined || typeof v === 'boolean') return v ?? null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
  if (typeof v === 'string') {
    if (FILE_RE.test(v) && v.length < 1024) for (const base of ctx.bases) {
      const abs = path.resolve(base, v);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) { ctx.files[v] = fileSha(abs); break; }
    }
    return v;
  }
  if (typeof v === 'bigint') return `big:${v}`;
  if (typeof v === 'symbol') throw UNC;
  if (seen.has(v)) throw UNC; // a cycle
  seen.add(v);
  try {
    if (typeof v === 'function') {
      if (v._vf) return { _vf: ser(v._vf, ctx, true, depth + 1, seen) };
      if (!tagged) opaque(ctx);
      const src = Function.prototype.toString.call(v);
      if (/\[native code\]/.test(src)) throw UNC;
      return `fn:${src}`;
    }
    if (Array.isArray(v)) return v.map((x) => ser(x, ctx, tagged, depth + 1, seen));
    if (ArrayBuffer.isView(v)) return `bin:${sha(Buffer.from(v.buffer, v.byteOffset, v.byteLength))}`;
    const proto = Object.getPrototypeOf(v);
    const isTagged = tagged || !!v._vf;
    if (proto !== Object.prototype && proto !== null) {
      if (v._vf) return { _vf: ser(v._vf, ctx, true, depth + 1, seen) };
      if (v instanceof Map) return { map: ser([...v], ctx, isTagged, depth + 1, seen) };
      if (v instanceof Set) return { set: ser([...v], ctx, isTagged, depth + 1, seen) };
      if (v instanceof Date) return `date:${v.getTime()}`;
      if (!tagged) opaque(ctx);
      return `obj:${(v.constructor && v.constructor.name) || '?'}`;
    }
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = ser(v[k], ctx, isTagged, depth + 1, seen);
    return out;
  } finally {
    seen.delete(v);
  }
}

const timed = (x) => x && typeof x === 'object' && Number.isFinite(x.t0) && Number.isFinite(x.t1);

/**
 * Split an edit once: scalars + untimed entries (in every key) and timed arrays (sorted by t0) for the per-chunk part.
 * Returns null when the global part cannot be keyed (then nothing is cached).
 */
function prepareKeys(edit, o) {
  try { return prepareKeys1(edit, o); } catch (e) { console.log(`chunk cache: cannot key this edit (${e.message})`); return null; }
}
function prepareKeys1(edit, o) {
  const ctx = { bases: o.bases, files: {} };
  const global = {}, arrays = {};
  try {
    for (const k of Object.keys(edit).sort()) {
      const v = edit[k];
      if (k === 'chunkCache') continue;
      if (Array.isArray(v) && v.some(timed)) {
        const t = v.map((x, i) => ({ x, i })).filter(({ x }) => timed(x)).sort((a, b) => a.x.t0 - b.x.t0 || a.i - b.i);
        arrays[k] = t.map(({ x }) => x);
        const rest = v.filter((x) => !timed(x));
        if (rest.length) global[`${k}#untimed`] = ser(rest, ctx, false, 0, new Set());
      } else global[k] = ser(v, ctx, false, 0, new Set());
    }
  } catch (e) {
    if (e === UNC) return null;
    throw e;
  }
  return { base: sha(JSON.stringify({ v: 1, global, files: ctx.files, engine: engineHash(o.engineDir), ffmpeg: ffmpegVersion(), fps: o.fps, crf: o.crf ?? null, extra: o.extra ?? null })), arrays, bases: o.bases, memo: new Map() };
}

/** One chunk's key, or null when something drawing in it cannot be seen into. */
function chunkKey(pre, f0, f1, fps, pad = 1) {
  if (!pre) return null;
  const a = f0 / fps - pad, b = f1 / fps + pad;
  const ctx = { bases: pre.bases, files: {} }, parts = {};
  try {
    for (const [k, list] of Object.entries(pre.arrays)) {
      let lo = -1, hi = -1;
      for (let i = 0; i < list.length; i++) if (list[i].t0 < b && list[i].t1 > a) { if (lo < 0) lo = i; hi = i; }
      if (lo < 0) { parts[k] = []; continue; }
      // neighbours too: a shot's camera ease and dissolve depend on the next shot's transition
      const sel = list.slice(Math.max(0, lo - 1), Math.min(list.length, hi + 2));
      parts[k] = sel.map((x) => {
        if (!pre.memo.has(x)) {
          const c = { bases: pre.bases, files: {} };
          pre.memo.set(x, { s: ser(x, c, false, 0, new Set()), files: c.files });
        }
        const m = pre.memo.get(x);
        Object.assign(ctx.files, m.files);
        return m.s;
      });
    }
  } catch (e) {
    return null; // UNC, or anything unexpected: this chunk renders as before
  }
  return sha(JSON.stringify({ base: pre.base, f0, f1, parts, files: ctx.files }));
}

/**
 * Fixed chunk grid (independent of the pod's size, so another pod finds the same chunks): G-second steps (from the
 * video's length: 2-10 s, >= ~64 chunks), never cutting inside a `slow` frame range (a slowed clip's reader would
 * restart), which becomes a chunk of its own.
 */
function grid(total, fps, slow = []) {
  const dur = total / fps;
  const G = [2, 4, 6, 10].reverse().find((g) => dur / g >= 64) || 2;
  const step = Math.round(G * fps);
  const merged = [];
  for (const r of slow.map((r) => [Math.max(0, r[0]), Math.min(total, r[1])]).filter((r) => r[1] > r[0]).sort((x, y) => x[0] - y[0])) {
    const l = merged[merged.length - 1];
    if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else merged.push(r);
  }
  const parts = [];
  let at = 0;
  const fill = (a, z) => { for (let g = a; g < z; ) { const nx = Math.min(z, (Math.floor(g / step) + 1) * step); parts.push({ f0: g, f1: nx }); g = nx; } };
  for (const [a, z] of merged) { if (a > at) fill(at, a); parts.push({ f0: a, f1: z, slow: true }); at = z; }
  if (at < total) fill(at, total);
  return parts;
}

// ---------------------------------------------------------------- storage (pod only: CP_URL, JOB_ID, JOB_TOKEN)
const cpBase = () => (process.env.CP_URL && process.env.JOB_ID && process.env.JOB_TOKEN ? `${process.env.CP_URL.replace(/\/$/, '')}/agent/${encodeURIComponent(process.env.JOB_ID)}` : null);
async function remoteLinks(keys, log) {
  const base = cpBase();
  if (!base || !keys.length || typeof fetch !== 'function') return null;
  const out = { get: {}, put: {} };
  try {
    for (let i = 0; i < keys.length; i += 1000) {
      const r = await fetch(`${base}/chunks`, { method: 'POST', headers: { Authorization: `Bearer ${process.env.JOB_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ keys: keys.slice(i, i + 1000) }), signal: AbortSignal.timeout(60000) });
      if (!r.ok) { log(`chunk cache: storage not available (${r.status}); local cache only`); return null; }
      const j = await r.json();
      Object.assign(out.get, j.get), Object.assign(out.put, j.put);
    }
  } catch (e) { log(`chunk cache: storage not reachable (${e.message}); local cache only`); return null; }
  return out;
}
async function download(url, dest) {
  const r = await fetch(url, { signal: AbortSignal.timeout(10 * 60000) });
  if (r.status !== 200) return false;
  const tmp = `${dest}.${process.pid}.part`;
  fs.writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
  fs.renameSync(tmp, dest);
  return true;
}
/** PUT one chunk; 4 tries with backoff, each retry on a fresh signed link (links last an hour and a long render
 *  outlives the ones fetched at its start). The timeout follows the size: at least 2 min, 0.25 MB/s floor. */
async function upload(url, file, key) {
  const size = (() => { try { return fs.statSync(file).size; } catch { return 0; } })();
  for (let t = 1; t <= 4; t++) {
    try {
      if (t > 1) {
        await new Promise((r) => setTimeout(r, 2000 * 2 ** (t - 2)));
        const fresh = key ? await remoteLinks([key], () => {}) : null;
        if (fresh && fresh.put[key]) url = fresh.put[key];
      }
      const r = await fetch(url, { method: 'PUT', body: fs.readFileSync(file), signal: AbortSignal.timeout(Math.max(120000, Math.ceil(size / 250))) });
      if (r.status === 200) return true;
    } catch {}
  }
  return false;
}
/** How long the render waits at the end for chunk PUTs still running: 5 MB/s for what was queued, 2-3 min. The wait
 *  sits on the render's critical path (the join waits for it), and the cache only helps a later pod, so it stays short;
 *  most PUTs finish while later chunks render, and the retries with fresh links are what keep them stored. */
function putWaitMs(bytes) {
  return Math.min(180000, Math.max(120000, Math.ceil(bytes / 5000)));
}
/** Frames in a chunk file (stream header); null when it cannot be read. */
function frames(file) {
  try { return Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames', '-of', 'csv=p=0', file], { encoding: 'utf8' }).trim()) || null; } catch { return null; }
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

/**
 * Render a video's frames as chunks, reusing cached ones.
 *   o.edit, o.fps, o.total (frames), o.engineDir, o.editFile, o.crf, o.tmp (folder for this run's chunks)
 *   o.slow: [[f0, f1], ...] frame ranges never cut (each one chunk)
 *   o.fallback: () => [{f0, f1}, ...] the caller's own partition, used when the cache is off or cannot key most chunks
 *   o.renderOne(part) -> Promise: render frames part.f0..part.f1 into part.file (the caller's `chunk` process)
 *   o.jobs: chunk processes at once (already capped for memory); capped again by encoderCap()
 * Returns the parts in frame order, each with .file, for the caller's concat.
 */
async function renderChunks(o) {
  const log = o.log || ((...a) => console.log(...a));
  const progress = o.onProgress || progressOut;
  const fps = o.fps, total = o.total;
  const jobs = Math.max(1, Math.min(o.jobs || vcpus(), encoderCap()));
  const on = process.env.VF_CHUNK_CACHE !== '0' && o.edit.chunkCache !== false;
  const dir = process.env.VF_CHUNK_DIR || path.join(os.tmpdir(), 'vf-chunk-cache');
  let parts = null;
  if (on) {
    const t0 = Date.now();
    const pre = prepareKeys(o.edit, { engineDir: o.engineDir, fps, crf: o.crf, bases: [path.dirname(path.resolve(o.editFile)), process.cwd()], extra: o.extra });
    const g = grid(total, fps, o.slow || []);
    for (const p of g) p.key = chunkKey(pre, p.f0, p.f1, fps);
    const keyed = g.filter((p) => p.key).length;
    log(`chunk cache: ${keyed}/${g.length} chunks keyed in ${((Date.now() - t0) / 1000).toFixed(1)} s${pre ? '' : ' (the edit\'s untimed part cannot be keyed)'}`);
    if (keyed >= g.length / 2) parts = g;
  }
  if (!parts) parts = o.fallback().map((p) => ({ f0: p.f0, f1: p.f1 }));
  parts.forEach((p, i) => (p.file = path.join(o.tmp, `p${String(i).padStart(4, '0')}.mp4`)));
  let done = 0;
  const hits = [];
  if (parts.some((p) => p.key)) {
    fs.mkdirSync(dir, { recursive: true });
    const ok = (p, f) => { const n = frames(f); if (n === p.f1 - p.f0) { p.file = f; p.hit = true; return true; } fs.rmSync(f, { force: true }); return false; };
    for (const p of parts) if (p.key && fs.existsSync(path.join(dir, `${p.key}.mp4`))) ok(p, path.join(dir, `${p.key}.mp4`)) && hits.push(p);
    const miss = parts.filter((p) => p.key && !p.hit);
    const links = await remoteLinks(miss.map((p) => p.key), log);
    o._links = links;
    if (links) await pool(miss, 8, async (p) => {
      const f = path.join(dir, `${p.key}.mp4`);
      if (links.get[p.key] && (await download(links.get[p.key], f).catch(() => false)) && ok(p, f)) hits.push(p);
    });
    for (const p of hits) done += p.f1 - p.f0;
    log(`chunk cache: ${hits.length} of ${parts.length} chunks reused (${((done / total) * 100).toFixed(0)} % of frames)`);
  }
  progress(done, total);
  const todo = parts.filter((p) => !p.hit).sort((a, b) => (b.slow ? 5 : 1) * (b.f1 - b.f0) - (a.slow ? 5 : 1) * (a.f1 - a.f0));
  log(`rendering ${todo.length} chunks (${total - done} frames), ${jobs} at once (encoder cap ${encoderCap()})`);
  const puts = [];
  let putBytes = 0, stored = 0, failedPuts = 0;
  await pool(todo, jobs, async (p) => {
    await o.renderOne(p);
    done += p.f1 - p.f0;
    progress(done, total);
    if (p.key) {
      // keep it on this pod (a revision here reuses it) and in storage (another pod, a later job)
      const f = path.join(dir, `${p.key}.mp4`);
      try { fs.copyFileSync(p.file, `${f}.${process.pid}.part`); fs.renameSync(`${f}.${process.pid}.part`, f); } catch {}
      const url = o._links && o._links.put[p.key];
      if (url) {
        try { putBytes += fs.statSync(p.file).size; } catch {}
        // a replacement pod only finds chunks whose PUT finished: wait for them (sized to the bytes), never a fixed 120 s
        puts.push(upload(url, p.file, p.key).then((ok) => (ok ? stored++ : failedPuts++, ok), () => (failedPuts++, false)));
      }
    }
  });
  if (puts.length) {
    const wait = putWaitMs(putBytes);
    let timer;
    const r = await Promise.race([Promise.all(puts), new Promise((res) => { timer = setTimeout(() => res(null), wait); })]);
    clearTimeout(timer);
    const left = puts.length - stored - failedPuts;
    log(`chunk cache: ${stored} of ${puts.length} new chunks stored${failedPuts ? `, ${failedPuts} failed after 4 tries` : ''}${r ? '' : `, ${left} still uploading after ${Math.round(wait / 1000)} s (left running)`}`);
  }
  if (parts.some((p) => p.key)) prune(dir, new Set(parts.map((p) => p.key).filter(Boolean)), log);
  return parts;
}

/** Keep the local cache under VF_CHUNK_DIR_GB (default 20): oldest first, never a chunk of this render. */
function prune(dir, keep, log) {
  try {
    const max = (Number(process.env.VF_CHUNK_DIR_GB) || 20) * 2 ** 30;
    const all = fs.readdirSync(dir).filter((f) => /^[0-9a-f]{64}\.mp4$/.test(f)).map((f) => { const st = fs.statSync(path.join(dir, f)); return { f, size: st.size, at: st.mtimeMs }; });
    let total = all.reduce((a, x) => a + x.size, 0), n = 0;
    for (const x of all.sort((a, b) => a.at - b.at)) {
      if (total <= max) break;
      if (keep.has(x.f.slice(0, 64))) continue;
      fs.rmSync(path.join(dir, x.f), { force: true });
      total -= x.size;
      n++;
    }
    if (n) log(`chunk cache: ${n} old chunks removed from ${dir}`);
  } catch {}
}

// ---------------------------------------------------------------- qa in ranges
/**
 * `render.js qa` over a long video in one process held every shot's state and OOM'd (toyautopsy, exit 137): run it as
 * `node <script> qa <edit> <step> <from> <to>` per range, a few at once, and merge the lines. Problem lines are
 * "<what>  @ <times>"; each child's last line counts its problems. Returns the total.
 */
async function qaRanges(o) {
  const log = o.log || ((...a) => console.log(...a));
  const progress = o.onProgress || progressOut, say = o.print || ((l) => console.log(l));
  const rangeS = o.rangeS || 60, ranges = [];
  for (let a = o.from || 0; a < o.duration; a += rangeS) ranges.push([a, Math.min(o.duration, a + rangeS)]);
  const jobs = Math.max(1, Math.min(o.jobs || vcpus(), memJobs(o.perMB || 2800), ranges.length));
  const found = new Map();
  let total = 0, done = 0, failed = 0;
  progress(0, ranges.length);
  await pool(ranges, jobs, (r) => new Promise((res) => {
    const p = spawn(process.execPath, [o.script, 'qa', o.editFile, String(o.step), String(r[0]), String(r[1]), ...(o.args || [])], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', (c) => {
      if (c !== 0 && c !== 2) { failed++; log(`qa ${r[0]}-${r[1]} s exited ${c}`); }
      for (const l of out.split('\n')) {
        const m = /^(.*?)  @ (.*)$/.exec(l);
        if (m) { if (!found.has(m[1])) found.set(m[1], []); found.get(m[1]).push(m[2]); }
        const n = /^(\d+) layout problems/.exec(l);
        if (n) total += +n[1];
      }
      progress(++done, ranges.length);
      res();
    });
  }));
  for (const [k, ts] of found) say(`${k}  @ ${ts.join(' | ')}`);
  say(found.size ? `${found.size} layout problems` : failed ? `qa incomplete: ${failed} range(s) failed` : 'layout OK: no overlaps, everything inside the safe area');
  return found.size || (failed ? 1 : 0);
}

module.exports = { putWaitMs, progress: progressOut, vcpus, encoderCap, memJobs, renderChunks, qaRanges, grid, chunkKey, prepareKeys, engineHash, _ser: ser, UNC };
