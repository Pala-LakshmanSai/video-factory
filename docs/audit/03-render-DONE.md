# 03 render fixes: DONE (2026-12-11)

Scope: 03-render-delivery.md fix list items 1-11 and 19, plus the double-crop bug (04 F1) and owner prefs #208/#209,
in skill files only. Repo code untouched, nothing committed (skills sync by themselves).
Files changed: `~/.claude/skills/doomsday/scripts/render_edit.py` (installed), `doomsday/templates/build_edit.py`
(new), `doomsday/SKILL.md` (steps 4-5); `gta/scripts/render_on_pod.py` + new `gta/scripts/part_cache.py`,
`gta/PROMPT-TEMPLATE.md`; `paper-style/scripts/render_on_pod.py` + `part_cache.py` (identical copies),
`paper-style/engine/render.js`.

## Results
| Test | Old render_edit.py | New |
|---|---|---|
| slice A, 88.8 s of doomsday-1211 (21 shots, 3 cards, pill, stills), this PC 8 cores, cold | 15 min 34 s | 3 min 45 s (measure 3 s, segments 45 s, text 131 s*, ranges+audio 45 s, join 0.5 s) |
| same, everything cached (retry / same pod) | (segments only) | 2.4 s (10/10 ranges + audio reused, join only) |
| slice B, 23 s with the i180 film insert + quote card | 1 min 29 s | 1 min 34 s* |
| RunPod, slice A (job j_d427dfb7fe37448f), whole job incl. boot | (22:46 video took ~50 min) | 1.5 GPU-min, $0.024, pct rose during the render (VF_PROGRESS) |
| RunPod, same bundle on a NEW pod (j_4c4322825aaf4c04) | - | 1.7 GPU-min, byte-identical preview (same sha). I could not read the pod log to count chunk-store hits |
| RunPod, final installed code + catalog + a reused-source shot (j_3f0eff63ec754194) | - | OK, preview checked by eye; 5.7 GPU-min because it sat in preview_ready while this agent was stopped |
\* Locally the text is drawn one Chrome launch per PNG: desktop Chrome on Windows crashes its page under DevTools
(Inspector.targetCrashed / "Unable to capture screenshot"), so every worker falls back cleanly. Whether the
one-Chrome-per-worker path engages on the pod's headless shell is not confirmed from a log; either way the pod
render of the 89 s slice took about a minute.
Estimate for a 22-min doomsday on a 32-vCPU pod: segments ~2-3 min, text ~1-2 min, ranges+audio ~2-3 min in
parallel, join seconds: ~6-9 min instead of ~50 (fixes 1-8 as the audit predicted); a retry or replacement pod: join
only if the ranges reached the store.

Look vs old (PSNR per frame, old shifted by one frame, see "found in testing"): identical except (a) the b194/b178
clips, which no longer get the double crop (the intended fix: old was 1.25-1.35x over-zoomed), (b) the subscribe pill
window (cursor/fade on exact frame times, < 1 frame), (c) loudness -14.3 LUFS / -1.4 dBTP (old -18.2 LUFS before the
pod's own -14 pass). Captions, cards, quote card, tags, pops, graphics, stills: same pixels.
Failed test job: j_440d89abe2234bea (my bug, fixed): a `reuse` shot's per-frame scale left SAR 2332:2331 and the
range concat refused it; reuse shots now end in setsar=1 and every range input is setsar=1.

## Changes (fix list item -> what changed)
doomsday `scripts/render_edit.py` (one file; edit.json format unchanged, every old edit renders):
1. **Chunked back half.** The timeline is cut at shot starts into ranges of ~20 s (`clamp(total/64, 6, 20)` s, never
   inside the subscribe pill). Each range is one ffmpeg: its segments (one input each, concat filter, exact frame times) + its text
   frames as PNG image2 runs (`-itsoffset`, `overlay eof_action=pass`, same as the old clips minus the qtrle step) +
   the pill if it falls there, encoded x264 veryfast crf 17 video-only. Ranges run in parallel
   (min(VF_THREADS, memory/900 MB)), together with the audio mix; then `concat -c copy` + the AAC track muxed once
   (`-movflags +faststart`). The qtrle clips and the 41k-frame single final pass are gone.
2. **Pill/cursor inputs** are `-loop 1 -t 3.9 -itsoffset <start>` in the one range that holds the pill (frames on the
   same absolute 1/25 s grid and the same rounded constants as the old full-length loops), not 4 full-length loops.
3. **Cache (pref #169).** Keys: segment = sha256 of its ffmpeg argv with every input file replaced by its content sha
   (bundle manifest shas on a pod) + ffmpeg version, no paths; range = its segment keys + text frame layout (PNG names
   = md5 of the HTML) + text look (CSS, font sha, Chrome version) + pill filter + encoder args; audio = the mix argv
   key + segment keys. Files `<key>.mp4` in `$VF_CHUNK_DIR` (pod) or `<out>/cache`, and in the job's chunk store
   (POST `$CP_URL/agent/$JOB_ID/chunks`, the vf-chunks.cjs protocol; PUT as soon as each piece is done, 4 uploads at
   once, up to 300 s wait at the end). A run first looks up ranges + audio; only missing ranges need their segments
   and overlay frames; a fully stored video only joins. Local cache pruned to VF_CHUNK_DIR_GB (20).
4. **VF_PROGRESS done total** printed per segment, overlay frame (weight 6), range and the audio.
5. **Dark-shot QA in the pool** right after the segments (parallel decodes), skipping shots under a card or black.png
   (intended black), so its lines are real problems only.
6. **bars() / audio probe / catalog in the pool** before commands are built (was serial inside the command loop).
7. **Still shots blur once:** `trim=end_frame=1 -> scale, gblur, eq -> loop` for the fill; the zooming foreground is
   unchanged.
8. **One Chrome per worker** (min(VF_THREADS, 16)) drawing many PNGs over the DevTools protocol (stdlib websocket),
   same flags; on any Chrome/CDP failure that worker falls back to the old one-launch-per-PNG draw. Chrome is killed
   with its whole process tree. Every PNG is normalised to RGBA (an opaque card PNG is RGB; a pixel-format change
   inside an image sequence made ffmpeg rebuild the filter graph mid-range).
9. **Loudness:** the mix's loudnorm is now I=-14:TP=-1.5:LRA=11 (was -18), pref #72's level. The pod's
   normalizeLoudness still always re-measures and re-encodes the AAC (renderer/engine/ffmpeg.ts has no "already within
   0.3 LU" skip): repo owner, add that skip to make the agent pass a no-op.
10. **catalog:** `"catalog": "<dir>"` now also works for vf-source clip folders: a clip with no
    `<dir>/<stem>/shots.json` is scene-detected once (scene > 0.2, shots < 0.25 s dropped, gta catalog.py's format)
    in the pool on the pod, so fit_to_source keeps every shot inside one source shot.
11. **Intended black for the checks:** writes `<out stem>.expect.json` next to the video:
    `{"v":1, "black": [[t0,t1],...] (cards + black.png shots, merged), "inserts": [[t0,t1],...]}`. Repo owner:
    renderer/agent/checks.ts can drop black runs inside these windows (not done here: repo code).
- **Double-crop bug (04 F1):** a `<src>.crop` pin is ignored when the clip's `<src>.json` sidecar has `crop` (vf-source
  baked it at fetch); it prints `<file>: cropped at fetch (...); its .crop pin is ignored`. Letterbox detection still
  runs on such clips (in memory, the pin file is left alone).
- **Frame-exact picture and text (found in testing):** each segment's video starts ~21 ms (0.64 frame) late in the
  concat demuxer (AAC priming), so the old final pass showed every picture frame and every text one frame (33 ms) late
  against the voice, and the text sometimes a second frame late. Ranges now take each segment as its own input,
  `setsar=1,setpts=N/30/TB,tpad=clone,trim=end_frame=<planned>` (a segment whose source runs out holds its last frame,
  as the old frame-rate conversion did, and prints `QA shot ...: the source ends N frame(s) early`), join them with the
  concat filter and `settb=1/30`, so every shot and text lands on its planned frame. Opaque card PNGs are converted to
  RGBA (a format change inside an image sequence rebuilt the filter graph mid-range and lost frames).
- **Owner prefs #208/#209 (coordinator note):** render_edit.py takes `"reuse": true` on a clip shot: a slow push-in from
  1.08x + a cooler, harder grade (setsar=1) on top of the style grade. The build template plays a clip that covers its
  beat at normal speed (only shorter clips are slowed >= 0.6x or held), and marks every reuse of a source: the merged
  footage entry's `reuse: <n>` / `needs_overlay: true` (vf-source `ranges.py merge`, 2nd+ beat of a source), or an
  earlier group with the same provider+cid/id/page; each gets `reuse` + an animated device (leak/glitch/flash/
  leak_cool). It warns when drawn cards exceed 10 % of the runtime (doomsday-1211 inputs: 22 %, 73 reuses).

doomsday `templates/build_edit.py` (new) and `SKILL.md` steps 4-5:
- The build template (copy into the job, fill TODO tables): numeric final-timeline times shifted by inserts, clip
  groups / held stills / devices / drawn cards over black.png as in doomsday-1211, `"catalog": "assets/catalog"`, and
  no `.crop` pin on a clip vf-source cropped at fetch (stale pins on such clips are deleted; pins only via `PINS`).
  Tested on a scratch copy of doomsday-1211 (beats/footage/words + clips): 317 shots, 66 cards, 31 of 32 pins removed
  (only i191's real letterbox pin kept), catalog set.
- SKILL.md step 4 points at the template and explains catalog + the double-crop rule; step 5 describes the new render
  (ranges, cache, VF_PROGRESS, expect.json).

gta + paper-style (item 19):
- `scripts/render_on_pod.py` (identical in both): the render (npm installs + render.sh) runs inside the new
  `scripts/part_cache.py`, shipped with each stage as `with/part_cache.py`. It keys the part on the shipped files'
  shas ($VF_BUNDLE/.vf/files.json) + command + output name + ffmpeg version; if the job's chunk store already holds that
  part (lost pod, SLOW_UPLINK rerun, a retry) it is downloaded instead of rendered; otherwise it renders and stores it.
  Prints VF_PROGRESS 0 1 / 1 1 around it (the run's own VF_PROGRESS lines pass through). Falls back to plain
  `bash render.sh` when the helper is absent. Tested locally (no bundle, and a fake bundle without CP_URL).
- render_on_pod.py no longer falls back to rendering on this computer when RunPod does not run the part (CLAUDE.md /
  pref #124 and both SKILL.md files already said "never here"); `--local` stays for tests. **aviation** has the same
  file ("keep them identical"): not changed here (not in my scope); copy gta's render_on_pod.py + part_cache.py there.
- paper-style `engine/render.js`: with VF_CHUNKS set (every pod) the video render goes through `H.renderChunks`
  (shared chunk cache + VF_PROGRESS); key = frame range + project folder file shas (engine/, outputs excluded) + words +
  from/to/scale/fmt/preset + engine code (engineHash) + crf. One Chrome page per worker is reused across chunks (no
  launch per chunk). ffmpeg errors now fail the render instead of passing silently. Without VF_CHUNKS: old behaviour.
  Tested locally with the demo project (4 s, scale .25): first run 120 frames rendered, second run 100 % reused.
- gta `PROMPT-TEMPLATE.md`: the sealed run's render prints `VF_PROGRESS <frames done> <total>` every ~30 frames (gta
  run code is per run; its reference render.mjs is a style file I did not touch).

## Open items for other owners
- checks.ts (repo): read `<out stem>.expect.json` and drop black runs inside its `black` windows (doomsday-1211: the
  104 black runs are mostly cards); its cut-pair list still includes source flicker inside one shot (slice A 25.7-26.6 s,
  present in the old render too).
- aviation (not mine): copy gta's `render_on_pod.py` + `part_cache.py` (the file says keep the three identical).
- R2 size: doomsday now stores segments (~22 MB/min) and ranges (~same) per render, ~1 GB for a 22-min video; chunk gc
  deletes after 7 days. `VF_DD_SEGMENTS_REMOTE=0` keeps segments local only (ranges + audio still stored).
- jobs/doomsday-1211 was not touched. Its edit.json has no `catalog`; a rebuild from the template adds it. A re-render
  with the installed renderer also drops the double crop on its 31 fetch-cropped clips.

## Aviation port (2026-12-11)
Skill files only (no repo code, gta/doomsday/paper-style/vf-source/vf-workflow untouched, nothing committed).
Changed in `~/.claude/skills/aviation`:
- `scripts/render_on_pod.py`: gta's version (render runs inside part_cache.py, no local fallback: RunPod twice -> stop with
  the log, no repo -> stop; `--local` for tests only), plus `own_skill()`: new_run.py copies this file into
  `<runs>/<run>/`, where the old default `--skill` was the runs folder's name ("aviation-runs"), so a sealed run's
  render never shipped `with/AviationSoundLibrary` and looked for part_cache.py only in gta. Now aviation-runs -> aviation,
  gta-runs -> gta, paper-runs -> paper-style. **gta and paper-style should take this copy** (keeps the three identical).
- `scripts/part_cache.py` (new): gta's file plus a `User-Agent` on the chunk-store POST. **Found on the pod:** Cloudflare
  answers 403 to Python's default "Python-urllib" agent (`[part] chunk store not reachable (HTTP Error 403: Forbidden)`;
  checked from here: curl 401, urllib 403, urllib with a UA 401), so gta's/paper-style's part cache never reached the store.
  **gta + paper-style part_cache.py and doomsday render_edit.py (`Store`, line ~185, same urllib POST) have this bug**:
  add `"User-Agent": "vf-part-cache/1"` (or any UA) to their POST headers (likely why doomsday's chunk hits could not be seen).
- `engine/render.js`: the chunk key (`extra`) now includes a sha of `<run>/reference/fonts`. lib/util.js reads fonts from
  there, outside the engine folder that `engineHash` covers, so a pod reused font-less chunks after fonts were added
  (seen in testing: Times instead of Montserrat/Share Tech Mono). Output unchanged; existing aviation chunk keys change once.
- `PROMPT-TEMPLATE.md`: gta's `VF_PROGRESS <frames done> <total>` sentence (new_run.py still parses it); `SKILL.md` "Part
  render" line: no local fallback, part_cache + VF_PROGRESS.
Other skills: only gta, aviation and paper-style have render_on_pod.py / part renders; all 26 kit engines
(`engine/render.js`) already render through `H.renderChunks` (chunk cache + VF_PROGRESS) via `vf footage`; no other
local render fallback found. Open: approved-look/code/render.js and existing run folders keep the old font-blind key.

Tests (fixture: 2 s run folder, aviation engine copy, graphics-only edit + a one-sfx library cue sheet, reference/fonts):
| Test | Result |
|---|---|
| local `--local`, old vs new render_on_pod.py (and new with a fake `$VF_BUNDLE` so part_cache + `with/AviationSoundLibrary` run) | broll.mp4 byte-identical (md5 324fc5a5...), contact sheets identical; old run twice also identical (deterministic). New prints `VF_PROGRESS 0 1` ... engine lines ... `1 1` |
| run-folder copies in aviation-runs / gta-runs / paper-runs | skill aviation / gta / paper-style, own part_cache.py found |
| no repo; fake repo whose vf.mjs fails | exits with the pref #124 message, render.sh never runs here |
| local render through vf-chunks.cjs with the fonts key | renders, PSNR 59.5 dB vs old (encode only) |
| RunPod, the SKILL.md way (`render_on_pod.py <run>`), t_fa81a8f2d0044202 (cold pod, 194 s, $0.06) | OK, 120 frames 60 fps; job pct moved (stage_run 100 %) |
| RunPod before UA fix, captured pod log (t_35b2f2a22132418c) | part store 403; engine chunk cache reused stale font-less chunk |
| RunPod after UA fix: render_on_pod.py (t_43a81c0f1fe74e87) then same files again (t_faed5b6d98764ae4) | 2nd: `[part] broll.mp4: reused the stored render of this exact part (6897d18b4f68), no render needed`, same md5 |
| RunPod after the fonts key (t_959a6ea9fce541a0, 128 s, $0.035) | fonts drawn as locally, 120 frames, bed -27.0 LUFS like local (sound library shipped); PSNR 32 dB vs Windows only from Montserrat weight rendering (Windows vs Linux) |
Stage jobs (t_) finish on their own (no preview/approve step); the warm test workbench j_603908a15a204f6f was released.
Total pod cost of the tests about $0.11.

## Follow-up from the aviation port (main chat, 2026-12-11)
- Cloudflare answers 403 to Python's default "Python-urllib" User-Agent, so the chunk-store POST never worked from Python on pods.
  - doomsday `scripts/render_edit.py` ChunkStore POST now sends `User-Agent: vf-doomsday-render/1`, so the doomsday R2 range cache can actually be used on a retry or replacement pod (the earlier byte-identical second render could not have come from the store).
  - gta and paper-style `scripts/part_cache.py` and `render_on_pod.py` replaced with aviation's copies, which add the UA and `own_skill()`. The three skills' copies are byte-identical again (md5 checked).
  - py_compile passes. Backups: `C:\Users\palal\AppData\Local\Temp\claude\s\780181012227\scratchpad\bk-partcache`.
- No other Python script in the skills calls the control plane.
