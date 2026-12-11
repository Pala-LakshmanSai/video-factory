# Audit 03: render -> preview -> approve -> final -> delivery (2026-12-11)

Read-only audit. Case study: `jobs/doomsday-1211`, job j_cddbfe74d4674680 (22:46 video, 288 shots: 213 clip, 66 still,
9 rec; 130 shots with speed != 1; 43 cards; captions "all"; 2 inserts). Submitted 13:23 IST, preview_ready ~14:13.
No pod log of this job is on this machine (cloud/footage.log covers only the bundle upload), so the phase times below
are estimates from the code, two earlier doomsday runs and small local ffmpeg benchmarks, not pod measurements.
Skills paths are `~/.claude/skills/...` = `C:\Users\palal\.claude\skills\...`.

## 1. Why doomsday-1211 took ~50 min

The best evidence is history: doomsday-peggy (22:20, 633 shots, **no text overlays**) rendered on a CPU pod in
**7.5 min including the download** (docs/OPS_STATE.md:51-52). doom-heroes (17 min, with captions/cards) took ~40 min
(OPS_STATE.md:653). doomsday-1211 has `"captions": "all"` + 43 cards (edit.json). What adds time is the **text overlay
path and the single-process final pass**. The shot renders are not the problem.

How doomsday renders (`doomsday/scripts/render_edit.py`):

| Phase | Code | Parallel? | Cost for 22:46 (estimate) |
|---|---|---|---|
| Build shot commands; `bars()` cropdetect for each source without a `.crop` pin | 85-104, called from `fill()` 107-111 inside the serial loop 641-647 | **serial** | 265 of 297 sources have no `.crop` (only 32 pins exist in assets/foot). The clips are short (1.9-6 s), so this costs ~1-2 min of ffmpeg spawns |
| Shot segments (one ffmpeg + x264 veryfast crf 17 per shot) | 649-656, `workers = VF_THREADS` | yes (all vCPUs) | 41k frames spread over 288 processes: ~2-4 min. Slowed clips are plain `setpts` (135, no minterpolate), which is cheap. The 55 held stills run a full-frame `gblur=sigma=40` + `eval=frame` scale on **every frame** (141-146), even though the background never changes. That adds CPU, but it runs in parallel |
| Dark-shot QA: one ffmpeg decode per segment | 657-662 | **serial** | decodes all 22:46 again, one file at a time: ~2-3 min |
| Concat (copy) | 667-669 | - | seconds |
| Text track: one **headless Chrome launch per distinct overlay frame** | `render_html` 419-439, pool `max(8, VF_THREADS)` 540 | yes | ~1.5-2k word PNGs + card/quote/anim frames, ~1 s of Chrome each: ~1-3 min (and memory spikes on a 64-vCPU pod, where 64 Chromes start at once) |
| Text clips: PNG symlink sequence -> **qtrle ARGB .mov**, one clip per run of texts with gaps < 3 s | groups 571-577, encode 588-589 | **serial**, and qtrle is single-threaded | captions "all" turns nearly the whole 22:46 into 1-3 huge runs, so ~41k 1080p PNG decodes + qtrle encode in one thread. Local bench: 180 fps on static frames, slower on changing ones: **~5-10 min** |
| Audio mix (amix + loudnorm I=-18) | 744-745 | single | ~1 min |
| Final pass: picture + every text .mov overlaid (`-itsoffset`) + subscribe pill as **4 full-length `-loop 1 -t total` PNG inputs** + x264 veryfast crf 17 1080p | 695-697, 750-751 | **one ffmpeg** | x264 1080p30 does not use 32+ cores well, and each looped PNG is re-decoded every frame for the whole video. Local bench: 4 looped PNG inputs made a 600-frame pass **12.2 s vs 4.6 s** (2.6x slower). For 41k frames: **~10-20 min** |
| Agent: loudness pass to -14 LUFS (audio re-encode, video copy, up to 3 correction passes) | renderer/agent/footage.ts:157-170 | - | ~1-2 min |
| Agent: 540p preview + frame scan (one ffmpeg over the 1080p render) | renderer/agent/checks.ts:205-223, main.ts:248-263 | single | ~2-4 min |
| Preview upload to R2 + 12 JPEG frames | main.ts:255-259, 405 | - | <1 min on a good uplink |

Total: about 30-50 min of mostly serial work after pod boot (3-6 min for the 1.87 GB image) and the 641 MB bundle
download. The pod's vCPU count barely matters: the selector asks for the largest CPU size available, down to 16 vCPU
(control-plane/src/selector.ts:50-62, 114-115), but only the shot phase is parallel.

Other findings for this job:
- **No VF_PROGRESS** anywhere in render_edit.py (grep: 0 hits), so pct stayed 0 for 50 min. The agent already parses it
  (renderer/agent/footage.ts:247-251, progress.ts:6).
- **No chunk cache** (pref #169). render_edit.py has only a local per-segment cache keyed by
  md5(argv) + a `.key` marker file (642-656). It is lost with the pod, and it never covers the text track or the
  final pass.
- **fit_to_source never ran.** edit.json has no `"catalog"` key, so the code at 645-646 is skipped. Shots cross their
  source trailer's own cuts, which likely explains most of the **451 sub-0.4 s cut pairs and the 11 one-frame flashes**
  in qa/checks.json. footage-bundle.mjs already ships `catalog` shots.json files when the key is set (59-62, 68).
- **The 104 "black runs" are mostly cards by design.** The 43 cards are drawn on black (`.card{background:#000}`, and
  12.19 s radial-gradient cards), e.g. [386.5, 401] = the 12.19 s card at 386.48. The checks in checks.ts have no way to
  know which black is intended, so real problems get lost in the noise.
- **Encode settings:** segments use crf 17 veryfast (44-45), then the **whole picture is re-encoded** at crf 17 in the
  final pass (751). That is a second generation of loss and the slowest step. The agent then re-encodes the audio again
  for loudness (render_edit already loudnorms to -18 at 741; the agent changes it to -14).

## 2. Engines and styles: chunk cache and progress

`H.renderChunks` (renderer/agent/vf-chunks.cjs:297-385) prints VF_PROGRESS itself (28, 333, 338), so every engine that
uses it gets both.

| Style | Render path | Chunk cache (pref #169) | VF_PROGRESS | Speed notes |
|---|---|---|---|---|
| agent-flappy, atrium, aviation, born-in-lore, coldfusion, consumer-exposed, critical-latitude, englishman-in-new-york, fathom, good-steward, inside-the-ranks-usa, magnates-media, meidastouch, neo, oversimplified, steve-talks-food, tactical-genius, the-good-steward, the-ruling-room, the-washington-chronicle, toyautopsy, usa-counts, washington-minutes, wendover-productions, wonny (25) | `engine/render.js` -> `H.renderChunks` | yes | yes | fathom ~97 s cold render, 52 s warm (OPS_STATE.md:715-716); johnson-boo 19.5 min preview at +9 min (OPS_STATE.md:899-901). Slowed shots use minterpolate as one unbroken chunk each |
| **doomsday** | `scripts/render_edit.py` (Python, own ThreadPool) | **no** (local md5 segment cache only) | **no** | see section 1: ~50 min for 22:46 |
| **gta** | `scripts/render_on_pod.py` per part + `finish_part.py` / `join_parts.py` (folderBundle) | **no** | **no** | per-part pod jobs (86.8 s part in 2.2 min), so a failure re-renders only that part, but there is no cache inside a part |
| **paper-style** | same part scripts (Chrome/puppeteer engine) | **no** | **no** | 88 s part in 2.4 min |
| registry styles + flat2d kits | renderer/engine/render.ts `renderFinal` (in the agent) | n/a (scene previews, then the final render) | pct via `onProgress` (render.ts:32) | the image is stale for 5 registry styles (section 5) |
| vf stage commands (clean, voice, sound, ranges) | `runCmd` (footage.ts:194-284) | no | only where the command prints it | warm bench keeps the folder |

## 3. Render -> preview -> approve -> final -> delivery: failure, stall and double-work points

1. **The final reuses the preview render only on the same live pod.** `footageRender` caches `{sha, file}` in memory
   (main.ts:222-240), and `doFinal` calls it again (449-455). If the pod is lost while it waits in preview_ready
   (heartbeat_lost -> replacePod, watchdog.ts:149-152, MAX_REPLACEMENTS 2 at config.ts:56) or after a stall
   self-destruct (main.ts:363-367), the replacement renders everything again. For doomsday that is another ~50 min, since
   nothing reaches R2. For chunked engines it costs only the join, because the chunks are in R2.
2. **A render error retries on the same pod with a full re-run** (`attempt` -> cmd "retry", agent.ts:349-363). Chunked
   engines reuse local + R2 chunks. Doomsday reuses its local segments, but the text track (qtrle) and the final pass
   run again.
3. **A pod waiting in preview_ready bills until approve** (OPS_STATE.md:724). For a 50-min render the owner tends to
   approve late. Nothing frees the pod before approve while keeping the render file.
4. **The stall detector (900 s, footage.ts:179) is safe for doomsday's long silent ffmpeg passes,** because the check
   needs both no output and no CPU. Without VF_PROGRESS, though, the ETA can't show a hung-but-busy render either.
5. **The R2 preview upload is best effort.** previewVideo swallows errors (main.ts:261-262), so a slow uplink loses
   the 540p preview the QA agents need. The uncommitted diff makes it fail fast: the PUT timeout becomes
   max(60 s, size / 5 MB/s) (footage.ts diff). For a ~150-300 MB preview that is 60 s, so a 3 MB/s pod now **drops the
   preview** instead of waiting. Keep the floor for stage returns only, or give the preview its own retry. Signed links
   last 3600 s (control-plane/src/blobs.ts:13). R2's 5 GB single PUT is far above our sizes.
6. **Chunk uploads to R2 are raced against 120 s at the end** (vf-chunks.cjs:348-351). On a slow uplink, chunks drop
   out of the cache silently (only logged). That is safe, but cache hits are lost on the next pod.
7. **Drive final upload** is resumable with a reupload command that never re-renders (main.ts:414-447). drive_full and
   drive_auth hold or fail the job (agent.ts:184-215). That part works.
8. **~/Downloads delivery (pref #12) assumes a Mac.** The pref says "on the Mac's internal storage". Every skill says
   "Move to `~/Downloads/<video title>.mp4`" (e.g. agent-flappy SKILL.md:114, coldfusion:99, good-steward:137), and no
   script does it: a Claude session does it by hand. On this Windows machine `~` is `C:\Users\palal`, so that works,
   but titles routinely contain `?` (e.g. "How Did This Happen? The Challenger Explosion"), `:` or `"`, which are
   **illegal in Windows file names**. A trailing "..." before `.mp4` is fine, but Windows strips trailing dots from a
   name without an extension. There is no shared delivery helper to sanitize names (`? : " * < > |` -> safe
   look-alikes), avoid overwriting an earlier version, and check MAX_PATH. Pref #12 also needs rewording for Windows.
9. **Two loudness stages:** render_edit loudnorm I=-18 (741), then the agent goes to -14 (footage.ts:157-170). The
   result is correct but takes an extra decode/encode and up to 3 correction passes.

## 4. Open issues from docs/llm-handoff/10-RECENT-IMPROVEMENTS.md:60-70

| # | Issue | Status |
|---|---|---|
| 1 | Slow upload from a reused warm pod | **Fixed only in the uncommitted local diff**: `MIN_UPLINK_BPS` 5 MB/s + SLOW_UPLINK abort (renderer/agent/footage.ts), the pod not kept warm after SLOW_UPLINK (main.ts:294, 309), and `vf stage` reruns once on a fresh pod with `--cold` (scripts/vf.mjs ~359-365). Not on main, **not in the pinned image** (agent code ships in the image), and not pod-tested. Side effect on preview uploads: see 3.5 |
| 2 | host.mp4 round trip through the Mac (2.45 GB down/up) | **Not fixed.** Only the older `--voice` same-job shortcut exists (footage-bundle.mjs cleanStage). Stages still return host.mp4 to the job folder via `fetchStageFiles` (vf.mjs:454-465) |
| 3 | `--edl` relative path resolved against the repo | Fixed in the local diff (footage-bundle.mjs: resolves against the job folder) |
| 4 | sound needs voice.wav in the job root | Fixed in the local diff (soundStage also accepts `voice/voice.wav`) |
| 5 | ingest.json keyed by exact link text | Fixed in the local diff (vf.mjs ingest keys by `drive:<file id>`) |
| 6 | A returned `render.log` overwrites the step's log | **Not fixed.** No code handles a `render.log` name clash (grep: 0 hits in vf.mjs, footage-bundle.mjs, agent). `fetchStageFiles` writes every returned path over local files (vf.mjs:456-461) |

## 5. Pinned renderer image vs main

`control-plane/wrangler.jsonc:17` pins `sha256:d06d4a99…`, built from **6f59669** (OPS_STATE.md:814, pinned in 78f816c).
Commits after 6f59669 on main that touch `renderer/`:
- 505567e: **renderer/styles** changes (bold-shorts, documentary, explainer b-roll-caption.html; discovery.js;
  stickman/kit.js: on-screen credits removed, pref #203). These styles are baked into the image, so **pods still draw
  the old credits** for those 5 registry styles.
- e540f8a, d79324b: tests only (renderer/test/*) plus scripts/control-plane changes, which are not in the image.
- `renderer/agent/*` is unchanged on main since 6f59669, so the agent matches main. **But the uncommitted
  footage.ts/main.ts diff (open issue 1) is not in any image.** It needs commit -> CI image -> qualify -> pin.

## 6. Failure recovery and chunk reuse

**What is cached, the key, when it is written, and what a retry or a replacement reuses:**

| Path | Cache and key | Written when | Same-pod retry reuses | Replacement pod reuses |
|---|---|---|---|---|
| 25 canvas engines (`H.renderChunks`) | sha256 of the frame range + overlapping timed edit entries + their neighbours + untimed entries + named files + engine code + crf + ffmpeg version; opaque functions are keyed by source + the bundle's `.vf/files.json` sha (vf-chunks.cjs:13-20, 304-308). Local `VF_CHUNK_DIR` (footage.ts:205-206) + R2 `footage/chunks/<key>.mp4` (blobs.ts:50-56) | **per chunk, as soon as it finishes**: local copy + an R2 PUT started right away (vf-chunks.cjs:337-346). Chunk failures are retried once (e.g. fathom render.js:107-108) | every finished chunk (local dir, verified by frame count, 318-319) | every chunk whose R2 PUT completed before the pod died (GET links, 323-328). In-flight PUTs and those dropped by the 120 s end race (349) are lost. The join, audio and loudness are redone |
| doomsday render_edit.py | `out/segments/s####.mp4` + marker `s####.mp4.<md5(argv)[:10]>` (642-656). The argv holds absolute pod paths | per segment, as it finishes (marker after `run`) | segments + text PNGs (`out/text/<md5>.png`, 539-541), as long as the bundle folder survives (runBundle removes only `m.out`, footage.ts:149-150). The qtrle clips, dark-QA, mix and final pass all run again | **nothing**: no R2, so a replacement or later job renders all 288 shots + the text again (~50 min) |
| gta / paper-style | none inside a part. Each part is its own pod job | per part | the failed part, from scratch | the failed part, from scratch |
| footage render -> final | in-memory `{sha, file}` (main.ts:220-240) | after the whole render | the final reuses the preview render (no double work) | nothing beyond the chunk cache above |
| style render shared for host videos | `style_key` -> stored render (footage.ts:350-358, `shareStyleRender`) | after the full render, `finally` (main.ts:235) | yes | yes (a host-only change reuses the whole style render) |
| vf stage (clean, voice, sound) | none (a warm bench keeps the folder; the SLOW_UPLINK fix is in the local diff only) | - | the warm folder | nothing; `vf stage --resume` only re-downloads returned files |
| Control-plane retries | render_error -> "retry" on the same pod until RENDER_ERROR_RETRIES_MAX (agent.ts:349-363); heartbeat_lost / pod_missing -> new pod with the same plan, max 2 (watchdog.ts:149-216, config.ts:56); a stall -> self-destruct -> replacement (main.ts:363-367) | | | |

**Splitting one video into parallel chunks without breaking pref #3 (one GPU job per video):** yes, on **one pod's
cores**. That is already how renderChunks works, and doomsday can do the same. Split the timeline into N ranges at shot
boundaries (~30-60 s each). Each range runs, in its own process: its shots, then its own text overlays (PNG sequence
overlaid directly; no long qtrle clip), then x264. Then `concat -c copy` the ranges and mux the separate audio mix once.
Across pods would mean several pods per video, which breaks pref #3. Don't do that. Instead, the R2 chunk cache lets a
*replacement* pod of the same job pick up where the lost one stopped, which stays one job.

## 7. Fix list (expected minutes saved on a ~22 min doomsday video)

| # | Fix | Where | Saves |
|---|---|---|---|
| 1 | Chunk the doomsday back half: render text overlays + final overlay/encode per time range in parallel (one process per range, `concat -c copy`, audio muxed once) instead of one qtrle track + one 41k-frame x264 pass | render_edit.py 571-589, 690-751 | **15-25 min** |
| 2 | Subscribe pill / cursor inputs: `-loop 1 -t 4` + `-itsoffset t0` (like the text clips) instead of 4 full-length looped PNG inputs | render_edit.py 695-697 | 3-6 min (bench: 2.6x slower pass with the loops) |
| 3 | Port render_edit.py segments to the shared cache. Either call `node $VF_CHUNKS` through a small CLI wrapper, or reimplement the key (shot spec + source sha + code sha + ffmpeg version, no absolute paths) with PUT per segment to `/agent/<job>/chunks` as soon as it finishes. This meets pref #169 and makes retries and replacement pods resume | render_edit.py 641-656; vf-chunks.cjs could export a CLI | retry/replacement: **~30-45 min** of re-render avoided; revise_scene: most shots reused |
| 4 | Print `VF_PROGRESS done total` per segment, per text range and per final range | render_edit.py 649-656 + new loops | 0 min, but pct/ETA show instead of 0 % |
| 5 | Run the dark-shot QA in the pool (or drop it: checks.ts already scans luma) | render_edit.py 657-662 | 2-3 min |
| 6 | Measure `bars()` in the pool before building commands (or pin `.crop` for all sources at build time) | render_edit.py 641-647, 85-104 | 1-2 min |
| 7 | Still shots: blur the background once (`[a]...gblur,trim=end_frame=1,loop`) instead of every frame | render_edit.py 141-146 | ~1 min CPU, less on the critical path |
| 8 | One Chrome per worker with many screenshots (puppeteer/CDP, as the canvas engines do) instead of one launch per PNG; cap at min(VF_THREADS, 16) | render_edit.py 419-439, 540 | 1-3 min, and fewer OOM risks |
| 9 | Loudnorm straight to -14 LUFS / -1.5 dBTP in render_edit, so the agent pass is a no-op check | render_edit.py 741, footage.ts:157-170 | ~1 min |
| 10 | Set `"catalog"` in build_edit.py output (the shots.json files exist from sourcing), so fit_to_source keeps each shot inside one source shot | doomsday-1211 build_edit.py, SKILL.md | quality: fewer flashes and sub-0.4 s cuts, fewer QA fix rounds (~10-20 min of QA) |
| 11 | Tell checks.ts about intended black: doomsday cards and `nocap` windows from the edit, passed as "expected black ranges" in the bundle | checks.ts, footage-bundle.mjs | QA noise: 104 -> real black runs only |
| 12 | Upload chunk-cache PUTs with a proper wait or retry (no silent 120 s drop), so a replacement pod finds every finished chunk | vf-chunks.cjs:348-351 | replacement after a slow-uplink pod: minutes of re-render |
| 13 | Keep the footage render file in R2 (like `shareStyleRender`) keyed by bundle sha, so a pod lost in preview_ready can be freed and the final just re-encodes/uploads; optionally release the pod while waiting for approve | main.ts:222-240, 449-455 | 0-50 min when a pod is lost; billing while waiting |
| 14 | Commit the local diff (open issues 1, 3, 4, 5), rebuild and qualify the image, pin it, and exempt preview uploads from the 60 s floor (or give them a retry) | footage.ts, main.ts, wrangler.jsonc:17 | warm-pod uploads: ~10-15 min per bad pod |
| 15 | Rebuild the image for 505567e (registry styles: no on-screen credits) | renderer/styles, wrangler.jsonc:17 | correctness (pref #203) |
| 16 | Open issue 2: keep host.mp4 in R2 and pass its sha to later stages | footage-bundle.mjs cleanStage, vf.mjs fetchStageFiles | ~16 min per talking-head video |
| 17 | Open issue 6: return `render.log` under a different name (or the CLI writes its own log as `stage-<id>.log`) | vf.mjs:454-465 | lost done/cost lines |
| 18 | Shared delivery helper `vf deliver <file> "<title>"`: sanitizes `? : " * < > | /`, avoids overwriting, works for ~/Downloads on Mac and Windows; reword pref #12 | vf.mjs + skills' "Deliver" step | fewer failed or misnamed deliveries on Windows |
| 19 | gta / paper-style: route part renders through renderChunks or at least print VF_PROGRESS | render_on_pod.py, part code | visibility; retries reuse |

Fixes 1-8 together should bring a 22-min doomsday preview from ~50 min to ~10-12 min, in line with doomsday-peggy's
7.5 min without overlays and the 19.5-min canvas video's ~9 min.
