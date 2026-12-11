# 08 - Errors hit and how they were fixed

Catalogue of real problems from `git log` (396 commits, 2026-11-15 .. 2026-12-10), `docs/OPS_STATE.md`, `docs/SETUP.md`,
`docs/runs/*.md`, `docs/handover/2026-12-09-speed-fixes.md`, `style-kits/_refine/*/` logs, the skills' "Lessons"
sections and live prefs. Format: **Symptom** / **Cause** / **Fix** / **Ref**. "unclear" = not recorded.
Job ids (`j_...`) are D1 job ids, useful for `wait_job` / the admin pages.

---

## 1. Rendering (registry renderer + skill canvas engines)

- **Black flash at every `fade` scene join.** Cause: incoming fade started at full black. Fix: fade/slide go through the style background. Ref 675f7d7.
- **Final render slower than real time (0.82x on 24 min).** Cause: GeForce NVENC 4-session cap also capped Chromium capture; one Chromium served all pages; previews one scene at a time. Fix: capture workers = 3/4 cores (max 24), x264 when more workers than NVENC sessions, one Chromium per 6 pages, preview pool -> 1.59x real time on 48 vCPU. Ref 0f06781, docs/runs/2026-11-16-marketplace-24min.md.
- **NVENC "could not open encoder" / `unsupported device (2)` on RunPod GeForce.** Cause: suspected NVIDIA multi-GPU driver bug (>=570), unverified. Fix: cap NVENC workers at 4 (a9e41fa), probe + diagnostics (99a0351), automatic libx264 fallback accepted as normal; NVENC opportunistic. Ref docs/SETUP.md B6-B10.
- **Slowed clips (`speed < 1`) froze / were cut short.** Cause: FrameReader passed `-t` after `-i`. Fix: `-t` as input option in `engine/lib/media.js` (fathom, meidastouch, critical-latitude, consumer-exposed first; other copies later). Ref OPS_STATE meidastouch 2026-12-01.
- **"FrameReader: no frames decoded".** Cause: reused clip `src + dur` past the clip end, or in-point past a cut-short file. Fix: slow such reuse to 0.4x and start earlier (fathom); FrameReader clamps start past clip end (coldfusion) and end-of-clip retry ported to 17 more engines + test `renderer/test/skill-framereader-end.test.ts`; short stock clips in long cards loop. Ref e540f8a, OPS_STATE coldfusion/Challenger.
- **Video 74 s instead of 90 s.** Cause: a shot slowed past a trimmed end made an empty chunk, broke the mux. Fix: chunk ranges filtered `r[0] < r[1]` in all 21 engines. Ref OPS_STATE 2026-12-07 speed.
- **Compositor float shot-end bug failed a final 3x (gs-amazon-1209).** Fix in all 25 engines + regression test. Ref 505567e.
- **Bright reds turned green.** Cause: `applyGrade` wrote sat > 1 into a Uint8Array without clamping (wrap). Fix: clamp, ported to 10 compositors. Ref ff5f9b5, OPS_STATE chronicle.
- **Chunk workers OOM-killed** (15 processes on 16 vCPU decoding every sprite; webShot pages up to 2000x53000 px). Fix: lazy per-chunk decode + one retry; pages cropped per beat, `webShot {file}` decoded on first draw. Ref OPS_STATE oversimplified, meidastouch Epstein.
- **`render.js qa` on a 25-min edit OOM (exit 137).** Fix: run in 200 s ranges with `xargs -P 4`. Ref OPS_STATE toyautopsy 2026-12-03.
- **One slowed shot held the whole render (78 s chunk vs 25 s).** Fix: each slowed clip its own chunk, started first; rest split by cost (all 19 canvas skills). Ref cf22c75.
- **Encoder EPIPE with 32 chunks at once (fathom).** Fix: fathom caps itself `VF_MAX_ENCODERS=16`; default cap removed elsewhere. Ref 6a28c67.
- **Preview stills failed on 192-vCPU host.** Cause: mjpeg frame-thread init. Fix: `-threads 1`. Ref 7f34aca.
- **Hung skill render at 0 % for 35+ min.** Fix: no output + no CPU for 15 min (`VF_STALL_S`) -> agent stops, `render_stalled`, self-destructs, watchdog replaces pod. Ref OPS_STATE audit round 5. Root cause of the original hang: unclear.
- **Bundle missed videos.** Cause: `bundle.sh` packs only videos named as literal `'<dir>/<file>.mp4'` strings in edit.js (template strings missed); also words.json/splice_map.json/clips.json not shipped. Fix: bundle.sh extended; preflight checks clip names. Ref OPS_STATE wsj-twc, 01cabb6.
- **Footage paths not found on pod.** Cause: absolute/symlinked paths. Fix: job-relative paths rewritten (dbdc4a3), follow symlinks (f4909aa), hard-link takes (englishman Lessons).
- **`{...W.scene(...)}` broke clip shots.** Cause: compositor sets clipFrame on the copy. Fix: use Object.assign. Ref OPS_STATE epstein-vote.
- **Golden tests fail on macOS.** Cause: font differences. Accepted: they pass on Ubuntu CI. Ref OPS_STATE.
- **Pillar/letterbox bars and burned banners in clips.** Cause: pod cropdetect missed burned-in bars. Fix: `barcheck.py` per-shot + pinned `<src>.crop`; `*.nb.mp4` crops. Ref OPS_STATE doom-heroes, gs3.
- **Previews after `revise_scene` show the old bundle (footage jobs).** Workaround: verify the downloaded final (round.sh), not previews; revise one scene at a time (concurrent revises: only last re-renders). Ref OPS_STATE.
- **RIFE GPU slow-motion trial**: 7x faster but blended montage shots; owner declined, keep minterpolate. Ref 844c604, pref #205.

## 2. RunPod / pods / control plane

- **"failed_no_capacity" for days (2-4 Dec).** Cause: RunPod 402 balance too low (-$0.002), reported as capacity. Fix: 402 -> `no_funds` with balance (b3ebbdd); new RunPod account + 4-place key change (d8bc9b2, b7826ac runpod-registry workflow).
- **New RunPod account fails every pod create.** Cause: private image needs registry auth on that account. Fix: `runpod-registry` workflow registers `vf-dockerhub`, id into `RUNPOD_REGISTRY_AUTH_ID`. Ref docs/SETUP.md.
- **Every create held 15 min.** Cause: `rest.runpod.io` had no DNS (Cloudflare 530/1016). Fix: v1 530/1016 falls back to v2 (never reached RunPod, no duplicate risk). Ref 5e302b9.
- **Duplicate/unsafe pod creates on 5xx.** Fix: fenced create claim before POST, hold uncertain creates, never replay after 5xx, tracked deletes. Ref a82e3f9, b95d805, 4763b20.
- **16 parallel jobs -> stranded claims, 15-min holds, failures.** Cause: RunPod 429 + Worker per-invocation subrequest cap. Fix: idle claims released after 90 s, 429/refused = "not sent" retry in 90 s, <= 6 selections per tick (migration 0009). Re-test 16/16 done. Ref 3218977, 8127790.
- **Jobs failed under CPU scarcity.** Cause: selection in `waitUntil` cut 30 s after response, mid-POST. Fix: request-started selection stops before 20 s (`selection_paused`), held create absent 5 min released. Ref 5977e4f.
- **Pods see host cores (192/128) not their quota.** Effect: oversubscription, 64 parallel 4K decodes OOM. Fix: size from cgroup `cpu.max` / `VF_THREADS`, taskset. Ref 18e961f, 07903a1.
- **GPU pods gave ~7 cores; a take clean ran 74 min and failed twice.** Fix: first GPU try at 16 vCPU with best 4 types (`withWideGpu`). Ref 7f34aca.
- **Heartbeat gap 79 s (threshold 60) during TTS.** Fix: Kokoro TTS in a child process, late-tick logging. Ref 05d866c.
- **Cold pulls of 6.2 GB image exceeded boot timeout.** Fix: `BOOT_TIMEOUT_S` 6 -> 10 min; slim image 3.26 GB -> 922 MB compressed. Ref 3ec4bdd, a3525b3.
- **Lease expired mid-render (3-min skill render + host composite took 33 min).** Fix: footage leases >= 2 h; stage leases start at command start. Ref 201da2a, 8799a58.
- **Stage job re-run after pod loss would re-pay Kie/Suno.** Fix: pod lost after command start = `stage_failed`, never re-run; failed command still returns what it wrote. Ref OPS_STATE audit 2026-12-01.
- **Pod waiting in `preview_ready` bills until approve** ($0.25 for ~15 min). Open. Ref OPS_STATE 2026-12-08.
- **RunPod account limit 64 concurrent CPU vCPUs**: a second job falls back to a GPU pod. Open. Ref OPS_STATE 2026-12-08.
- **Warm pod ran a task on a stale edl.json** (cause of an identical third host re-cut). Fix: warm pods forget returned files; ship inputs via `--with`, don't `--get` them. Ref 28739a2, OPS_STATE wendover-host-1.
- **Concurrent `vf stage` calls on one folder rented new pods instead of reusing idle benches.** Fix: each call tries every idle bench (`control-plane/src/stage.ts` idleBenches). Ref df01b60.
- **Stage failures were mostly missing bundle files; errors buried under stack.** Fix: preflight fails before upload when the command's own script is missing (`missingScripts`); messages lead with `errorLine()`; full tail in `jobs.last_render_error`. Ref d79324b. Failure audit: 177 failed jobs = stage_failed 101, render_errors 53, no_capacity 18, other 5.
- **`wait_job` of a failed job keeps only the stack tail.** Workaround: poll ~1/min while it retries. Ref OPS_STATE doom-1207.
- **"3 pods lost" on a footage job ~20 min into rendering.** Workaround: release and resubmit if far past usual time. Cause unclear. Ref OPS_STATE fathom.
- **Image apt builds failed (archive.ubuntu.com outage).** Fix: Azure Ubuntu mirror with retries. Ref 6a5cc74.
- **onnxruntime CUDA download 404 in CI.** Fix: skip it (CPU TTS). Ref 8ba215c.
- **Old image ran right after deploy** (job created 17 s after deploy). Cause: version rollout lag. Note only. Ref OPS_STATE round 5.

## 3. Control plane / Cloudflare limits

- **503 on preview upload (0 frames, then ~600 frames).** Cause: `formData()` buffering ~40 MB; Workers Free CPU per request. Fix: streaming multipart (97befe2), 60-frame chunks (7758399), per-chunk retry 2/4/8 s (0a00653).
- **`/previews` TimeoutError.** Cause: 777 D1 inserts one at a time. Fix: batches of 40. Ref f3cfd8a.
- **`wait_job` "D1 result exceeded 50 MB".** Cause: 1197 preview rows. Fix: at most 90 frames returned. Ref docs/runs/2026-11-16-flat2d-30min.md, f3cfd8a.
- **Plans too big for an MCP tool call / D1 row.** Fix: `POST /upload/plan` (UPLOAD_TOKEN); plans over 1.5 MB rejected. Ref f3cfd8a, c8245fb.
- **Workers Free 100k requests/day exhausted (per-file footage checks).** Fix: Workers Paid; 20 files per check, skip files confirmed in last 20 h. Ref e302c36.
- **D1 at 244 of 500 MB (preview JPEGs 224 MB); rows read grew per job.** Fix: purge previews a day after job end; `state IN (...)` budget query. Ref OPS_STATE audit 2026-12-01.
- **R2 footage/ grew to 20 GB (free 10 GB).** Fix: 5-min cron deletes footage objects unused 3 days; upload checks "touch". Ref a8fc16f. Shared assets were caught by cleanup, now kept forever. Ref 10ccefe.
- **Fault arming overwrote a queued command.** Fix: `armFault` claims `pending_cmd` only when empty, 409 otherwise. Ref 5986f92.

## 4. Audio / mix

- **Mix 20 dB quiet on a 24-min video.** Cause: `sound.js measure()` spawnSync ebur128 with 1 MB buffer overflowed -> loudness null. Fix: `framelog=quiet` + 256 MB buffer in all skills. Ref OPS_STATE fathom Challenger.
- **Finals at varied loudness; loudnorm 1.4 LU short on peaky mixes.** Fix (pref #72): gain to -14 LUFS + 4x-oversampled alimiter -3.5 dB, up to 3 passes. Ref df5652d, 8880e2d, 7b3ae51.
- **AAC overshoot to +1.2 dBTP.** Fix: `encodeLoud` re-encodes with ceiling lowered by the overshoot + 0.3 dB (max 3). Ref 181f38c. Cost: ~0.8 LU on very peaky mixes.
- **Short effect cues +40 dB too loud.** Cause: ebur128 gating on a 0.4 s click. Fix: measure looped, +24 dB cap (magnates-media, ported to inside-the-ranks-usa, washington-minutes). Ref dd593fc.
- **YouTube Content ID claims ("Melody or lyrics").** Cause: Scott Buckley CC BY tracks in the sound library. Fix (pref #84): 36 own Suno instrumentals in `music/own/`, Buckley retired, `find()` throws on Buckley/MacLeod/CC BY; 6 videos re-mixed. Ref aed4d99, d1e065f, e540f8a.
- **Raw take LRA ~15.** Fix: `cues.voiceShape` (compressor + dynaudnorm) -> ~2. Ref steve-talks-food Lessons.
- **Voice lost its last 30 s, words drifted +0.4-1 s.** Cause: voice.wav not re-extracted after a clean. Fix: `vf stage voice` after every clean. Ref steve-talks-food Lessons.
- **demucs drops a reference's sub drone from both stems.** Fix: measure bed in voice pauses of the full mix. Ref OPS_STATE atrium.
- **Local (non-pod) renders skip the loudness step** (-21.2 LUFS). Fix: skills' run.sh does a two-pass loudnorm; local fallback now forbidden (pref #124). Ref OPS_STATE.

## 5. Sourcing / downloads

- **YouTube bot-walls RunPod IPs** (39/40 yt-dlp fetches failed). Fix: YouTube fetches on the Mac (or GrowFaceless), everything else on pods; throwaway cookies optional. Ref OPS_STATE toyautopsy v3, doom-heroes.
- **Wikimedia 429 / robot policy.** Fix: 1920/1280 px thumburl, one request at a time (~15 s), contact via `secrets/contact.txt`/`VF_CONTACT`, backoff 30 s x n. Ref OPS_STATE washington-minutes, huang-twc.
- **Stock search silently returned 0.** Cause: no Pexels/Pixabay keys. Fix: Pexels key added 2026-12-09; Pixabay still missing; stock is only a capped fallback (pref #197). Ref 6da2f19.
- **"CC" YouTube uploads were re-posted watermarked videvo clips.** Fix: check frames. Ref OPS_STATE wendover-host-1.
- **Wrong person with the same name** (Commons "Robert Garcia"). Fix: official portraits that name the office. Ref chronicle Lessons.
- **8 parallel sourcing agents slowed GrowFaceless search to ~3 min each.** Fix: 4 agents; job limit in `vf-source/limits.json`. Ref OPS_STATE wendover-host-1.
- **Hung provider >10 min in `source.py`.** Fix: 60 s per-provider timeout; GrowFaceless errors shown. Ref de2e3a8.
- **GrowFaceless fell back to yt-dlp silently (0 of 6 billed).** Status: "find out why" in OPS_STATE; later pref #204 (GrowFaceless only, its own fallback). Root cause unclear.
- **Whole-hearing whisper hit 60/75 min pod limits.** Fix: captions on Mac for offset, whisper only short windows. Ref OPS_STATE washington-minutes v2.
- **Kie refusals** ("flagged as sensitive": pipes, children, Hitler expressions). Fix: reword / base sprite + drawn cues; never switch model (pref #66). Ref OPS_STATE oversimplified, hitler.
- **DVIDS HLS input seeking lands seconds off.** Fix: seek after `-i`; vet on exact-time sheets. Ref inside-the-ranks-usa Lessons.

## 6. Google Drive

- **Mp3 from the user not readable.** Cause: `drive.file` scope reads only files the app created. Fix: `POST /upload/input`. Ref f3cfd8a.
- **Every final failed at upload (Drive storage quota exceeded, 403).** Fix: switched factory Drive to demo9gss (pref #51); workaround meanwhile: render as `vf stage --no-skill --cmd '["bash","run.sh"]' --get final.mp4` (returns via R2). Ref OPS_STATE critical-latitude.
- **Refresh token expired after 7 days.** Cause: OAuth app in Testing. Fix: publish In production (unverified, drive.file), re-issue token; `/about`, `/privacy`, `/terms` pages. Ref 9e02739.
- **Expired sign-in / full Drive handling.** Fix: full -> `drive_full` at once; expired -> hold 20 min with Telegram alert then `drive_auth`; upload is its own retry step (never re-renders). Ref 411f921.
- **Drive serves a big file to pods once, then an HTML page.** Fix: `vf ingest <drive link>` pulls into factory storage once; HTML response fails fast. Ref 8489437, 28739a2.
- **Drive MCP refuses 512 MB uploads by reference.** Workaround: deliver via a pass-through footage job. Ref OPS_STATE maine-court.

## 7. Talking-head host (scripts/host.py)

- **Flashes at host edges** (one frame of the next shot). Causes: non-frame-aligned host in/out, truncation, b-roll cuts too near host edges, cards < 0.45 s after host out, host out on a jump cut. Fixes: frame-exact placement (76f2b3b), one sync offset per take (ef92d9a), round times to whole frames, b-roll cuts 0.4 s inside host windows (pref #162), card 0.5 s under host, flicker scan before render. Ref OPS_STATE doom-1207, itr-host1.
- **Host "shaking".** Cause: eased two-camera zooms via per-frame warp. Fix: locked framing default (pref #156). Ref 570f0a8.
- **`host.py cut` one ffmpeg graph of 506 pieces on course for ~7 h; compose 22 min took ~60 min.** Fix: parallel piece cuts + concat; compose in parallel chunks joined by stream copy (~2 min). Ref abc39f0, OPS_STATE gs3.
- **Missed retakes** (16 on one take; 6 on another). Fix: word-level 4-gram/3-word restart scan; review.md lists only flagged spans; pref #192 every take is raw. Ref 28739a2, 7913e47.
- **4K take kept 4K -> host.mp4 > 5 GiB R2 PUT cap.** Fix: `HOST_HEIGHT=1440` default; no upscaling of small takes. Ref 64d4ad2, 8489437.
- **`edl_beats` failed on 4-field chunks after cutting.** Fix 945f471.
- **Host windows rendered black.** Cause: bundle without `--host`. Fix: `vf footage ... --host <job>/host`. Ref itr Lessons.
- **Python 3.12-only f-string failed on pod.** Fixed. Homebrew python3 lacks numpy: use `/usr/bin/python3` on Mac. Ref OPS_STATE.

## 8. Sync / git / setup

- **Backblaze 403 "download bandwidth cap exceeded".** Cause: free plan 1 GB/day; fresh install pulls ~0.9 GB. Fix: move to Cloudflare R2. Ref 5ef3f9a.
- **GitHub release-asset storage rate limits.** Fix: packed small files, rate-limit waits, then R2. Ref 2eaffcd.
- **Case-only rename deleted the file on Mac/Windows.** Fix: two-phase pull, inode check, selftest. Ref 1e1b25e.
- **Lost edits / stale overwrites / silent stalls.** Fix: compare-and-set commits, conflicts in `.vf/local/conflicts/`, queued background push that reads folders when it starts, failures surfaced at session start. Ref 5cce5f8, a32cd5e.
- **Security: a root at `@repo/.git/hooks` would run pushed code everywhere.** Fix: no dot-segment targets, team keys only `~/.claude/skills/<dir>` roots. Ref OPS_STATE audit.
- **Set-up-again machine reported conflicts for outdated copies.** Fix: shared version wins, old copy in `.vf/local/replaced`. Ref 8bcf57e.
- **Repo on an external drive moves between Macs.** Fix: per-machine state `.vf/local/state-<id>.json`. Ref docs/SYNC.md.
- **Sessions outside the repo (job folders) didn't sync skills.** Fix: user-level hooks via `~/.video-factory/hook.mjs`. Ref 89c204b.
- **Team member with read access only can't see release assets.** Fix: personal access keys, no GitHub needed. Ref ff1a5f5.

## 9. Windows / Mac quirks

- **Playwright unzip hung forever on fresh Windows** (Node >= 24.16 + Playwright < 1.60). Fix: 3-min cap, then Playwright 1.65.1. Ref 963ba17, 3db70c5, 4cc27f3.
- **winget Python error 1603.** Fix: per-user install, then uv standalone Python; CI proves fallback. Ref 92cd84d.
- **Kokoro TTS model locked by antivirus first scan.** Fix: retry up to ~2 min. Ref dd166a6, 4d34fdc.
- **`python3` on Windows opens the Store.** Fix: installer copies `python3.exe`. Ref install.ps1.
- **PowerShell 5.1 BOM; `exit` closes the `irm | iex` window.** Fix: `WriteAllText` without BOM; never call exit. Ref install.ps1 header.
- **Flaky GitHub downloads (jwt expired).** Fix: retries with fresh link. Ref 58c83fa.
- **No rsync on Windows.** Fix: stand-in. Ref 0783c01. Names Windows cannot hold never sync.
- **Mac: background renders die when the Claude session ends.** Fix: `nohup ... & disown` (moot now: RunPod only). Ref OPS_STATE gs3.
- **Mac internal disk hit 0 bytes** (Claude /tmp + 35 GB chat history). Suggestion: `CLAUDE_CODE_TMPDIR` on KIOXIA. Open. Ref OPS_STATE.
- **4.6 GB single PUT from Mac failed 4x ("fetch failed").** Fix: >1 GiB uploads as 512 MiB content-addressed parts joined on pod. Ref 28739a2.
- **macOS concat on the external drive produced a wrong shot** (local only). Ref OPS_STATE footage qualification.

## 10. Layout / QA

- **Labels over character heads (flatglow).** Fix 0a00653.
- **Off-centre text in boxes** (owner rejected "1963" callout). Cause: hand-picked x/y in fixed boxes, `measureText` with letterSpacing. Fix (pref #92): boxes from ink bounds, `engine/lib/cards.js`. Ref 7dc83b5.
- **Layer zoom pushed edge cards out of safe area.** Fix: layers push 1 % + 10 px. Ref OPS_STATE washington-minutes.
- **Contrast fails** (red stamps on maroon 3.7:1; white-on-light-grey panel). Fix: yellow ink / navy panel; flat2d draws plates automatically. Ref steve-talks-food, wendover Lessons.
- **Render audit failed 19/240** (portraits cover-cropped to the chin, tags over documents, other channels' lower thirds). Fix: pre-crop 16:9 face region etc. Ref OPS_STATE gs3.
- **Flash false positives** from duplicate-frame judder in low-fps archive; a clip's own cut next to a boundary. Note only. Ref OPS_STATE gs3, englishman Lessons.

## 11. Copyright / policy

- **Content ID on own uploads** -> own music only (pref #84).
- **Owner rule churn**: #94 no copyrighted content (2026-12-04) -> per-style exceptions (#115 meidastouch, #123 good-steward, #131 wonny, #147 doomsday) -> #164 any YouTube as 1-6 s transformed excerpt -> #203 no credits anywhere and so no CC BY/BY-SA sources (2026-12-09). Map bases moved off CC BY Sentinel-2, AWS Terrain Tiles, OSM to NASA SRTM/GIBS + NOAA ETOPO 2022. Ref e540f8a, 72b655b, 505567e. Always check live prefs before sourcing.
- **Third-party content inside soundbites / clinic channels are ads.** Fix: pick other ranges (englishman Lessons, pref #135).

## 12. Claude context / token usage / workflow

- **Videos took ~19 h.** Cause: 10-14 h waiting overnight for "continue <job>" (stage-chat pref #172), 1.1 h Mac internet outage, failed uploads, Drive re-download refusals, 5-7 host re-cuts, CPU whisper, beat-by-beat sourcing. Fix: pref #194 full autonomy, `vf-workflow` skill (one orchestrator chat + fresh subagent per stage joined by `jobs/<job>/HANDOFF.md`). Ref d635b3c, docs/handover/2026-12-09-speed-fixes.md.
- **One chat reached 366k tokens and 4 compactions.** Fix: stage subagents; HANDOFF.md holds paths/decisions only. Ref vf-workflow SKILL.md.
- **62-min merge agent step.** Fix: per-range self-checking gate, `ranges.py merge` is a script. Ref vf-workflow "Stage 2".
- **Sealed `claude` runs fail instantly at the CLI's weekly limit.** Fix: check run.log for `rate_limit`; fall back to a general-purpose subagent with the run's PROMPT.md. Ref OPS_STATE.
- **MCP connector timed out on long polls; auto-mode classifier may deny `wait_job` polls; stale `acquire_gpu` style enum in Claude Code.** Workarounds: D1 state polling; server accepts every ready style. Ref docs/runs, OPS_STATE.
- **`vf timer start` in a side session took that session's first message; renders under `<job>-cloud` don't finish `<job>` timer.** Open. Ref OPS_STATE 2026-12-09.

---

## What made it fast (with measured numbers where recorded)

| Change | Measured effect | Ref |
|---|---|---|
| Render workers sized from vCPU, Chromium pool, parallel previews | final 0.82x -> 1.59x real time (48 vCPU); 192 vCPU CPU pod ~1.9x; previews 0.94 -> 0.42 s/scene | 0f06781, docs/runs |
| Uploaded voiceover instead of pod TTS | 30-min video ~48 min -> ~27 min end to end (TTS was ~20 of 24.5 min) | docs/runs/2026-11-16-flat2d-30min.md |
| Slim renderer image | 3,264 -> 922 MB compressed; boot 18.4 s | a3525b3, B10 |
| CPU pods first (cheap), GPU fallback; pods start 15 s CPU / 45 s GPU avg | - | a4bd486, failure audit 2026-12-09 |
| Setup: assets from R2, 8 parallel files x 8 ranges, parallel npm/browser/venv | fresh Windows 22 -> 6.1 min; re-run ~2 min (~10 s when complete) | a71581d, 3e79ac3 |
| **Pod stages** (`vf stage`) for every compute step, run in parallel | born-in-lore sample: every stage on pods in parallel; keying bit-identical, mix nulls at -91 dB | 5f37db1, pref #124 |
| **Warm workbench** pods (same job folder reuses idle pod, 10 min idle) | second stage 12 s vs 23 s cold; range-check warm retry 6 s / $0.002 vs 111 s | 85d4442, df01b60 |
| **Chunk cache** keyed by source + bundle sha, shared in all engines (pref #169) | fathom render->preview 224 s cold -> 52 s on a fresh pod; byte-identical previews | 7f34aca |
| npm cache baked into the image | fresh-pod `npm install` ~2 min -> 0 s | b62c18f |
| 16-vCPU first GPU try | GPU pod nproc 14 vs ~7 | 7f34aca |
| Slowed clips as own chunks, split by cost | itr 136 -> 122 s; 105 -> ~60 s on 32 workers; fathom 464 -> 354 s | cf22c75 |
| **GPU whisper (CUDA) for voice/clean/sound/check** (pref #196) | 26.8-min VO word timing >30 min (cap hit) -> ~35 s whisper, 62 s pod, $0.023 | d635b3c, 78f816c |
| Parallel whisper workers over speech chunks for take cleaning | (speed not recorded) | ab6d01f |
| Big take upload as 512 MiB resumable parts joined on pod | 2.35 GB take: 59 s pod, wall 12.6 min (upload-bound); no more failed 4.6 GB PUTs | 28739a2 |
| **Pod-side Drive ingest** (`vf ingest`, `vf stage clean <link>`) | 2.58 GB take 3.5 min vs ~10.5 min via the Mac | 8489437 |
| `clean --plan-only` from stream-copied audio while video uploads | 95 s vs ~7.5 min | 8489437 |
| Retake review of flagged spans only | 147 of 418 chunks reviewed; all 4 missed slips + 3 wrong cuts flagged | 7913e47 |
| host.py parallel cut + chunked compose | ~7 h projected -> ~12 min cut; compose ~60 min -> ~2 min | abc39f0, OPS_STATE gs3 |
| Preflight before upload | broken edit.js stops in 0.1 s, nothing uploaded | f2239d2 |
| Host compose reuses the style render | (not measured) | f2239d2 |
| **Parallel range sourcing** (4 subagents, per-range self-check, script merge) | removes 62-min merge step; 6-beat range stage 111 s / $0.03 | de2e3a8, vf-workflow |
| GrowFaceless vs old yt-dlp sourcing | search 378 -> 184 s (-51 %); clips 387 -> 665 s (+72 %) but 76/76 vs 63/76 clips | OPS_STATE meidastouch Epstein |
| Transcript-first clip picking (pref #170) | (not measured) | pref #170 |
| Pod fetches PD footage itself (picks.json + fetch.json), no Mac upload | itr fetch 44 -> 22 s, fitshots 12 -> 4 s, render 105 -> ~60 s; 195 s sample 3.8 pod min | OPS_STATE itr speed pass |
| **Stage subagents + HANDOFF.md, no "continue" stops** (pref #194) | 19 h -> 3 h 36 min (gs-amazon-1209, target 2 h, pref #201) | OPS_STATE 2026-12-09 |
| **Render audit on the 540p preview** with 4 parallel agents, one 1080p final | final renders once (no second audit) | vf-workflow "Stage 4" |
| Previews in 60-frame chunks with per-chunk retry | a failed upload no longer re-renders every preview (~5 min) | 7758399, 0a00653 |
| Parallel subagents everywhere (pref #145): 15 scene subagents for a 30-min plan | authoring 30-60 min -> 4 m 54 s | docs/runs/2026-11-16-flat2d-30min.md |

Tried and **not** kept: pure 2 s chunk queue (+10 % on fast skills), NVENC host cut (11-41 % faster but frame-offset risk,
off by default, 0a71212), RIFE GPU interpolation (owner declined, pref #205), hybrid seek on DVIDS HLS (not frame-identical).

## Gaps
- Root causes still unknown: the 35-min hang on an RTX PRO 4500 footage job, "3 pods lost", GeForce NVENC refusal (hypothesis only), GrowFaceless silent fallback.
- Measured end-to-end time after the 2026-12-09 evening fixes: not recorded yet (OPS_STATE "Next: a new timed full video").
