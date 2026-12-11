# Ops state

Operational facts about the live factory (moved here from one machine's Claude memory so every account and machine sees them). Keep it current: edit and commit when something changes.

Video Factory (repo Pala-LakshmanSai/video-factory, private) is fully set up and passed one paid smoke render on 2026-11-16 (job j_6de9799ad49c49ef, RTX 4090, $0.032, 33.7 s video on Drive).

- Live Worker: https://video-factory.lakshmansai121.workers.dev. Since 2026-11-16 (commit 3ec4bdd) ADMISSION_ENABLED="1" is the owner's production intent (committed in wrangler.jsonc; boot timeout 10 min); FAULTS/DEV_ROUTES "0". Plain `wrangler deploy` preserves it — never deploy admission off unless asked. Sunday benchmark runs when admission is on ($2 budget). Owner gave +$5 spend authority with no further approval prompts (2026-11-16).
- Sealed `claude` runs (gta/aviation/paper-style `run_sealed.py`) fail instantly when that CLI account hits its weekly limit: check each run.log for `rate_limit` before trusting a part, and fall back to a general-purpose subagent given the run folder's PROMPT.md (2026-11-16).
- Cloudflare Workers Paid since 2026-12-05 (account lakshmansai121): the free plan's 100k requests/day ran out on 2026-12-04 (per-file footage upload checks); uploads now check 20 files per request and skip files confirmed in the last 20 h.
- VA controls live since 2026-12-05 (Worker 53e0e241, migration 0011): Worker secret `KIE_API_KEY` (same key as the skills' secrets/kie.key; rotate both together) serves read-only keys through /sync/kie; `kie_calls` + jobs.created_by/brief feed `vf usage`. Key files are stored unpacked (0 packed as of version 626).
- Style samples (2026-12-05): 28 of 29 styles in synced root `samples` (`vf samples`, list_styles links). Missing: wonny (skill still being built). Registry samples are the short example plans (15-31 s), except discovery: an 87 s real-photo film "The Titanic Found" (PD/CC0 Commons photos, NASA GIBS Blue Marble maps), final j_60f1c9a9f4f942e1 ($0.11), plan built on a pod (j_b5632b2bf30a4fe6) and posted via `/upload/plan` (1.38 MB, too big for submit_job). Concurrent revise_scene calls on one job: only the last re-renders (the plan keeps every patch); revise one scene at a time.
- Renderer image pinned by digest on Docker Hub lakshmansai121/video-renderer (owner kept Docker Hub; do not switch to GHCR).
- Deploy order for control-plane changes: `wrangler d1 migrations apply --remote` first, then `wrangler deploy`, admission stays "0".
- Production qualification PASSED 2026-11-16 (job j_60e660d0ac1947b0, auto done, $0.0385, pod deletion confirmed in RunPod Audit Log). Recorded in docs/SETUP.md.
- Fade black-flash fix (675f7d7) is live: image digest sha256:44de1458…27eb6 pinned, Worker 2f89c416 (2026-11-16), admission off. Not yet exercised by a paid render. Golden tests fail on macOS only (font differences); they pass on Ubuntu CI. Phase 9 drills complete 2026-11-16 (spend $0.4659 of $3 cap). B7 j_0c4d12aba6cb4efc proved drop_upload resume at offset 1048576, md5 verify, auto done, pod deleted. B7 actually encoded libx264 (NVENC probe fell back). Image now 1ad06161… (912a8c0: NVENC cap 4 + fallback diagnostics), Worker 325995d2, all gates off. Standalone A40 --selftest passed h264_nvenc (driver 595.91.07). GeForce NVENC concurrency under full render still unqualified. Now pinned slim image b48d0590… (421382a, 922 MB compressed; child-process TTS, ONNX threads min(4), slow_boot X-VF-Hold). B10 j_ea4fe49422244635 qualified 4-worker h264_nvenc on an RTX 4090 (EU-RO-1); some GeForce hosts refuse NVENC ("unsupported device") and fall back to x264 (B8/B9) — fine. Control plane: BENCH_ENABLED="0" separate switch; release/bench cancel job before pod delete. Renderer CI pushes the smoke-tested image (no rebuild) — pin the digest from that run. Owner's RunPod console session lives in Codex's Chrome profile, not ours. Claude.ai project chats: real tools are acquire_gpu/submit_job/wait_job (no create_job); chat asks for an explicit $ budget; auto-mode classifier may deny wait_job polls.

**Long-video run 2026-11-16 (24 min flatglow "9 Things on Facebook Marketplace"):** owner wants ONE GPU per video at any length, never split into ≤3-min parts (MAX_VIDEO_MIN 180 sanity cap; TTL/budget scale with plan length). Cloudflare account is on the Workers FREE plan (no cpu_ms limit config) → big single requests 503; renderer now posts previews in 60-frame chunks with per-chunk retry (image 0a00653, digest 62882afa…). Operator routes `/upload/input` (audio→Drive, needed because drive.file scope can't read user-uploaded files) and `/upload/plan` (large plans) need Bearer UPLOAD_TOKEN (wrangler secret; local copy only in that session's scratchpad — regenerate with `wrangler secret put UPLOAD_TOKEN` if lost; rotated 2026-12-05 for the discovery sample). Speed-up live: renderer 0f06781 (digest 12d1424f…, Worker af92c182) sizes capture workers from vCPU (max 24, x264 when >4), 1 Chromium/6 pages, parallel previews → final render 1.59x real time on a 48 vCPU pod (was 0.82x). Claude Code's MCP client shows a stale acquire_gpu style enum (3 styles) but the server accepts every ready style.

**Why:** owner and an independent Codex reviewer gate every paid action; several safety reviews shaped the RunPod lifecycle code.
**How to apply:** never enable admission, rent pods or dispatch CI without explicit owner approval; local tests + deploy with admission off are fine. Workflow preferences are live: `scripts/vf prefs`.

**Styles (2026-11-16):** registry in packages/contract/src/styles.ts (ready/pending/retired; list_styles MCP tool; jobs pin renderer_image, migration 0003). Live (Worker 30f0f4be, image def0de88… from 17b67d6, 2026-11-16): all 9 ready — explainer, bold-shorts, documentary, stickman, flatglow, discovery, pov, blockworld (episode score, voiceover {none:true}), custom (per-video packages via upload_package). Qualify an image without rebuilding: dispatch .github/workflows/qualify-image.yml with the exact digest (optional blockworld=true). Release from a clean base when local main holds unreviewed commits; head pin commit carries [skip ci]. Kits live in style-kits/ (gitignored). Owner wants each video's cast/sets unique (docs/KIT_WORKFLOW.md). Rollback: docs/ROLLBACK.md (stable-v1; stop acquire → drain → admission off → rollback).
Update: Worker 66a2fa2b + image a24422ca… (0be9613): custom and pov now ready (exact-digest qualified). Blockworld still pending; its audio/score-sync work (f35f660, 12b99c5, 31bd334) sits on local main only, unreviewed, needs samples tarball hosted + bigger image (~+230 MB) qualified.

**Cross-account sync (2026-11-18):** Worker 4df7aabc (D1 migrations 0004, 0005) serves /sync/* and the MCP tools
project_brief, style_guide, add_preference, retire_preference. 7 roots synced (style-kits + 6 skills, 3275 files,
21 release assets for a fresh machine). Old single-file assets from the first seed are orphans; `scripts/vf gc --days 0 --yes`
removes them (GitHub rate limits deletes, so let it run in the background). Renderer CI skips the onnxruntime CUDA
download (upstream 404); the Dockerfile already did.

**Team access without GitHub (2026-11-25):** Worker 35b1751e (D1 migration 0006 `access_keys`; /team serves
docs/team-setup.html). Synced file bytes live in Backblaze B2 bucket `video-factory-files` (s3.us-east-005, separate
Backblaze account; Worker secrets B2_KEY_ID / B2_APP_KEY); `migrate-storage` moved all 3311 files (27 stored items)
off GitHub release assets, which are now unused but kept as a fallback (`vf gc --yes` deletes them). Team members
get a personal key and install line via `vf access add "<name>"`. Verified: fresh-Mac key-only setup, 3311/3311
files sha256-match the index; Windows key-only full sync ran clean in runs 45574633579 and 45574882496 (they
failed only on the Claude sign-in check, now skipped under VF_CI). Test key "CI Test" revoked and secret
VF_TEST_KEY deleted, so the windows-setup key-install job is skipped until both are recreated.
**Storage moved to Cloudflare R2 (2026-11-25):** Backblaze's free plan caps downloads at 1 GB/day (run 45576024839
hit it: 403 "download bandwidth or transaction (Class B) cap exceeded"). Files now live in R2 bucket
`video-factory-files` on the owner's other Cloudflare account (has the card; APAC). Worker 2e8fdb88 reads Worker
secrets R2_ENDPOINT / R2_KEY_ID / R2_SECRET (token: Object Read & Write, that bucket only) and prefers R2 over B2.
All 27 stored items (863 MB) copied from the GitHub release copies; each re-downloaded through the Worker's signed
R2 link and sha256-matched (27/27). Index entries unchanged (asset "b2:<sha>" = content-addressed object). Backblaze
bucket and B2 secrets are unused now; keep or delete. Full key-only install on R2 not re-run yet.

**Footage/skill styles on RunPod (2026-11-27, merged to main 2026-11-29):** registry style `footage`
runs a skill's own render script on a pod (docs/KIT_WORKFLOW.md "Footage styles on RunPod"; `vf footage`). Live:
Worker 2c3d0e34 (deployed from the branch, now merged into main, so deploys from main keep the footage routes
and the v1-DNS fix below), image bdb89980… (renderer run 45964938451, qualify-image 45966641659 passed).
Qualified with doomsday-peggy (22:20, 633 shots, bundle 5196d0da…, 171 files 1.76 GB in R2 `footage/`): job
j_7968d4b6b6d04333 on a CPU pod (EU-RO-1, $0.96/h): download + render 7.5 min, $0.19, pod deleted (done). Against a
local render of the identical bundle: 40222 = 40222 frames, 1340.74 vs 1340.73 s, mean SSIM 0.987, 96.5% of frames
≥ 0.95, many bit-identical; the rest are 19 shots offset by a few frames (AV1/VP9 input seeking differs between Mac
ffmpeg 8.1.1 and the pod's BtbN 8.1.3) and 3 glitch-fx windows (random noise by design). One local window showed a
wrong shot (macOS concat on the external drive); the cloud one was right. Total qualification spend ≈ $0.22.
Found live: (1) `rest.runpod.io` has no DNS record (Cloudflare 530/1016), which held every create for 15 min; v1
530/1016 now falls back to v2 (never reached RunPod, so no duplicate risk). (2) Pods see the host's cores (192) not
their quota: footage jobs size parallelism from cgroup `cpu.max` and pin with taskset. gta/aviation/paper-style use
the generic `--dir/--cmd` form, not yet qualified. Text overlays (doomsday `captions`/`cards`) need `chromium`, which
the image now provides (Playwright headless shell, --no-sandbox wrapper); not yet exercised on a pod.

**Fathom style (2026-11-28):** skill `~/.claude/skills/fathom` (synced; tracked with `vf track`), cloned from the
Fathom Explores channel (museum scale-model 3D look, teal relief+Landsat maps, CRT explainer, schematic boards).
Pictures come from Kie.ai (stills `nano-banana-2-1`, clips `bytedance/v1-pro-fast-image-to-video`; key in the skill's
`secrets/kie.key`, synced, never in git; ≈700 credits ≈ $3.5 per 3 minutes). Renders run on RunPod through the
`footage` job kind (`skill: fathom`, `scripts/bundle.sh` + `vf footage`, pod runs `run.sh`): 3:15 sample rendered three
times, jobs j_6a205364d24f4041 ($0.25, slow 15-min boot), j_ab34978fa76b4aed ($0.07), j_e0f0132d43c8432d; 2026-11-29
rounds 3-5 (j_508d2a13b1e4414c, j_f1627f8aa8654d54, j_f4a7b38c41f34a3e, $0.01-0.04 each, crf 20 ≈ 180 MB) after a
full-length study of six videos: hero models reused across shots, bed shaped to the reference. Round 5 is within ~1
point of the reference on luma/contrast/loudness. Owner wants all heavy work on RunPod (pref #13). Rounds 6-7 (2026-11-29):
j_7fec297c5f9247a8 ($0.17) and j_0ac78749f5e64281 ($0.08); one try (j_a7ab3e3bc3634ecf) failed with "3 pods lost"
after ~20 min in rendering, so a footage job stuck far past its usual 2-5 min render is worth releasing and resubmitting. Style finished after round 7; claude.ai
reads it through `style_guide {style: "fathom"}` (docs/styles/fathom.md); `vf setup` fetches its whisper model and the
shared sound library, and `scripts/check_setup.py` in the skill checks a machine. Worker 0a090871 (2026-11-29) only
adds fathom to the footage style summary.
**Fathom first full-length video (2026-12-02):** "How Did This Happen? The Challenger Explosion", 24:35, job
j_376b79ee821b43c1: 29.2 GPU min, $0.43, preview ready ~27 min after submit (footage jobs report pct 0 the whole
time; that is normal). Kie: ~1,050 credits stills + 2,576 clips. Lessons: (1) every skill `sound.js` `measure()` ran
ffmpeg ebur128 through spawnSync with the 1 MB default buffer; a 20+ min file overflowed it, loudness came back null and
the mix was 20 dB quiet: now `framelog=quiet` + 256 MB buffer in all skills (fathom throws if unmeasured). (2) A reused
clip whose src + duration runs past the clip end makes FrameReader fail "no frames decoded"; the edit now slows such a
reuse (to 0.4x) then starts it earlier. (3) Per pref #70, clips whose end morphs get a free code camera move on their
still instead of a paid re-roll (25 of 130 in this video).

**OverSimplified style (2026-11-29):** skill `~/.claude/skills/oversimplified` (synced; `vf track` with node_modules
excluded), cloned from @OverSimplified (six most-viewed videos studied full length). Pictures from Kie.ai
(nano-banana-2-1 stills on #00FF00, keyed by `scripts/key.mjs`; pose variants are edits of one base sprite), music
from Kie's Suno API (`scripts/music.mjs`), maps drawn in code (EOX Sentinel-2 cloudless tiles, Natural Earth,
historical-basemaps). Renders through the `footage` job kind (`skill: oversimplified`). 3:00 Napoleon sample in
four rounds: j_c2a8a377d2f54864 ($0.07), j_d73abb3212684db9 ($0.05), j_affec6dcc1414b60 ($0.02), j_dc09f974e7514ea3 ($0.03), j_a2511590502b45c1 ($0.11), j_fb3d4ed54c7f4b9f ($0.09; round 5 = tube-cast rebuild), j_c8df31e91bb743ac, j_a354f4d2bcfe44da, j_f040d4c0d66240ac (rounds 6-8: code-drawn arms, head turns, whip pans); Kie ≈ 4,100 credits in all (Suno music ≈ 120 credits per cue, the biggest cost).
Pod lesson: 15 render processes on a 16 vCPU pod were killed (memory) when each decoded every sprite; the engine now
decodes pictures lazily per chunk and retries a failed chunk once. Kie refuses edits whose reference shows a pipe or
children ("flagged as sensitive"). Logs: style-kits/_refine/oversimplified/2026-11-29/.

**ToyAutopsy style (2026-11-29):** skill `~/.claude/skills/toyautopsy` (synced; `vf track`), cloned from the Toy
Autopsy channel (seven most-viewed videos studied full length). Countdown scrapbook look: AI product photos/clips
(Kie.ai nano-banana-2-1 + Seedance, hero product passed as refs) in Polaroids/retro TVs/monitors over AI flat hub
rooms, Anton stamp plates, blister countdown cards, blueprint/map/fact cards drawn in code (`engine/lib/toy.js`), Suno
music. Layout rule checked by `node engine/render.js qa <edit.js>`. Renders through the `footage` job kind
(`skill: toyautopsy`). 3:15 sample over the reference voice in six rounds: j_c724cdf423d34908 ($0.02),
j_3a3ee9695de54dba ($0.03), j_454e28e61ac84fdd ($0.06), j_00f07b108cce4015 ($0.08), j_12fb79b391914722 ($0.02),
j_87181b4e81e44245 ($0.04); final luma/contrast/sat/cuts/LUFS within ~1 point of the reference. Kie ≈ 1,050 credits.
`vf setup` now also links `scripts/node_modules` to `engine/node_modules` for skills that have both. Logs:
style-kits/_refine/toyautopsy/2026-11-29/. Worker 30c943af (2026-11-29) adds toyautopsy/oversimplified to the footage summaries.

**Atrium style (2026-11-29):** skill `~/.claude/skills/atrium` (synced; `vf track`), cloned from the Atrium channel
(six most-viewed long videos + the two newest studied full length). Unreal-cutscene history reconstructions: Kie.ai
stills (nano-banana-2-1, hero leads passed as refs, each lead with one strong costume colour) animated with Seedance,
code-drawn extruded red titles (`gfx/titles.js`), newspapers (`gfx/paper.js`), routes/numbers over stills
(`gfx/scene.js`), date stamps/tags/steps (`gfx/cards.js`); `scripts/fetch_sfx.py` adds Mixkit trains/crowds/footsteps/
doors/room tone to the shared sound library (`vf setup` runs it). Lesson: demucs drops a reference's sub drone from both
stems; measure the bed in the voice pauses of the full mix. Renders through the `footage` job kind (`skill: atrium`).
3:19 sample over the reference voice in six rounds: j_7c7c0b49fc7142f8 ($0.06), j_f76316bd64ae442b ($0.09),
j_8b581b31bb674da0 ($0.08), j_c8415abd816046b5 ($0.05), j_7aebf86d370347ea ($0.06), j_0dc96153434548df ($0.05);
RunPod $0.40 total. Final luma/contrast/sat/cuts/LUFS/LRA within ~1 point of the reference. Kie ≈ 1,480 credits.
Logs: style-kits/_refine/atrium/2026-11-29/. Worker 1a3c6287 (2026-11-29) adds atrium to the footage summaries.

**Tactical Genius style (2026-11-29):** skill `~/.claude/skills/tactical-genius` (synced; `vf track`), cloned from the
Tactical Genius channel (six most-viewed + two newest long videos studied full length). Animated campaign maps drawn in
code: `gfx/bases.js` (Blue Marble satellite from NASA GIBS, seasonal relief from AWS Terrain Tiles with a Natural Earth
coastline land mask, OSM rivers via Overpass, NE roads; all cached per job and shipped in the bundle), `gfx/warmap.js`
(country tints, NATO counters, flag/portrait standees, arrows, clash blobs, Victorian place names that fade before
counters reach them, safe-area fades), `gfx/cards.js` (bio card, parchment scrolls, light leak); `render.js qa` checks
the layout rule. Only colourised public-domain portraits and Suno cues come from Kie (~48 credits for the sample);
archive is CC0 NARA "Big Picture" film. Renders through the `footage` job kind (`skill: tactical-genius`). 3:15 sample
over the reference voice in five rounds: j_34e5b4c09c9a4c87 ($0.08), j_ba94fd45c4a1477e ($0.03), j_bb9d6e67c5bc4094
($0.05), j_8678a54de9884e6d ($0.02), j_db979b817bbc4837 ($0.10); RunPod $0.28 total. LUFS/LRA/bed level/cuts/luma within
~1 point; contrast ~15 below the reference. Logs: style-kits/_refine/tactical-genius/2026-11-29/.

**GPU footage jobs (2026-11-30):** `acquire_gpu` takes `compute: "gpu"` (footage only; D1 migration 0007 adds jobs.compute) so a bundle that renders Blender shots gets a GPU pod; default stays CPU first. Worker c17bfd5f. Found when the atrium Blender pass on a 32-vCPU CPU pod ran ~5 s a frame and hit the $1.15 job cap (j_c0b09e560bec4bb6, failed "budget").

**Atrium rounds 6-9 (2026-11-30):** the style now uses a stock-3D CG look (prefs #26 replaces #22) and renders its
model shots in Blender on the pod (`engine/blender/`, Cycles + OptiX + OptiX denoiser, ~0.3 s a frame on a 4090) inside
the same footage job with `compute: "gpu"`. Closeness (`skills/atrium/scripts/closeness.py`) 63.8 % -> 90.5 %. Jobs:
r6c j_e8493d72f12a411b, r7 j_2220c3e2cf0d4fe8, r8 j_8b7b679cb97545f1, r9 j_28fa8851588644f8 (~$0.22 each); RunPod $4.18
in all this pass (two failed Blender runs $2.3), Kie 772 credits. Log: style-kits/_refine/atrium/2026-11-30/.

**Agent Flappy style (2026-11-30):** skill `~/.claude/skills/agent-flappy` (synced; `vf track`), cloned from the
Agent Flappy channel (six most-viewed + two newest long videos studied full length). Built on the oversimplified puppet
engine: Kie head+torso sprites (variants as edits of one hero), stick arms/legs with fork hands, ghosts + halos,
airbrushed speech ovals, word-by-word Montserrat caps, smoke date cards and flat state maps (US Census outlines) all in
code; host is our own raccoon. Renders through the `footage` job kind (`skill: agent-flappy`). 3:15 sample over the
reference voice in six rounds: j_7235a90708a84cb3, j_a3ff2d7b7a264759, j_8d6258d670ad42c9, j_0c61633425594cfd,
j_d57bc4881d8b4653, j_2c1d9bf646914d0c; RunPod $0.12 total, Kie 384 credits (~$1.9; balance 43 left, top-up needed for
new videos). Luma/contrast/sat, LUFS/LRA and mix bands within ~1 point; 15.7 vs 16.9 cuts/min. Prefs #27-28. Worker
e912a593 adds agent-flappy to the footage summaries. Log: style-kits/_refine/agent-flappy/2026-11-30/.
Round 6 (2026-12-01): cast redrawn flatter (felt-tip doodle prompt in PROMPTS.md), job j_48cb9b434e0a47de $0.012,
Kie 228 credits; Kie balance after: ~9,497 credits.
Round 7 (2026-12-01): thicker lines (scripts/thicken.mjs) and automatic arm poses (toon.js), job j_c7f1a32450a34651 $0.019.
Round 8 (2026-12-01): grey veil grade, luma/contrast match the reference; job j_e8a2ec081c82420a $0.016.

**Born in Lore style (2026-12-01):** skill `~/.claude/skills/born-in-lore` (synced: SKILL.md has the live-preferences
step), cloned from the Born in Lore channel (six most-viewed + two newest long videos studied full length; the newest
two moved to a 3D cel look, we follow the 2D top six). 2D vector motion comic on the oversimplified puppet engine plus
`engine/lib/lore.js` (tape/name/bubble/series/chapter/stamp/Polaroid/paper/TV/parchment map/VHS rewind, all in code).
Renders through the `footage` job kind (`skill: born-in-lore`). 3:15 sample over the reference voice in six rounds:
j_7b15154c93f342a2, j_ae96327128984750, j_10c9e252a1d849c0, j_0d975a5b76f64c7b, j_5ff5b2e6ff794db1,
j_163b471deb8340ee; RunPod $0.13 total, Kie 780 credits (~$3.9; balance 9,245 after). Luma/contrast/sat, LUFS/LRA,
bed level and cuts within ~2 points (28.3 vs 28.0 changes/min). Prefs #33-34. Worker ba983d00 adds born-in-lore to the
footage summaries. Round 6 (rigged limbs: arm cut-outs from armless edits, scripts/rig.mjs + toon.js rigDraw) j_9247bbbe79854c58 $0.031, Kie 78 credits. Rounds 7-10 restyle (chibi childhood cast, airbrushed puppets, relit by sets, busts, signs, pills; every Kie/key/rig/mix/compare step as a vf stage): r7 j_bcdbf96596be4a2f, r8 j_65d417fbc8394efd, r9 j_b1ecc1f461b34d21, r10 j_6341e7f12239463a (~$0.19 renders + ~$0.47 stages), Kie 690 credits (balance 8,555); r10 luma 74.3 vs 74.3, sat 13.4 vs 13.0, contrast 81.2 vs 78.6. Pref #37. Log: style-kits/_refine/born-in-lore/2026-12-01/. Round 11: commander rigged (armless re-rolled with the erase prompt, skill example/b4.json, 18 credits + $0.06 stages), j_ed6ee4378d024748 $0.046.

**Pod stages, all compute on RunPod (2026-12-01):** owner pref #124 (was #35, replaces #13): every compute stage of every skill
style runs on a pod, the Mac only orchestrates, so 10+ videos in one chat never slow it. Registry style `stage` +
`vf stage` (docs/KIT_WORKFLOW.md "Pod stages"): one pod job runs one command over an uploaded bundle and returns files
into the job folder (no preview/approve/Drive). Worker 315eca98 (D1 migration 0008 `jobs.result_json`; routes
`/sync/stage`, `/agent/<job>/output`, `/agent/<job>/result`). Presets `vf stage voice` (prepare_voice.mjs / .py, demucs
via uv on the pod) and `vf stage sound` (engine/sound.js; the sound library and paper-style sfx ship as with/home/...,
HOME points there). The whisper model (sha 1fc70f77…, 1.6 GB) and the sound library are stored in R2 `footage/`, so a
machine without the model can still run voice stages. Renderer image adds whisper-cli 1.8.4, yt-dlp 2026.11.23
(node JS runtime), uv 0.13.10, soundfile, `CHROME`. gta/aviation/paper-style sealed runs write `render.sh` and call
`render_on_pod.py` (copied into each run by new_run.py): the part's full render runs on a pod, local only if the pod
fails. Every SKILL.md has a "Where each step runs" section with the exact pod commands.
Verified 2026-12-01 (image 4913acf6, Worker f42aaf4a), ~$0.35 RunPod in all: `vf stage check` j_574c90a8b4014010
($0.008, tools present); born-in-lore sample (copy of born-in-lore-work/s1 as podtest/) with every stage on pods, run
in parallel: voice + demucs j_173d3cd0ed82468c (6 min, $0.075), keying j_4b5e149ac11242ba (79/79 sprites
bit-identical to the Mac), Kie j_eb719195c44c48b3 and Suno j_73bc46d1927b4744 (existing outputs skipped, no credits),
stills j_dbd2fdc8b6384843, sound j_673b25bce5994360 (mix nulls against the Mac mix at -91 dB), full render
j_609137c68dd845b4 (3.8 min, $0.056, Drive). Whisper on the pod vs the Mac on the same voice.wav: 514/515 words,
mean 0.04 s; demucs on pod CPU vs Mac MPS separates slightly differently (timings drift up to ~2 s on a music bed).
gta part render on a pod (j_2b9aace097b84333, 2.2 min, $0.04): 2604 = 2604 frames, mean SSIM 0.959, footage shots a
few frames apart (Linux vs Mac ffmpeg frame extraction). At test time RunPod had no CPU pods anywhere for a while, so
the selector fell back to RTX 4090 secure pods (EU-RO-1, $0.89/h, 7-14 vCPU quota) and later got US CPU pods.

**Setup and parallel-render hardening (2026-12-01):**
- Setup: big files (whisper model, voice models, sound library; 3.4 GB) come from R2 via `vf assets` (.vf/assets.json,
  8 parallel files, 8 byte ranges per big file, sha256-checked, original sources as fallback); npm installs, render
  browser, downloads and venv run concurrently; no npm for reference code under skill `style/`. Fresh Windows (GitHub
  runner, team key): 22 min -> 6.1 min (assets 269 s at the runner's ~13 MB/s); Vagon re-run with all assets: ~2 min.
- Playwright 1.55.0 -> 1.65.1 (2026-12-01, 4cc27f3): unzip works on Node >= 24.16 (Node 26.14 tested: 27 s), so setup
  installs the render browser again (Windows CI: 18-39 s). Image a2ebd70d… (Chrome for Testing 159, 1262 MB compressed)
  pinned in Worker 51126f5f (4d7e170); qualify-image 46623510589 passed (custom final, POV WebGL, blockworld score);
  pod `vf stage check` j_0cf5e8a38af64e6b ($0.0099) and flatglow final j_a3b9ff827b344e5a (0.8 GPU min, $0.011) OK.
  Skill renders on Chrome 159 match the Chromium 140 runs: paper-style part 1 j_d371e375a23141ec ($0.025, 76 s pod,
  2649 frames, SSIM 0.998), aviation-dev/v1 j_58286b2b41514945 ($0.061, 4998 frames, -27.2 LUFS, SSIM 0.996), doomsday
  3-min sample j_8aec087516b146a6 ($0.112, 5400 frames, captions/cards/quote crisp). Total requalification ~$0.23.
- Parallel jobs: a 16-stage-job load test from one Mac found (1) RunPod 429s and (2) the Worker's per-invocation
  subrequest cap stranding create claims -> 15-min holds -> failed jobs. Fixed in Worker 4b5104d7 (migration 0009
  `jobs.create_posting`: idle claims released after 90 s; 429 / refused-by-runtime = "not sent", retry in 90 s; no
  capacity retried for 10 min; watchdog runs <= 6 selections per tick). Re-test: 16/16 done, first 50 s, median ~7 min,
  last ~17 min (6 admissions/min + RunPod CPU scarcity).
- Vagon (Windows 11, demo9's Vagon) used for a real-PC install test 2026-12-01; shut down afterwards.
aviation and paper-style pod renders qualified 2026-12-01 through `render_on_pod.py`: aviation-dev/v1 (83.3 s, 60 fps,
4998 frames, sound bed rebuilt on the pod from the shipped library at -27.2 LUFS = the Mac's bed-v2) j_7abf2ecbbd634304
4.2 min $0.07; paper-style approved-look part 1 (88.3 s, 2649 frames = FRAMES, puppeteer + chromium) j_089e2bfbb5f441e0
2.4 min $0.04; paper-style `finish_part.py` mix + previews on a pod j_9bc2a9ac6b9348d2 $0.02. First aviation try failed
because run code reads `reference/geo`: render_on_pod.py now ships reference/ (without stills/sheets) and never falls
back to the Mac when render.sh itself fails on the pod (it returns the log); it retries once, then renders locally only
when RunPod is unavailable. GPU fallback pods keep minVCPUPerGPU 8 (a 16-vCPU first attempt would double v2 create
calls per region; reliability first).

meidastouch (faceless clone of MeidasTouch, owner pref #39; skill `~/.claude/skills/meidastouch`, synced) built
- 2026-12-04 meidastouch s2 round 2 (channel mix: footage 59 %, web pages 36 %, real X post screenshot 5 %): render j_18b3ee4935254841, 1.8 GPU min, $0.016; edit at /Volumes/KIOXIA/meidastouch-work/s2/edit.js (round 1 kept as edit-r1.js).
2026-12-01 in 4 rounds over the first 3:15 of the reference's most-viewed video (their voice, internal test only):
renders j_831e2a0917284928 $0.047, j_7b20b0024b264322 $0.040, j_336b18ca938448f3 $0.050, j_deb46ea15111460b $0.069;
stages (demucs x3, Kie x2) j_8a345807c6a54e06, j_380a349cfda24910, j_8fb263fbdfc04196, j_26d710c966c047dd,
j_742f2b33ea3844e3 ≈ $0.34. Kie 236 credits. Log: style-kits/_refine/meidastouch/2026-12-01/. Found and fixed in
meidastouch + fathom `engine/lib/media.js`: `-t` after `-i` cut slowed clips (`speed < 1`) short so they froze; the
other canvas skills' media.js copies still have it (only matters when a shot uses `speed < 1`).
2026-12-04: meidastouch rebuilt to REAL sources only (prefs #113-#115): new `M.webShot` (real page capture + highlighter),
`scripts/scout.mjs` (pod page captures), BRAND.md source mix. Sample s2 (first 3:02 of SqxdHjwWvzk, their voice, internal):
stages j_9247f85c7aac4a4e, j_6c2911bc5cdc45b8, j_d7b1a97cbe6d4c39, j_e3ef776d69fa4ff2, j_c2ae5f89fc0f4be6, j_4f3a386ecef848d5 (~$0.19);
render j_a75fc2e74bbb47a4 $0.064. Work dir /Volumes/KIOXIA/meidastouch-work/s2.

critical-latitude (faceless clone of Critical Latitude, prefs #44-#46; skill `~/.claude/skills/critical-latitude`,
synced) built 2026-12-01 over the first 3:15 of the reference's most-viewed video (their voice, internal test only):
renders j_be915b942e39494b $0.036, j_0e61fb48ff41499d $0.098, j_7d7f2560394340fd $0.033; stages (demucs, Kie x3,
sound x3) ≈ $0.30; Kie ≈ 370 credits. Log: style-kits/_refine/critical-latitude/2026-12-01/. Worker redeployed at
4ca7ee5 (version 99cabd27, only the footage style summary changed). **Blocker 2026-12-01 ~14:30 IST: Google Drive
storage quota exceeded** — `/upload-session` returns 500 (Worker log: "drive session 403: The user's Drive storage
quota has been exceeded"), so every final render fails at upload after 3 tries (round 3 j_c640c1512d5742dc and
j_3e9aa94fadfa41cc, another session's j_6fb46c840ff64a3a). Free space in the factory's Drive, then re-run round 3
from bundle 6bda42b0a3ccd20c3dc3f49c8812ad91cd06bd3c23f555c6ed9b8e435b44dd0d. The skill's media.js now has the
slowed-clip `-t` fix (copied from fathom).

**the-good-steward (faceless, skill, synced) built 2026-12-01** from The Good Steward channel (household-tips
countdowns) over the first 3:15 of its most-viewed video (their voice, internal test only), 5 rounds (r0-r4): b-roll
metrics within a point (luma 147.3 vs 146.8, contrast 107.6 vs 107.8, sat 11.1 vs 12.3, 16.5 vs 15.7 cuts/min,
-21.1 LUFS both, LRA 2.6 vs 2.5). Renders j_be810f835672447d $0.071, j_0b6efeab11c148c7 $0.074, j_98170d71bf6b47b2
$0.034; r3/r4 as stages j_89bcc66c4b5c48cd $0.040, j_178c125a731e4559 $0.040 because footage uploads fail on the full
Drive (j_6fb46c840ff64a3a, j_84e41d90ec3549f7 failed at /upload-session). RunPod total ≈ $0.96, Kie ≈ 1,450 credits.
Log: style-kits/_refine/the-good-steward/2026-12-01/. Workaround while Drive is full: render the footage bundle with
`vf stage --no-skill --cmd '["bash","run.sh"]' --get final.mp4` (file returns through R2).

consumer-exposed (faceless clone of Consumer Exposed, prefs #40, #49, #50; skill `~/.claude/skills/consumer-exposed`,
synced; new toolkit `engine/lib/ce.js` on the toyautopsy canvas engine) built 2026-12-01 over the first 3:15 of the
reference's most-viewed video (their voice, internal test only), 5 rounds: footage renders j_af65f0dfef8d40e1 $0.06,
j_c55027502d284a02 $0.05, j_7065925782654a7c (rendered, failed at Drive upload: Drive full); then rendered as stage jobs
that return the mp4 through R2: j_3596587cc618432b $0.08, j_5ca7cf7fd25745e2 $0.08, j_cc99e420336e49e7 $0.09. Stages
(demucs, Kie x4, Suno, sound x4) ≈ $0.35; RunPod total ≈ $0.76. Kie ≈ 765 credits. Log:
style-kits/_refine/consumer-exposed/2026-12-01/. Worker redeployed at 6f5a532 (version 72ce74be, only the footage style
summary changed). Workaround while Drive is full: `vf stage --job <job>-cloud --skill <id> --no-skill --cmd
'["bash","run.sh"]' --get final.mp4` renders a canvas skill's bundle on a pod without the Drive upload. The sound stage
now ships edit.js too (cues read cut marks from it). This skill's media.js has the slowed-clip `-t` fix. Audit rounds 6-8 (stages
j_4f5c1c93f9a64e37, j_c9cf2465e9bb4363, j_ff169e3904c44561, $0.16): no held clip frames (`render.js qa` now checks
clip lengths), stills keep moving like the reference; RunPod total ≈ $0.94, Kie ≈ 781 credits.
Drive switched 2026-12-01 ~15:40 IST (owner pref #51): Worker secrets GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN and
DRIVE_FOLDER_ID now belong to demo9gss@gmail.com (Cloud project video-factory-drive-516410, OAuth app "Video Factory"
in Testing with demo9gss as test user, Desktop client; folder "Video Factory" 1rEfm09ieavdlDGCxED8PZm9LqNMleLjz;
5.5 TB quota). Smoketest passed (resumable upload, md5 verify, share). critical-latitude round 3 delivered through it
(j_074c923f87ac4da2). The old lahari4gss Drive is full and no longer used. The OAuth app is published (In production,
unverified, drive.file only; branding links = Worker /about, /privacy, /terms on lakshmansai121.workers.dev), so the
refresh token does not expire after 7 days. If uploads ever fail with drive_auth, re-run `scripts/google_oauth.py auth`
(client file scripts/client_secret.json, git-ignored) and put GOOGLE_REFRESH_TOKEN again.
critical-latitude rounds 4-5 (2026-12-01): j_f0385a5e511e4a3e $0.086, j_e518f50431184243 $0.087, sound stage $0.024; atlas engine gained ridge shading, coastline and shelf colour; board helpers added (showcase.js).

**Talking-head host on any style (2026-12-01):** owner prefs #52-#53. Intake asks talking head or usual -> style ->
full screen or corner. `scripts/host.py` (check + compose; per-segment audio cross-correlation keeps lip-sync),
`vf footage --host <dir>` composites on the pod before preview/approve/Drive; rules in docs/host/ (FULLSCREEN.md =
owner's Critical Latitude host-frequency file, CORNER.md = default until the owner gives corner rules). Pod test
j_b1a1f7c88170460c ($0.13, 60 s sample, sync exact; first try j_91f1d94f8e334c05 failed on a Python 3.12-only
f-string, fixed). Not yet run end to end with a real host video.
Raw-take clean-up (2026-12-01, pref #54 replaces #52): `vf stage clean <raw> --job <dir> [--pacing tight|medium|loose]`
-> host.mp4 + edl.json on a pod (pauses to 0.18/0.35/0.6 s, retakes cut keeping the last try; each speech chunk is
whispered on its own because whole-take whisper writes a repeated line once). Pod test j_97a2d551f2ee444c ($0.015):
25.9 s raw with 2 retakes -> 12.7 s clean, same as the Mac.

**Reliability audit 2026-12-01 (rounds 1-4, all deployed):** Worker 92a20d52, renderer image
`sha256:0bf430f8a3272e934b0560b2843233e5c607d371dda3b2d2235b3ce64d9644c5` (dd166a6; qualify-image 46675946825 passed).
Commits 411f921, 1e1b25e, 22b010c, ea087fb, 8799a58, 6a5cc74, dd166a6 and the footage-lease fix.
- D1 was 244 of the free 500 MB (preview JPEGs = 224 MB): previews are purged a day after a job ends (reaper); now 42 MB.
  Watchdog budget query uses `state IN (...)` (rows read grew with every job, free limit 5 M/day).
- Sync: team keys may add only `~/.claude/skills/<dir>` roots; no dot-segment targets (a root at @repo/.git/hooks
  would run pushed code on every machine) on server and client; no overlapping roots; a case-only rename no longer
  deletes the file on Mac/Windows (two-phase pull, inode check); a file edited during its download is kept;
  SessionStart hook bounded (30 s pull + 15 s prefs). vf-selftest has a case-rename check (old code fails it).
- Drive: refresh token re-issued after the OAuth app went In production (the 10:04 UTC token was a Testing token,
  7-day expiry). Full Drive fails `drive_full` at once; an expired sign-in holds the finished video 20 min (503
  X-VF-Hold, lease extended, Telegram alert) before `drive_auth`. Upload errors count as `upload_errors`, not scene 0.
- Pod agent: final upload is its own step (a failed upload retries the upload, never re-renders); template
  `__ready`/`__seek` limits; ffmpeg EPIPE/early exit; Drive PUT timeouts; /spec and /error retry; tini as PID 1.
- Leases: approve/revise renew token + TTL; footage jobs get at least 2 h (a 3-min skill render with a host
  composite took 33 min and its 30 min lease expired mid-render, j_9f381ded1a4049ce); stage leases start when the
  command starts (first `stage_run` heartbeat, sent before the command).
- Stage jobs: time limit enforced on the pod (process-group kill, files still returned); a pod lost after the command
  started fails `stage_failed` (never re-run: paid Kie/Suno calls); a /result the Worker cannot store fails with the
  reason; a failed return upload no longer drops the others; POST /sync/stage is idempotent by client request_key;
  footage uploads carry an R2 sha256 checksum (opt-in `?checksum=1`).
- Ops: any RunPod pod status accepted (a new one stopped the reaper); watchdog/reaper failures alert hourly; held
  admissions rotate; CI checks the Worker pin equals renderer.yml PINNED; image apt uses the Azure Ubuntu mirror
  with retries (archive.ubuntu.com outage failed two builds); Windows TTS waits up to ~2 min for an AV-locked model.
- Qualification on 0bf430f8: flatglow j_b353fd4b9d4e4ebc (preview, revise_scene, approve, Drive via the new token,
  2.4 GPU min, $0.035); critical-latitude skill video j_9578926a2c4f455f (Drive, $0.041); `vf stage check`
  j_ff0621f3c7c741e4 ($0.014); 10 stage checks at once all done (first 2.6 min, median ~7 min, last 16 min: RunPod
  CPU scarcity + 429s, held and retried every 90 s), $0.145. Zero live pods after. Audit spend ≈ $0.25.
- Known, accepted: a heartbeat reply lost after its write can leave a queued command unseen (TTL/budget bound it);
  team keys can retire prefs and approve/release jobs (teammates are trusted); the install line carries the key
  (shell history, Worker logs) — revoke with `vf access remove`.
Host intro rule (2026-12-01, pref #55): talking-head videos open with ~30 s of host, overlays only when needed (`cuts.json`
`overlays`, PNGs from a pod stage; `vf footage --host` ships them; `host.py check` enforces the intro). Host tests:
2-min j_207329239cfe4c7c, 1-min with intro j_e2e4252ac4db4cad (footage) + stage backup. Footage job j_9f381ded1a4049ce
hung at 0 % for 35+ min on an RTX PRO 4500 GPU-fallback pod (no events after `rendering`); the same bundle as a stage
rendered in 2.5 min. Cause not found.

**Reliability audit round 5 (2026-12-02):** Worker 6c205955, renderer image `sha256:3ed60fe9e96499a03b54a8355dde1989d6fc4b1863a1a69f13be32bab010b10a` (5977e4f; qualify-image 46813319769 passed).
- Admission: a submit's selection runs in waitUntil, which Cloudflare cuts 30 s after the response; under CPU scarcity
  it was cut mid-POST, the create hold saw "absent" for 15 min and the job failed `failed_no_capacity`
  (j_4a0c68ee7cc84396; also j_bb15243dd4b24261 on 11-15). Request-started selection now stops before 20 s (event
  `selection_paused`, the watchdog continues in 90 s); a hold the full pod list has not shown for 5 min is released
  (`create_hold_cleared`) and re-selected with a new token (a late pod could never /hello; the reaper deletes it).
- Hung skill renders: no output and no CPU for 15 min (`VF_STALL_S`) -> the agent stops the command, sends
  `render_stalled` and self-destructs; the watchdog replaces the pod in ~1 min (was: wait out the lease, now >= 2 h).
- R2: footage/ (bundles, stage returns) was never cleaned: 20 GB on 12-02 (free tier 10 GB, ~15 GB in one busy day).
  The 5-min cron deletes footage objects unused for 3 days (25 per run, random start); an upload check that finds
  the object touches it (copy onto itself, verified live). Owner dry run: `POST /sync/blobs/gc {"days":3,"prefix":"footage"}`.
  The account has used all 5 free cron triggers (other Workers): add jobs to an existing cron.
- Host pipeline review (7 bugs: retake detection cutting real speech, joins tag drift on hand-edited keep, pause kept
  before a dropped retake, no-op zoom marks hiding long holds, corner intro not full screen + corner gap rule, negative
  audio offsets near 0 s, unvalidated --pacing): taken in by the host session's eased-camera rewrite (pref #58/#59;
  the zoom-toggle fix is moot there).
- Qualification on 3ed60fe9: flatglow j_1af497e404084bc0 (preview, approve, Drive, RTX 4090, $0.015); `vf stage check`
  j_cd34a6cc2a0f455e ($0.028, created 17 s after the deploy so it still ran the old image: version rollout lag).
- Checked fine: D1 32.8 MB, no live pods, no secrets in git history, failures of the last 7 days explained (stage
  failures are skill-side missing bundle files).

**neo (2026-12-02):** skill style cloned from the neo channel's modern look (skill `~/.claude/skills/neo`, synced; engine
from fathom + `gfx/hub.js` suspect wall, `docShot` masthead/serif/`center:'content'`, auto dark plates on
`locStamp`/`placeText`, 2:1 bars via `edit.aspect`), prefs #67-#69. Built over the first 3:15 of the reference's
most-viewed video (their separated voice, internal test only), rounds 0-4: footage renders j_c31547d8cab24d35 $0.04,
j_8f4b95c44de647cb $0.09 (one preview revision), j_40f32e00276b4175 $0.04, j_b07a0ff984ec40d1 $0.04,
j_c19b196ca6fc4207 $0.06; stages (voice/demucs, Kie, maps, sound x8) ≈ $0.6; RunPod total ≈ $0.9. Kie ≈ 1,010
credits (balance now ~420, shared with other sessions). Final vs reference: luma 76.7/77.2, contrast 95.0/93.6, sat
11.6/11.5, 9.2/8.0 cuts/min, -15.7/-15.5 LUFS, all 11 dimensions 9. Log: style-kits/_refine/neo/2026-12-02/. Worker
redeployed (version 0b5818d6, only the footage style summary and the acquire_gpu description changed; admission "1"
kept; the live version before it, 6c205955, matched main).

**fathom + neo colour/life fix (2026-12-02, prefs #73 replaces #15, #74):** owner found both looks too grey/teal and
"dry". Engine (`engine/lib/compositor.js` in both skills): GRADES now full saturation + vibrance (`vib`), cool-shadow /
warm-highlight split, knee 0.86-0.9; automatic life passes on picture shots only: highlight bloom (`edit.bloom` 0.22),
drifting dust/haze motes (`edit.dust` 1), default slow push + drift for stills without `cam`; grade clamps now (clip
frames are Node Buffers). Re-grading old assets: SATAVG Tigress 5.7 -> 12.7, Escobar 11.6 -> 19.4. PROMPTS.md now asks
for painted accents (fathom) / warm practical lights (neo) in every still; BRAND.md "Colour and life" sections. Videos
rendered before this keep the old look until re-rendered (no new Kie spend needed: the grade alone lifts them).

## Loudness (owner pref #72, 2026-12-02)
Every final leaves the pod at -14 LUFS integrated, true peak <= -1.5 dBTP (`renderer/engine/ffmpeg.ts` `loudnessFilter`:
plain gain + 4x-oversampled alimiter at -3.5 dB, up to 3 correction passes; loudnorm dropped because its dynamic-mode
fallback landed 1.4 LU short on peaky mixes). Renderer image pinned sha256:d232b18a…c488 (commit 7b3ae51), control plane
deployed. Already-finished videos were fixed with an audio-only pod job (`~/Downloads/.loudfix/run.sh`, video copied):
Challenger, Tigress, Sampoong, Mariana Trench (-15.8, TP -0.8), Nonstick (was -43 LUFS: its sound mix came out 23 LU too quiet), neo/Amazon samples. Escobar
already measured -14.2.
- 2026-12-07 (181f38c): the AAC encode overshot the limiter by 1.5-5 dB of true peak on transient-heavy mixes (Maine
  video left the pod at +1.2 dBTP). `encodeLoud` (ffmpeg.ts) now encodes, measures the true peak and re-encodes with the
  ceiling lowered by the overshoot + 0.3 dB, at most 3 encodes; used by footage `normalizeLoudness` and `renderFinal`.
  Image sha256:bb587df5…ded1f3 pinned (100f900), qualify-image 47752546972 passed, Worker f869f2aa, admission on.
  Check: Maine re-delivery measured -14.8 LUFS / -2.7 dBTP (the extra passes cost ~0.8 LU on very peaky mixes).

## Music: own tracks only (owner pref #84, 2026-12-02)
YouTube Content-ID claimed the Mariana Trench upload (and others) for "Melody or lyrics": Undertow, I Walk With Ghosts,
At The End Of All Things, Aphelion, Convergence = Scott Buckley tracks from the shared sound library (CC BY, but
registered in Content ID). Fix: 36 original Suno instrumentals (Kie V4_5PLUS, ~680 credits) in the library's
`music/own/<mood>/` (moods dark_bed / tension_pulse / neutral_ambient / reflective / relief, catalogued in library.json),
each crossfade-looped to >= 7 min and loudness-matched one-to-one to the Buckley track it replaces
(`music/own/RETIRED_MAP.json`; generator + prep in jobs/own-music/). Buckley files moved off the library to
/Volumes/KIOXIA/retired-music/buckley; `fetch_library.py` no longer downloads them; every skill's `engine/sound.js`
`find()` throws on a buckley path and aviation's `library.js` excludes them. Library re-published (`vf assets publish
sound-library`). The 6 delivered videos (Challenger, Tigress, Sampoong, Nonstick, Mariana Trench, Escobar) had their
cues remapped (`cues.js.buckley.bak` kept), were re-mixed and re-rendered with the current fathom/neo engines.
New music for a video: Suno through the skill's `scripts/music.mjs` (instrumental) or pick from music/own by mood.
Re-renders 2026-12-03 (own music + current fathom/neo engines): Mariana j_64728ff6b4b8470a, Escobar j_5e372dee63ce486d,
Sampoong j_1c0d770e46b04554, Tigress j_d100681414054133, Challenger j_62c3242e507644a3, Nonstick j_15c681ec5a214ecc
(49.8 GPU min, the longest); RunPod ≈ $2.85 renders + $0.33 sound stages. All finals -14.3 LUFS, full length.

**toyautopsy full-length QA (2026-12-03, amazon job):** `render.js qa` over a 25 min edit is OOM-killed (exit 137, empty output) in one process on a CPU pod; run it in 200 s ranges with `xargs -P 4` (`qa edit.js 0.25 <from> <to>`). Pod voice stage timed out on whisper threads; prepare_voice now honours VF_THREADS. Sound stage ships cues.js alone (inline marks into it). Final j_221d705e8fcb40ab: 23.6 GPU min, $0.38, -14.2 LUFS.

**good-steward full Amazon video (2026-12-03, 26:43, 327 beats):** RunPod returned `failed_no_capacity` four times in a row (CPU pool: j_cc89db7b64074969, j_76886178b9594d0b, j_9f9ac4559f47474f; GPU pool: j_fe4bf3fe5e474c7a), $0 charged, so the final was rendered locally (pref #7 fallback): 896-1193 s render on this Mac + compose. Local renders skip the pod's loudness step: the local file measured -21.2 LUFS and was normalized with two-pass loudnorm (-14 LUFS / -1.5 dBTP, video copied). host.py compose fixes (uncommitted at time of writing): host segments are seeked on whole frames half a frame early, and the overlay offset uses `round(t0/TB)`; before, a non-frame-aligned segment start plus truncation ran the host one frame early, so a jump cut on a host out-point showed one frame before the style video's cut (read as flashes at 6 of 8 host edges). good-steward `gfx/gs.js` stamp: ink-wear specks used destination-out on the main frame (punched black holes); now painted in the backing white.

**good-steward Buffett video (2026-12-03, job jobs/gs3, 27-min take → 23:21 clean, 263 beats):** `host.py cut` builds
one ffmpeg graph of every piece (506 here) and was on course for ~7 h, so the job used `jobs/gs3/plan/fastcut.py`:
each piece cut in parallel with exact frame counts then concatenated, audio sliced from clean_audio.wav with numpy
(same atrim bounds, 6 ms fades), ~12 min total. Worth folding into host.py. Run host.py with /usr/bin/python3 (the
Homebrew python3 has no numpy). Blind checks took three rounds (103 → 9 → 2 fails); beats with no honest footage
became drawn cards in edit.js (about 32). Rendered locally (free fallback, pref #7), b-roll 630-661 s + compose. Render audit failed 19/240 first time (portrait stills cover-cropped to the chin: pre-crop a 16:9 face region, the still `cam` y has no effect after media.js cover-crops; tags over documents; other channels' lower thirds), all passed after fixes. compose/scan flags 11 "flashes" that are false positives: one real host edge each plus duplicate-frame judder (0/11/0/8 diffs) in low-fps archive clips counted as a second cut. Loudness: loudnorm linear mode stopped at -14.7 (TP-limited); used volume +10.2 dB + alimiter 0.74 at 192 kHz → -14.1 LUFS / -1.7 dBTP.

**gs3 text-box fix (2026-12-04, owner pref #92):** owner rejected an off-centre "1963" host callout. Cause: text drawn at
hand-picked x/y inside fixed boxes (numCard's 3D extrusion on a small plate, guessed plate widths, `measureText().width`
with letterSpacing). Fix: `G.calloutCard` (host callouts), statTag/keywordPop plates from ink bounds, and
`engine/lib/cards.js` (`stack`/`bigCard`/`docCard`/`dealCard`) for drawn cards. Full audit (frames every 2 s + every text
moment) also found pillar/letterbox bars on 8 clips (cropped to `*.nb.mp4`, footage.refix_93). RunPod footage jobs
j_d2965b93487641b8 (CPU) and j_3d172ca5b5c5458c (GPU) both failed_no_capacity, $0; rendered locally. Background renders
die when the Claude session ends: start long renders with `nohup … & disown`.

**agent-flappy "Hitler's Private Life Explained in 24 Minutes" (2026-12-03, 26:07, ~357 beats, job folder jobs/hitler, bundle 271eba4a…):** RunPod footage jobs j_9574ac53fd6d442b, j_abbda1ca86c0424c and j_d5a472994eb74a30 (GPU) and CPU stage j_cf25ac0b8db94746 failed `failed_no_capacity`; local fallback render took 1510 s, measured -14.3 LUFS (agent-flappy `scripts/run.sh` now does the pref #72 two-pass loudnorm before rendering, both on pod and local). Kie (Nano Banana) refuses most Hitler expression edits (angry/happy/sleepy refused twice): use talk/base sprites plus drawn cues (a "Z z z" for sleepy). Era B mix uses own Suno beds (bed_dark/war/quirky/end, two takes each, in ~/AviationSoundLibrary/music/own with library.json entries tagged `own`).

**agent-flappy era B pass (2026-12-03):** owner pref #91 (replaces #27/#32): their latest look, constant motion. New
`engine/lib/af.js` beat-list framework in the skill (framings, camera moves kept inside the set, big pull-backs, back
views, bubbles placed off faces, stamps, effects, war maps, archive frames), `scripts/mkassets.py` (era B Kie prompts),
`scripts/pace.py` (cuts at scene 0.2/0.1/0.06, motion, still share). 100 s test over the Hitler voice: 19.2 cuts/min,
motion 5.6, 22 % still frames (theirs 13-21, 4.4-7.2, 19-25 %); colour 113/128/17.6 (theirs ~112/125/18). 60 fps now
default; 100 s renders locally in ~170 s. Log: style-kits/_refine/agent-flappy/2026-12-03/SUMMARY.md.

## RunPod account switched (2026-12-04)
Since about 2026-12-02 every "failed_no_capacity" (the good-steward Amazon, agent-flappy Hitler and spicychip jobs) was
really RunPod 402 "balance too low": the old account's balance was -$0.002. The control plane now reports that as
`no_funds` with the balance (b3ebbdd). The factory moved to a new RunPod account (owner's key, $50 on 2026-12-04):
Worker `RUNPOD_API_KEY` and `RUNPOD_REGISTRY_AUTH_ID` (new `vf-dockerhub` entry, made by the `runpod-registry`
workflow), GitHub secret `RUNPOD_API_KEY`, synced `secrets/runpod.key`, and `~/.runpod/config.toml` on the Mac.

## 2026-12-04 toyautopsy amazon v3
- Final: job j_57d47f872e534bd7 (9.2 GPU min, $0.15), 25:35, mix -14.2 LUFS. Gap-study upgrades are in the skill (SKILL.md "Lessons 2026-12-04").
- YouTube bot-walls RunPod IPs: YouTube fetches (yt-dlp sections, storyboards, subs) run on the Mac; all rendering, QA, sound and page measuring on pods.

## 2026-12-04 good-steward gs4 trial (any-licence YouTube, NOT adopted)
- Owner trial of looser rules on the first 10 min of a 30-min take: any-licence YouTube clips 4-6 s, slight zoom +
  brightness, corner brackets, channel-name credit bottom-right. Rules live only in jobs/gs4/trial/ (source.py,
  accuracy.py); pipeline and prefs still follow #94 until the owner decides.
- RunPod job j_124aeba7a33147d1: 12.1 GPU min, $0.19; 1 h 34 min from Drive link to final (old way ~4 h).
- Fixed on the way: bundle.sh now ships words.json; a host.mp4 cut outside host.py needs the joins tag
  (host.py compose refuses without it); beats must start on the snapped host edge or compose flags single-frame flashes.

## 2026-12-04 washington-minutes style (new skill style)
- Cloned @WashingtonMinutes as the `washington-minutes` skill (~/.claude/skills/washington-minutes, synced): fathom canvas
  engine + new gfx/wm.js (navy desk, Barlow caps, credited PD/CC photo cards, documents, audio cards, cheque/people-grid
  props, ticker, mask transitions), sound.js with per-cue loudness, scripts/mixstats.mjs (demucs bed bands),
  scripts/compare.sh (side-by-side sheets + lab metrics), source.py for licence-checked photos.
- Sample over their most-viewed video's first 3:15 (their voice, internal only), rounds 0-4: footage renders
  j_9e445c5422734d44, j_7b1d39ee57c945ef, j_260cfdf744f84939, j_7220b21db5434bc7, j_48594fdec53d492b ($0.11 total);
  stages (voice/demucs, Kie, 2 mix checks) ≈ $0.35; Kie 52 credits. Final vs reference: luma 86.2/83.5, sat 12.3/12.1,
  motion 6.7/7.8, 19.7/21.5 changes/min, -14.0/-14.7 LUFS. Log: style-kits/_refine/washington-minutes/2026-12-04/.
- Prefs #100-#102. Worker redeployed (version 916fcc7a; only the footage summary and acquire_gpu description; the live
  version before matched main b3ebbdd; admission "1" kept). Wikimedia rate-limits full-size downloads (429): use the
  API thumburl at 1920 px, one request at a time.
- Audit rounds 5-8 (frame-pair audit: 18 gaps + 22 missing families fixed in wm.js; new families stamp, calendar,
  timeline, bars, vs, slots, equation, streetMap, clipFrame, loupe, exhibitTag, subscribe, endCard; 2 PD White House
  clips): j_c1ed4f6bf45b44e0, j_b4edf449810143cd, j_26c077b3241e44b9, j_f7f3d8f8aecc4e8f ($0.15). A 7 % layer zoom
  pushed edge cards out of the safe area: layers now push 1 % + 10 px, motion comes from the photo push/pan inside
  frames. r8 vs reference: luma 83.3/83.5, contrast 126/130, motion 7.5/7.8, sat 11.4/12.1, 20.0/21.5 changes/min.
- Story-grammar families added to wm.js for rules 5/14/16/18/19 (checklist, term, answer, tally, sigLine, pair, portraitRow,
  redact; chapter band text moved to x 130; photo captions shrink to fit the card; sting ignores o.name, pref #119).
  Layout-checked on RunPod with style/example/families.js (j_6eff6d66f2084fda, j_6528fed944e24b88).

## 2026-12-04 the-washington-chronicle style (new skill style)
- Cloned @TheWashingtonChronicle as the `the-washington-chronicle` skill (~/.claude/skills/the-washington-chronicle, synced):
  dark charcoal case-file set, serif caps cards with orange accents, PD/CC footage + official portraits with serif
  captions, karaoke soundbites with a two-plate lower third, own dark bed 21 LU under the voice. Renders as a `footage`
  job (bundle.sh + `vf footage`), ~2.7 GPU min / ~$0.04 for 3:15.
- 5 sample rounds over the first 3:15 of fBpi1eqfNNg (internal only): j_9f7c708488dc43c4, j_7ad5ae57c1124a87,
  j_12cfc49a57454164, j_302bd2c1610444e6, j_1b37de12c7b44180. Final vs reference: luma 60.0/60.1, contrast 67.9/66.1,
  sat 8.4/12.3 (their TV studio footage, not usable), 11.1/11.1 cuts/min, -14.2/-14.2 LUFS.
- Spend: RunPod ~$0.69 (renders + 3 sound stages + asset stages), Kie 16 credits (~$0.08). Prefs #103-105.
- Engine fix: compositor applyGrade clamps before writing to the Uint8Array (sat > 1 wrapped bright reds to green).
  Ported 2026-12-04 to agent-flappy, atrium, born-in-lore, consumer-exposed, critical-latitude, meidastouch,
  oversimplified, steve-talks-food, tactical-genius, toyautopsy (aviation, good-steward, the-good-steward already
  clamped). Log: style-kits/_refine/the-washington-chronicle/2026-12-04/.
- Audit rounds 5-6 (owner asked for a full gap audit): j_5a3e701726a94752 ($0.016), j_7f3f8b3d721947e5 ($0.050), sound
  remix j_8e4b4d00e2d340d2 ($0.022). Round 6 vs reference: luma 59.0/60.1, contrast 66.4/67.1, sat 8.2/12.4, 32/31 cuts
  in 195 s, -14.2/-14.2 LUFS. Added the missing caps/number cards, word+kicker chapter card, full-page letter (own
  generic seal), screenshot post, quote/portrait/source kickers, `fit:'contain'`; grade chron gamma 1.36/contrast
  0.85/sat 1.8. Commons "Robert Garcia, 2026.jpg" is a California assemblymember, NOT Rep. Robert Garcia: never use it.

**washington-minutes "Huang DELETED His Messages With Trump" (2026-12-04, 13:24, all compute on RunPod):** footage job
j_f073c755833b404e (7.9 GPU min, $0.095), -14.2 LUFS, 176 shots, 24 PD/CC photos + 18 Kie stills. Wikimedia rate-limits
the Mac IP (429 / robot policy): source.py now fetches 1920/1280 px thumbs instead of originals, and bulk searches run on
a pod. Drive downloads work with `drive.usercontent.google.com/download?id=<id>&export=download&confirm=t`.
v2 (owner: "not close to their storytelling and pacing"): 8-reference study -> BRAND.md rules 11-20 (real PD soundbites
12-20 %, cold open on a clip, WHERE IT STANDS + checklist, EXHIBIT bars, no same layout twice), new scripts/splice.mjs
(bites into the voice track, splice_map.json) and audit_edit.mjs; bundle.sh now packs splice_map.json. 13 bites (4 White
House, 9 Senate Banking webcast banking120326), 882 s. Finding a long hearing's bites: do NOT whisper the whole 3.5 h
webcast on a pod (hit the 60/75 min limits twice); take a YouTube upload's captions on the Mac (text only), whisper 3 x 2 min
webcast windows on a pod to get the offset (webcast = captions + 714.3 s here), then cut/whisper only the bite windows (5 min, $0.07).
v2 render j_f68b87f4de254011 (30.4 GPU min, $0.70, 14:42), Drive 1WrDEAWFKBFx3yISlhkXJUC2wkIXZpgV3 (public link), replaces v1 in ~/Downloads.
Footage previews after revise_scene showed the previous bundle on most frames: verify the downloaded final, not the previews.

## 2026-12-04 the-washington-chronicle: "Trump Sued the Wall Street Journal for $10 Billion..." (10:05)
- Job jobs/wsj-twc (local only). Voice, Commons fetch (j_8b1bf44606ef45c5, $0.37), Kie 14 stills (j_94f926b154f14516),
  sound (j_a703bcd0624240cb), render j_b657e239be414259 (2.5 GPU min, $0.04). First render j_e897082d821f49e4 failed:
  bundle.sh only packs videos named as literal '<dir>/<file>.mp4' strings in edit.js (a template string is missed).
- Commons gotchas: "President Trump Delivers Remarks, Oct. 6, 2026.webm" at ~300 s shows another speaker;
  "United States Capitol Dome Restoration.webm" has title cards and an interviewee (s 2, 40, 60); the 1211 Avenue of
  the Americas photos show tour buses and a news ticker. White House remarks videos carry a "TEXT POTUS" bar at the
  bottom: cam scale >= 1.35 centred y 0.38 crops it.
- v2 (owner: "not close to their storytelling and pacing"): rebuilt people-first per BRAND.md storytelling rules / pref #121,
  no brand (#118), no AI stills. New PD footage: Leavitt briefing Sep 9 2025, Air Force One gaggles Sep 21 + Nov 14 2025
  (no bar), Cabinet Jul 8 2025, Turnberry Jul 27 2025; v_hearing (C-SPAN bug) dropped. v_trump.mp4 is cut to 600 s:
  in-points past it fail the render ("FrameReader: no frames decoded"). Final j_8b3f42ce25ca4ba8 (8.8 GPU min, $0.20),
  Drive 19R7ra9D2UJjDzkbz5H3eCbJUpOUEPxsR (anonymous download works). Measured with study.py: 14 cuts/min, median 3.3 s
  (refs 8-11 / 3.1-4.4 s; v1 7.2 / 5.3 s). Credits: jobs/wsj-twc/credits_v2.txt.

## 2026-12-04 the-washington-chronicle: first full video (Nvidia / Huang, 13:24)
- jobs/huang-twc (own job dir; jobs/huang is a separate washington-minutes cut of the same voiceover by another session).
  Final render j_b589fd2764c24b29 (4.1 GPU min, $0.065), -14.2 LUFS / -3.1 dBTP, delivered to ~/Downloads with a
  credits .txt. All compute on pods (search, Kie 18 stills, 3 Commons fetches, sound x2, still check, audit) ~$0.65 + 72 Kie credits.
- Engine fix: sound.js now ends with a two-pass linear loudnorm to -14 LUFS / -1.5 dBTP (the alimiter left mixes at -15).
- Commons full-size downloads 429 on pods: use the 1920 px thumburl, one request every ~15 s (jobs/huang-twc/retry.py).
- No large public portrait of Rep. John Moolenaar on Commons (only 335x410): the edit uses a name card instead.

## 2026-12-04 epstein-vote (washington-minutes, owner voiceover 14:37)
- Job jobs/epstein-vote: 195 shots, recurring prop = the bill's blank presidential signature line (sigBlock/tally/row/pair/redactPair
  layers defined in the job's edit.js). 22 PD/CC Commons photos + 20 Kie stills (80 credits). Final render j_c2707ad22c2b4a60
  (first render j_b302831509e14c02 had stamps over portraits and the subscribe pill over a title; fixed). RunPod ≈ $0.44 total.
- Commons 429s on originals: originals under 1280 px fetch via the standard 500px thumb (jobs/epstein-vote/tools/wget.py logic);
  larger ones via 1280/1920 thumbs.
- v2 (owner: "not close to WM storytelling/pacing"): studied the channel's popular videos (jobs/wm-study), wrote BRAND.md STRICT
  RULES 1-10 + SKILL.md blocker section (pref #120), wm.js tracker/documentStrips page. Edit rebuilt (edit.v1.js kept):
  dated titles, EXHIBIT bars, running tracker (bill status), 10 PD soundbites (pref #122; clips/ins.json, 117 s = 12 %):
  Massie House floor Sept 1 2026 + Nov 18 2025 (C-SPAN logo/chyron cropped in the cut) and Massie's own Dec 18 2025 video.
  Dropped the Commons Bondi-hearing clip (C-SPAN cameras). Voice rebuilt on a pod by clips/voice.sh (insert at 0 needs no
  narrator part; fixed). Gotcha: `{...W.scene(...)}` breaks clip shots (compositor sets clipFrame on the copy): use
  Object.assign. Final j_cbed34df9c024c18 (16:43, -14.2 LUFS), Drive 1rjid5SD-DtRZAuVSuhtlpd_jNLE0GiEI. v2 RunPod ≈ $1.5
  (incl. $0.50 lost to a full-length word-level whisper timeout: transcribe short windows instead).

## 2026-12-04 steve-talks-food: new skill style (channel clone, internal tests only)
- Skill ~/.claude/skills/steve-talks-food (synced), work folder /Volumes/KIOXIA/steve-talks-food-work (outside git, never
  published). Refine log: style-kits/_refine/steve-talks-food/2026-12-04/SUMMARY.md. Prefs #106-#108, #111, #117.
- Faceless sample: 7 rounds, final j_dee48f62a6704c62 (luma/contrast/sat 89.8/100.6/12.7 vs 88.1/98.4/12.3, 18.8 vs
  19.1 cuts/min, cuts a median 0.03 s from the reference's, -14.0 LUFS LRA 1.7).
- Owner-take host test (pref #111): 5 rounds, final j_f51ba942a30c4818 (first 90 s: contrast 107.5 vs 106.4, 26 vs 24
  cuts/min, -14.0 LUFS LRA 2.1, music 16.5 LU under the voice). Lessons: the voice must come from the WHOLE clean take
  (`vf stage voice` after every clean); a raw take needs cues.voiceShape (LRA 15 -> 2); every board needs a big prop.
- Spend: RunPod ~$1.63 (stages ~$1.29, 14 renders ~$0.34), Kie ~160 credits. Worker already serves the id
  (list_styles / style_guide checked); not redeployed.
- Slow board builds (owner, same day): host rounds 6-8 (j_6af54dd1fb0e4abe, j_2e2a27352511463f, final
  j_d55516661485497c). New `scripts/buildscan.py`: the channel's boards hold 4-12 s and gain one element per spoken word,
  with 0.3-2 s flash bursts between; ours went from 4 % to 27 % of board shots >= 4 s (longest 9.6 s), 22.7 vs 24
  cuts/min, music >= 10 LU under the voice. Pref #126. Extra spend ~$0.35 RunPod.
- No-bounce entries (owner, same day, pref #128): host round 9 (j_1839eb3e0c56417b) after a frame-by-frame study of 4 reference
  videos: engine `popScale` is a 3-frame ease-out grow with no overshoot, pills fade, stamps/big words slam, photo cards hold
  still; lone props slide aside before the next lands. Check with the skill's `scripts/framestudy.py` (entry scan).
- Living boards (host round 10, j_d02fe887ff5e4365): counters tick, pages type, highlighters swipe, tags swing, props slide in, themed
  motes drift through empty space and fade near every element (`motes()` in the skill's style/example/host/edit.js).
- Host rounds 11-12 (j_e407f3abc28f4b2e, j_fe40ae7cf98242ee): full-frame illustrated story boards (S.person/S.face/
  S.room, comic sound words), near-black tinted boards, motes removed, each photo at most twice per video. Pref #129.
- Host round 13 (j_6543f023a6844c93): walking people, tally grid, highlighted quote card; host on one locked framing
  (owner pref #130: no punch-ins or zooms).
- Sound round 14 (j_d29d0ff163bc4bd6, 2026-12-05): channel sound studied on 24 windows; own synthesized kit in the
  skill (style/sfx, scripts/audio/kit.py), hand-spotted beats with music drops into sub booms (pref #132); mix within
  the reference spread (gap 14.5 LU, effects -7.7 dB vs voice). Final in ~/Downloads (round 14, sound design).
- Sound rounds 15-16 (j_47902946f1234610, j_497e6c840c8b4215, 2026-12-05): CLAP study of their effect families;
  kit v2 = Mixkit sources ranked by CLAP + EQ-matched (scripts/audio/kit2.py), dark-pluck Suno bed with a gentler
  musicShape, audit.py (demucs+REPET+CLAP) for every final. Pref #139 replaces #132. Bed CLAP 0.86 vs their 0.92.
  Finals in ~/Downloads (round 15, sound kit v2; round 16, sound matched to the channel). Studies ~$2.4 RunPod.
- Sound round 17 (j_e7fdbc502f9c42fa, 2026-12-05): music as exact 4-bar loops A/B (scripts/audio/loop.py); bed CLAP
  flat at ~0.86 (plateau), steadier bed. Final ~/Downloads (round 17, looped music bed). Clone total RunPod ~$6.8 over
  2026-12-04/05 (sound rounds 14-17 ~$4.0).

**good-steward gs5 (2026-12-04):** "12 Jeans Brands to Put Back (and 5 That Still Make Real Denim)", 22:46, owner's
talking-head take. Final job j_1039030cb8ca4c82 (19.8 GPU min, $0.32); earlier j_15d71981b1254236 failed 3x on the
compose flicker check (pref #61). Lessons: (1) `scripts/host.py cut` now cuts keep pieces in parallel (long takes were
too slow as one filter graph). (2) Footage entries must use job-relative paths or the pod can't find them. (3) The
compose flicker scan flags jittery handheld clips and fine weave textures next to a host cut; shifting `in` didn't help,
swapping the shot did. (4) The job edit.js must find the engine at `../skill/engine/lib` in pod stages (bundle.sh rewrites
it for renders only). (5) Blind sheets letterbox portrait stills; "bars" fails on stills are sheet-only. Many brand and
generic beats had no honest free footage: ~125 of 256 beats are drawn cards; AI 9.7%.

- 2026-12-04 the-washington-chronicle, huang-twc cut 2 ("Nvidia's CEO Told Senators 'I Don't Recall'..."): rebuilt after the
  4-video reference study (pref #121, BRAND.md "Storytelling and pacing: STRICT rules"): people-first, Anton caps, 0 AI
  stills, 262 shots (30 under 2 s), 7 PD Senate Banking soundbites spliced into the voice (jobs/huang-twc/splice.json,
  tmap.js maps narrator time -> output time; bundle.sh ships both). 14:16, GPU job j_944829a4c62c4b51 (4.4 min, $0.07),
  Drive 1fMRljuq-Mhb2IgyaPamr4kIC4ni7QEQN.

## 2026-12-05 wonny: new skill style (channel clone of Wonny / @Wonnylol, internal tests only)
- Skill ~/.claude/skills/wonny (synced), work folder /Volumes/KIOXIA/wonny-work (outside git; the sample re-voices the
  reference, never published). Refine log: style-kits/_refine/wonny/2026-12-05/LOG.md. Prefs #131 (fair-use excerpts,
  wonny only), #135-#137. Doc: docs/styles/wonny.md. Worker already lists it (list_styles skill_styles, style_guide
  serves SKILL.md); no deploy.
- Footage is 100 % real third-party posts as 1-6 s fair-use excerpts (0 AI). Sourcing runs on the Mac through one
  throttled yt-dlp queue (source.py lock + 4 s gap); optional throwaway-account cookies at the skill's
  secrets/youtube-cookies.txt (still missing). Parallel subagents per segment -> footage.partX.json -> merge.py ->
  blind verifiers -> `accuracy.py check` gate (score >= 4 per beat). Post audio plays only after a demucs song check
  on a pod (scripts/songcheck.sh).
- Sample s1 (first 195 s of k7hq_PmiyiQ): 4 rounds, final j_5a16b72201c14957: cuts/min 33.8 vs 36.9 (95 of 103
  reference cuts within 0.3 s), luma 126 vs 115, -14.2 LUFS LRA 4.5. Remaining gaps need a host take (35 % of the
  reference is host). Spend ~$1.37 RunPod, $0 Kie.
- Gotchas: the pod's loudness step (gain + alimiter -3.5 dB) cuts LRA ~0.8 LU after our mix; a 1.3 punch-in on a
  captioned post cuts its captions (use a 0.85 pull-back); clinic channels are ads (pref #135); Drive downloads to the
  Mac can crawl (use curl -C - with retries).
- Access: the "Lakshman Mac" owner key was replaced 2026-12-05 (the old one is invalid; this Mac signs in to the MCP with it).

## 2026-12-06 inside-the-ranks-usa style (new skill style)
- Cloned from @InsidetheRanksUSA: synced skill `inside-the-ranks-usa` (style/BRAND.md measured, style/example/ = the s1
  rebuild of the top video's first 195 s), docs/styles/inside-the-ranks-usa.md, sample `samples/inside-the-ranks-usa.mp4`.
- 7 refine rounds (style-kits/_refine/inside-the-ranks-usa/2026-12-06/LOG.md). Final r7 (job j_a9e9ca8991864d9f):
  luma 75.3 / ref 73.9, contrast 88.8 / 88.1, sat 5.8 / 5.9, 54 cuts / 54, all 11 scores 9+.
- Pictures: public-domain DVIDS only, fetched by the render pod itself from picks.json + fetch.json (`run.sh`:
  dvids.py batch → fitshots.py → render); nothing big uploads from the Mac. A 195 s render is ~$0.06-0.09.
- Prefs #148-150 (beat per source shot, graphic sizes, grade). Whole clone incl. probes and compares ≈ $0.9.
- Speed pass (same day, same quality: SSIM 0.99 vs r7, equal metrics): render pod fetch 44 -> 22 s (x264 superfast
  crf 14 for windows that stay on the pod), fitshots 12 -> 4 s, render 105 -> ~60 s (2 s chunks on a queue, slowed
  shots never split). Bundle to previews 215 s, 3.8 pod min ($0.06). Footage library style/library (109 vetted DVIDS
  clips, catalog.py find/add). Rejected: hybrid/input seek on DVIDS HLS (not frame-identical).
- Render chunking, all 19 canvas skills' engine/render.js (paper-style is Chrome-based, unchanged): each slowed clip
  (speed != 1: one-thread optical flow) is its own unbroken chunk, started first; the rest split by cost; with no slowed
  clips the split is exactly the old one. Pod A/Bs: good-steward bit-identical, same time; inside-the-ranks-usa
  136 -> 122 s (SSIM 0.994); fathom (Challenger, stand-in clips: its AI clips are only in R2) 464 -> 354 s, both runs
  hit the same encoder EPIPE with 32 chunks at once (pre-existing in that stand-in setup, not the change). A pure
  2 s-chunk queue was tried first: +10 % on fast skills from start-up costs, so not kept.

## 2026-12-07 magnates-media style (new skill style)
- Cloned from @MagnatesMedia: synced skill `magnates-media` (style/BRAND.md measured on 8 references, style/PROMPTS.md,
  style/example/ = the s1 rebuild of the top Tencent video's first 195 s), docs/styles/magnates-media.md, sample
  `samples/magnates-media.mp4`, prefs #152-#154.
- 6 refine rounds (style-kits/_refine/magnates-media/2026-12-06/LOG.md). Final r6 (job j_7049c38d56b54fe3): contrast
  95.1 vs 95.9, 23.7 vs 22.2 changes/min, luma 74 vs 80, sat 9.7 vs 14 (the gap is the reference's real logos/footage),
  -14 LUFS, TP -3.4, bed 15.5 LU under. A 195 s render: 2.5 GPU min, ~$0.04.
- 2026-12-08 owner: "too many transitions and interruptions". Pref #153 retired, #178 added (hard cuts/smooth camera
  only, no glitch/leak/whip/zoom/bars or their SFX, ~10-15 changes/min). Skill SKILL.md, GRAMMAR.md and style/example
  updated (example = the calm 3D s1 edit). Re-render j_a5fa4ef246e94560 (Drive 1m6-tAbaOyee3Zf_NccNlp5DrldpzhrI1,
  $0.13); samples/magnates-media.mp4 replaced. Work folder /Volumes/KIOXIA/magnates-media-work (s1, b10, smp10).
- 2026-12-08 retention pass (owner: "best for retention and AVD, quiet bed, few transitions"): pref #191. Cold-open
  dead air trimmed (2.68 s, `DT` warp in edit/cues), eye insert dropped, cream wordmark, readable articles (w 1660),
  people under the app section from its start, scrims behind keywords, bed -34.5 LUFS (~20 LU under), effects -2 dB.
  j_78e2275f7a754b41 (Drive 11ysipUPM5osIPqNBhRf99-goZ4eid54_, $0.28, 192.3 s); sample replaced (smp11).
- engine/sound.js fix: short effect cues are loudness-measured looped (+24 dB cap); ebur128 gating had given them
  +40 dB. Ported the same fix to inside-the-ranks-usa and washington-minutes (the only other skills that gain cues
  one by one; the rest measure whole buses). Checked on maine-court's cues (pod remix + mixstats): the effects stem went
  from 3.3 LU to 13.9 LU under the voice, mix -13.9 LUFS / -2.0 dBTP. Maine re-delivered with the new mix (audio-only pass-through job
  jobs/maine-court-remix, j_0384acc2709d4265, $0.07): Drive 1YId1aKaX3Y8EHaKmqsnUrvZ-NK-JwEwk, -14.2 LUFS / -2.0 dBTP;
  ~/Downloads copy replaced (old picture+mix kept as jobs/maine-court/final2.mp4, old audio as audio/mix_old.wav).

## 2026-12-07 maine-court (washington-minutes, owner voiceover 22:40)
"Maine's Governor Told Trump 'See You in Court' — And 21 Months Later, She Won": 31 PD/CC photos (credits in
jobs/maine-court/credits_photos.txt), final in ~/Downloads, sent to Sujal on Discord (old link 1nsCoY0…). Re-delivered
through a pass-through footage bundle (jobs/maine-court-deliver) on the fixed image: Drive 1tFv_aaqnenzuGZwOgp--HB2fQx-AhILB.
bundle.sh now also copies splice_map.json, words.json and clips.json. The Drive MCP refuses 512 MB uploads by reference:
deliver big finals through a pass-through footage job.

**inside-the-ranks-usa host video "The First U.S. Military Execution in 65 Years" (2026-12-07, 27:07, full-screen host,
job folder jobs/itr-host1):** final j_67500b40384c445a (28.6 GPU min, $0.46), Drive 1c54VWxpJQpPeFn3ftzEljVjKJS6eb6zT;
final kept on KIOXIA (internal disk full, owner OK). Failed tries: j_ae60945c86ef4ae4 (itr.js syntax error from an engine
edit), j_fbc52428763c488a (one DVIDS fetch failed; then a bundle without `--host` rendered black host holds),
j_0e6c4e1196ae413a and j_f1053eb9d01545e4 (`host.py compose` flash check: host out-points between frames, then one source
clip cutting 0.3 s after a host out-point). Fixes in the skill's Lessons and style/example/run.sh (fetch retry).

**doomsday "Every Hero in Doomsday Ranked by Their Chances Against Doom" (2026-12-07, 17:05, 596 shots, job folder
jobs/doom-heroes):** final j_e11e12f2210c4f67 (47.2 GPU min incl. 2 revise rounds, $0.76), Drive
1NVXT2zEQhqXcBhG7uG_dn_O3Kz-yE2d4, -14.2 LUFS, saved to ~/Downloads. Owner VO, voice stage j_3741e0fe685d485b.
8 chapter subagents (BRIEF.md + validate.py + merge.py, the doom-magneto pattern; merge now keeps every hero tag and
fits pops around them). Lessons: (1) YouTube still bot-walls pods (39/40 yt-dlp fetches failed): download on the Mac,
catalog on a pod (`catalog.py . <file name>`, not a footage/src path). (2) /Volumes/KIOXIA/vf-work/doomsday-peggy and
doomsday-s1 source mp4s are gone (only catalogs/crops left); re-download before reusing them. (3) The pod's cropdetect
missed burned-in letterbox / banner text on several 2025 clips (Wakanda Forever, F4 First Steps "Streaming on Disney+"
bar): `barcheck.py` (per-shot frame bars, on a pod) + pinned `<src>.crop` files fixed them; the 0-pct state on
footage jobs is normal (preview came after ~40 min for 17 min).

## 2026-12-07 the-ruling-room style (new skill style)
- Cloned from @TheRulingRoomUS: synced skill `the-ruling-room` (style/BRAND.md measured on 8 references, engine gfx/tr.js,
  scripts/docs.py renders court PDF pages + highlight rects on a pod, style/example/ = the s1 rebuild of the top video's
  first 195 s), docs/styles/the-ruling-room.md, sample `samples/the-ruling-room.mp4`, prefs #157-#158.
- 4 refine rounds (style-kits/_refine/the-ruling-room/2026-12-07/LOG.md). Final r4 (job j_1a3182af50e547b4): 7.4 vs 7.4
  cuts/min, luma 95.7 vs 101.8, contrast 66.6 vs 80.7, sat 8.1 vs 8.6, -14.1 LUFS, voice only. 195 s render ~2.5 GPU min, ~$0.05.
  Whole clone ~$0.6 of pods plus 5 Kie stills. Skill styles need no styles.ts/mcp.ts change (no Worker deploy).
- Lesson: footage previews after revise_scene may show the old bundle; r4's final was checked with round.sh.
Shake fix re-render (owner: "host footage is shaking"): source take measured steady (<0.3 px/frame); the shake was
host.py's eased two-camera zooms through a per-frame perspective warp. host.py now locks the framing by default (fixed
crop + scale, pref #156, #62 retired). Locked host exposed an in-take flash at 539.3 s (window trimmed to 539.0).
Final j_4d459e5e87ea4358 (47.8 GPU min, $1.11), Drive 1GtRw3jwTuqu26NHCQeklDz03_rXY1s7t; host windows measured max 3 px.

## meidastouch: Epstein Files Bill on Trump's Desk (2026-12-07)
Two-part teleprompter take (70 min raw) -> voice-only 22:23 VO; footage by 5 scouts on the GrowFaceless API
(`~/.claude/skills/meidastouch/scripts/gfd.mjs`, pref #155: free storyboard look before paying, parallel, retry on decline,
real links only). 114 shots, 68 % clips / 32 % pages. Final j_b4a4c48e09f84c0a (10.3 GPU min, $0.16), Drive
1KqJOR1mqYAbQz_EM21rmLOPBIUx0C4bi, -14.0 LUFS / -3.4 dBTP.
- OOM lesson: every chunk worker decoded every webShot page (full 2x captures up to 2000x53000 px) -> pod killed
  (rawvideo "Connection reset by peer" / tail ending in progress lines). Fix: pages cropped per beat (v3/crop_pages.py)
  and webShot `{ file }` decodes on first draw, so a worker holds only its own range's pages.
- Sourcing benchmark (same 95 searches + 76 clips): old yt-dlp way 378 s search + 387 s clips, 63/76 clips (13 bot-walled);
  GrowFaceless 184 s search (-51 %) + 665 s clips (+72 %, median 129 s a clip in the API queue), 76/76 clips.
- v2 with host (pref #160, 2026-12-07): host cut on a pod from the WeTransfer raw (j_992f7e5963ed42bf, 5 min) to the exact
  voice timeline (v3/host/mkkeep.py), 38 host runs (2 s hook, 3-5 s), b-roll split <= 4.5 s with 94 alternate real shots
  from 5 parallel GrowFaceless subagents. Final j_19e83027d0dc46de (14.6 GPU min, $0.23), Drive 1hcSqRo8r5P6_DwkPu7FHt-QOVtPInZaP.
- Host flash lessons: host edges must be whole frames and every b-roll cut sits 0.4 s INSIDE a host window (a host a
  frame late otherwise shows one frame of the next hidden shot); host ends never on a host jump cut. The single-pass
  compose + failed flicker scan retried for ~2 h (j_a8f92dbc64ef40eb); compose now runs in parallel chunks (~2 min).

## 2026-12-07 Speed upgrade live (preflight, moving preview + checks, ETA, chunk cache, warm vf stage)
- Code: f2239d2 (preflight before upload, host compose reuses the style render, scoped session prefs) + 85d4442 (speed 2)
  from the team PC, applied on this Mac; 6a28c67 removes the default encoder cap (owner: no cap, CLAUDE.md parallelism
  rule; fathom caps itself at 16 in its own render.js, `VF_MAX_ENCODERS` overrides). Preflight fixes found by the first
  tests: 5b01f90 (clips the pod fetches via fetch.json are a note), 7524ef9 (engine/node_modules path = note),
  01cabb6 (pictures/clips edit.js names must ship: old jobs that kept only .json sidecars now stop before upload).
- D1 migration 0015_speed_preview_warm applied (jobs.eta_s, preview_json, warm; table stage_tasks). Worker 6e91f242.
- Renderer image sha256:a0e31eb68131caaca5d8b285c57173d59280c4f35aeb1ce0f62e26b0cec897fd (CI run 47846673850).
- Skill engines patched (synced): inside-the-ranks-usa render.js + lib/gfx/itr.js, toyautopsy render.js, fathom render.js.
- Test j_336924b0dc2948ad (inside-the-ranks-usa s1, 195 s, patched engine): pct/ETA in wait_job (89.9 % ETA 4 s), 960x540
  preview_video + checks report, 5.2 GPU min, $0.08. Warm `vf stage`: second stage on the same folder 12 s vs 23 s cold
  ("no new pod"); the pod ended after 10 idle min. Broken edit.js: preflight stops in 0.1 s, nothing uploaded.
- toyautopsy / fathom verified on the patched engines with 90 s test jobs (toyautopsy-work/speedtest, fathom-work/speedtest;
  stand-in clips made on a pod from each job's own stills, silent/trimmed mix): fathom j_b4eb328b849445cd 4.4 GPU min
  $0.065, toyautopsy j_d7c47395958f4499 2.5 GPU min $0.041; pct/ETA, preview_video and checks all worked. Same bundles
  re-rendered (chunk cache): fathom j_b44780bfd3fd494f 4.3 min, toyautopsy j_caaca55bbcf64dd7 2.0 min, so the cache
  saves little on a fresh pod (most of the time is boot + encode). The checks' "black run" at 29.5-33.1 s in the fathom
  test is its dark teal map shot (m01), not missing media.
- Bug found by those tests and fixed in all 21 skill engines (synced): a shot slowed past a trimmed end made an empty
  chunk, which broke the mux and cut the video short (74 s of 90). Chunk ranges are now filtered (`r[0] < r[1]`).
  Preflight 4abb243: the edit.js clip check covers clips only and skips comments.
- Pref #164 (any YouTube, transformed) now also covers inside-the-ranks-usa (#167) and the-ruling-room (#168); their
  style/source.json switched to cc_first_then_any. vf-source/secrets/contact.txt added (synced).

## 2026-12-08 Speed fixes: shared chunk cache in every engine, 16-vCPU GPU pods, npm cache in the image
- Found: only inside-the-ranks-usa's engine used the chunk cache; the other 20 had their own uncached chunk pool (and
  most printed no VF_PROGRESS). Per-video closures made edits unkeyable (toyautopsy 0/45 chunks, fathom 23/45).
- Fixed (7f34aca, skills synced, pref #169): all 21 engines hand their chunk loop to `H.renderChunks` (one retry per
  chunk); vf-chunks keys a function/instance without `_vf` by its source + the bundle's `.vf/files.json` sha, so an
  unchanged bundle reuses every chunk on any pod. Verified on RunPod, byte-identical previews: toyautopsy
  j_e65429d85c014db4 -> j_7e0c05117422431c, fathom j_36b36326d946494e (cold, render->preview 224 s) -> j_5d9e7729504642cc
  (fresh pod, 52 s). Fathom render alone is ~97 s cold at any chunk length (2/6/10 s measured, j stage diag).
- A fresh pod's `npm install` (@napi-rs/canvas) took ~2 min of a 144 s toyautopsy stage: the image now carries an npm
  cache (prefer-offline) -> 0 s. Image 2e24908d (b62c18f, a98c761), Worker eb4e733a.
- GPU pods gave commands ~7 cores (minVCPUPerGPU 8; a talking-head clean ran 74 min and failed twice): the selector
  now tries the first GPU attempt at 16 vCPUs with its best 4 types first (`withWideGpu`). Check j_d823e9fe82aa46f6:
  RTX 4090 pod, nproc 14.
- Preview stills: mjpeg `-threads 1` (frame-thread init failed on a 192-vCPU host, j_06a39ad30fe54c92).
- Still open: RunPod account limit 64 concurrent CPU vCPUs (a second job at once falls back to a GPU pod; owner's
  plan); a pod waiting in preview_ready bills until approve (j_5d9e7729504642cc cost $0.25 waiting ~15 min).

## 2026-12-08 doom-1207 "The World Isn't Ready for Avengers: Doomsday" (doomsday, owner talking-head, full screen)
- Final j_0d9bc653dbbe43be (11.4 GPU min, $0.18), 14:04, flash scan clean, A/V 0 ms. Five failed rounds taught the
  host-edge rules for skill styles with a talking head (compose flash scan = two picture cuts < 0.4 s near a host edge):
  (1) never move a shot's in-point back to start it earlier: picks start on a source cut, so that cut lands on the host
  out; (2) source cuts the catalog missed and whip pans right after a host out flash too: decode the source there;
  (3) a full-frame card starting < 0.45 s after a host out flashes, even on the exact frame: start it 0.5 s under the
  host; (4) a host out exactly on a host jump cut can flash: keep it >= 0.5 s clear. Checker: jobs/doom-1207/flashcheck.py.
- wait_job of a failed job keeps only the stack tail: poll every ~1 min while it retries to read the real error.

## 2026-12-08 englishman-in-new-york style (new skill style, channel clone)
Skill `~/.claude/skills/englishman-in-new-york` (synced), doc docs/styles/englishman-in-new-york.md, sample
samples/englishman-in-new-york.mp4. Host-led commentary on the owner's own take: chyron/kicker/handle/name-tag furniture on
host shots, CC/PD soundbites 15-30 s with sound (pref #179), window over a code-drawn flag set, cuts/dissolve/push/wash/flash,
no music, -14 LUFS. Prefs #179-#181. Refine log: style-kits/_refine/englishman-in-new-york/2026-12-08/LOG.md.
Sample s1 (china-bootcamps take, 216 s) renders: j_0f0f20c4584c42e8 $0.087, j_ada21f9234944bc2 $0.148,
j_dcfb0556f3eb4ba1 $0.111, j_dd6d1a0c687f4eab $0.097 (final). Stages ~$0.45. No Kie. Kicker/handle in the sample are
placeholders ("The Video Factory", "@videofactory"): real videos need the owner's channel name and handle.

## 2026-12-08 usa-counts style (new skill style, channel clone of @USACounts)
Skill `~/.claude/skills/usa-counts` (synced), doc docs/styles/usa-counts.md, sample samples/usa-counts.mp4. Calm
election data-explainer: cream paper boards (gold kicker, heavy condensed caps titles, blue/red giant numbers, yellow
highlighter, portrait cards, waffle grids, pills) and dark slate 3D extruded state maps (us-atlas, counties/k-means
districts) joined by left-to-right wipes, no hard cuts, no AI pictures (CC/PD photos and Pexels clips in cards with
credit chips), own underscore ~30 LU under the voice, -14 LUFS. Prefs #182-#184. Refine log:
style-kits/_refine/usa-counts/2026-12-08/LOG.md (4 rounds, overall 7 -> 8 -> 8 -> 9).
Sample s1 = first 196 s of the reference's own voice (internal only, never publish), work dir /Volumes/KIOXIA/usa-counts-work.
Renders: j_147ff69682de422a $0.168, j_f9aa56a9e9d64659 $0.121, j_4408d20e001e42a1 $0.045, j_1b2c4a4eb44c4624 $0.071
(final). Compares t_d0fd84c268ec43ab, t_230bbb6c5269428a, t_c8bc4449e5c24dad, t_ec0386fb2f974856 (~$0.14); sample cut
t_f60c119cacaa4512 $0.031; study, sourcing, sound and stills stages ~$0.70. Total ~$1.30 RunPod, Kie $0.

## 2026-12-08 wendover-productions style (new skill style, channel clone)
Skill `~/.claude/skills/wendover-productions` (synced), doc docs/styles/wendover-productions.md, sample
samples/wendover-productions.mp4. Calm logistics/military/aviation explainer: DVIDS/NASA footage joined by 0.4 s
dissolves (0 hard cuts), flat satellite maps with salmon pins/routes, greyed real-water boards (teal ship tags, bottle
flag-ship fleet rows, top-view deck plan, trefoil), big shadowed numbers, "[n]" markers, own sting, Suno bed ~19 LU
under the voice. Prefs #185-#187. Refine log: style-kits/_refine/wendover-productions/2026-12-08/LOG.md.
Sample s1 (carrier video, first 195 s) renders: j_3ffb6b6a7aaa44cb $0.32, j_3b0308671f2c439b $0.09,
j_00d7d62660774a37 $0.10, j_8fd5bdf8e8a44598 $0.10 (final). Stages and study ~$1.3. No Kie. Total ~$1.89.
fitshots.py (this skill) now fits each beat's dur + FIT_PAD 0.4 s, because the compositor plays a clip over the
dissolve overlaps too; inside-the-ranks-usa's copy still fits dur only.

## 2026-12-08 coldfusion style (new skill style, channel clone)
Skill `~/.claude/skills/coldfusion` (synced), doc docs/styles/coldfusion.md, sample samples/coldfusion.mp4. Calm
tech/business/space documentary: real NASA/archive/news footage in long holds joined by dissolves and fades through
black, coral Oswald Light number cards, Playfair quotes, italic caps chapter titles, star-field orbit diagrams, one Kie
hero CG model per object with italic caps labels, torn-slice glitch turns, own line-diamond sting and corner bug, own
Suno beds >=15 LU under the voice. Prefs #188-#190. Refine log: style-kits/_refine/coldfusion/2026-12-08/LOG.md.
Engine: `FrameReader` (media.js) clamps a clip start past the clip's end (ffprobe) instead of failing the chunk;
cf.js `glitch` must hash its rng seed (util xorshift starts near 0 for small seeds). Grades darken by gain, not by
lowering contrast (that lifts the blacks). Reference whole videos download locally (yt-dlp); pods are bot-walled.
Sample s1 (Apollo 13 video, first 195 s) renders: j_111251e5e8c34d1c failed $0.05 (clip overrun, fixed),
j_fddc914dc7d444c5 $0.07, j_c4e7439a0bf44a7b $0.08, j_28a3c26e545440d7 $0.10, j_2fea5580464440e3 $0.11 (final).
Stages and study ~$3.7 (the GrowFaceless reference-download attempt alone ~$1.6). Kie: 6 CG stills + 3 Suno beds
~$0.55. Total ~$4.7. No control-plane change (skill styles are not listed in styles.ts / mcp.ts).

## 2026-12-08 wendover-host-1 (Amazon Prime 60+ take, 4K HEVC 29:16, 4.6 GB)
- A 4.6 GB single-PUT upload from the Mac failed 4 runs in a row ("fetch failed"); byte-split it (`split -b 1900m`,
  sha256 checked) and `cat` the parts on the pod. Drive served the file to pods once, then returned an empty HTML page
  (per-file download limit) - don't count on pods pulling big Drive files twice.
- `host.py cut` on a 4K take keeps 4K at CRF 18: the 28-min host.mp4 was too big to return (R2 single PUT cap 5 GiB).
  Cut with `HOST_HEIGHT=1440` (2.45 GB; final is 1080p, static framing).
- `host.py` sized its pools from os.cpu_count() = the RunPod host's 128 CPUs: 64 parallel 4K decodes got OOM-killed.
  Now uses VF_THREADS (the pod's vCPUs).
- A warm pod reused after a task that returned edl.json ran the next task without edl.json in the job folder (returns
  are deleted after upload, the bundle cache still counted it): ship such inputs via `--with` and don't `--get` them.
- The clean stage misses retakes inside one whisper chunk (16 here: reworded restarts, repeats > 10 words); scan
  words.json for repeated 4-grams within 40 words and edit `keep` before cutting (pref #192).
- 2026-12-09 wendover-host-1 sourcing: the factory had no Pexels/Pixabay keys (stock search silently returned 0). Owner added a
  Pexels key -> `~/.claude/skills/vf-source/secrets/pexels.key` (synced root); still no Pixabay key. YouTube CC search alone gave
  ~37 % usable for everyday/senior lifestyle shots, and several "CC" uploads are re-posted videvo clips with a watermark - check frames.
  8 parallel `source.py find` agents queued ~130 searches and slowed GrowFaceless search to ~3 min each; 4 agents is plenty.

## 2026-12-09 Speed audit: why videos took 19 h, and the fixes
Measured from the session logs of the 4 running videos (wv-skincare, wendover-host-1, doomsday-everything, doom-face-theory):
10-14 h of each 19 h was the session waiting overnight for "continue <job>" (stage chats, pref #172); 1.1 h a Mac
internet outage; the active ~4-6 h went to failed take uploads, Drive refusing repeat downloads, 5-7 re-cuts of the host
video, CPU-only whisper (a 27-min voiceover hit the 30-min cap on an RTX 4090 pod) and beat-by-beat sourcing.
- Workflow (pref #194, replaces #172): one chat runs plan -> source -> build -> QA with a fresh subagent per stage
  (vf-workflow skill); never stops for "continue". All 28 style skills point to it.
- GPU (pref #196): whisper.cpp built with CUDA + runtime-loaded CPU backends (renderer/Dockerfile); voice/clean/sound/
  check stages default to GPU pods. `vf stage check` prints the GPU and the backend whisper used.
- Takes: files > 1 GiB upload as 512 MiB content-addressed parts (resumable, nothing copied on the Mac), joined by the
  pod agent; a Drive link that serves a web page fails at once with a clear message.
- Retakes: host.py word-level scan (3-word restarts with no pause) found 11 of the 19 retakes wv-skincare's clean missed;
  clean runs --plan-only (audio) then --edl <reviewed edl.json> (one video cut, content-named). Warm pods now forget
  returned files, so a later task never runs on a stale copy (the cause of the identical third re-cut).
- Sourcing (pref #197): GrowFaceless first; stock only as a capped fallback (generic beats or nothing on GrowFaceless, stock_share 15 %); `source.py batch` does a chapter at once
  (transcript-first picks fetched in parallel, the rest on 6-beat look sheets); job limit in vf-source/limits.json.
- LIVE 2026-12-09: image d06d4a99 (6f59669; CI 48263165867, qualify-image 48265605770 passed), pinned in 78f816c,
  Worker version 5ed9d865. Image is 1873 MB compressed (was 1285 MB: CUDA whisper libs).
  Pod tests on it (RTX 4090, EU-RO-1):
  - `vf stage check`: "gpu NVIDIA GeForce RTX 4090", whisper backend "ggml_cuda_init: found 1 CUDA devices"; 49 s, $0.01.
  - `vf stage voice` on doom-face-theory's 26.8-min vo.mp3 (copy in jobs/speedtest-voice-1209, skill doomsday):
    whisper ~35 s on the pod, pod time 62 s, $0.023 (was > 30 min, cap hit). Wall 8.6 min, nearly all the first
    upload of the 1.6 GB whisper model parts from this Mac (content-addressed: later runs skip it).
  - Part upload: 2.35 GB take (china-bootcamps raw) went up as 5 x 512 MiB parts, joined on the pod;
    `vf stage clean --plan-only` returned edl.json (121 keeps, 8 retakes, 205 chunks, word timings); pod time 59 s,
    $0.03, wall 12.6 min (upload-bound). Raw takes over 1 GB are safe to clean now.
  Full-video timing test: pending (needs the owner's voiceover or take + style).
- Full-video timing test 2026-12-09 (gs-amazon-1209, good-steward, owner take 30:14 / 2.58 GB HEVC 1080x602 via Drive,
  full screen, medium): asked 15:01, final done 18:37 = 3 h 36 min against the 2 h target (pref #201). Delivered
  ~/Downloads/"Amazon Quietly Changed Its Deal Rules - How to Spot a Fake Black Friday Deal.mp4" (26:36, -14.2 LUFS).
  Stage times: 1 plan 35 min (Drive->Mac 5, Mac->factory upload 5.5, failed first cut 6: host.py edl_beats 4-field
  chunks, fixed 945f471); 2 source 31 min (4 parallel ranges) + merge/caps/blind check 62 min (longest stage) + 9-beat
  fix (parallel with build); 3 build 32 min; 4 QA 52 min (compositor float shot-end bug failed j_6261a858 3x, fixed in
  the good-steward engine; render audit failed 7 shots -> host/neighbour cover, second final j_dfed9f7e 12.4 GPU min).
  Renders $0.46. Host share 28.1 %. Fixes to reach 2 h: Drive -> pod/factory ingest (no Mac hop); NVENC cut; plan from
  audio while video uploads; retake review of flagged spans only; blind check + caps + repeat limit + 1080p sharpness
  per range during sourcing, reused sample picks included (removes the 62-min merge and the audit fix round); source.py
  per-provider timeouts (2 hangs >10 min); GrowFaceless fell back to yt-dlp (0 of 6 billed): find out why; blind sheets,
  clip cuts and the fix9 work ran on the Mac (pref #124); `vf timer start` in a side session took the session's first
  message, and renders logged under <job>-cloud do not finish the <job> timer; compositor float fix still missing in 23
  other skill engines; credit tags sit over page text on screen recordings.
- Sourcing speed fixes (2026-12-09, skills vf-source/vf-workflow/good-steward/wonny, synced): range protocol
  (vf-workflow "Stage 2", vf-source "Range protocol"): `source.py batch --no-fetch` -> gets.tsv, `ranges.py stage` (one
  RunPod CPU stage per range: downloads + blind/evidence sheets + scan), blind check per range, `ranges.py check` (pass
  mark, caps x range runtime, shared repeat ledger max 3 beats per source, blur/lines, CC BY/BY-SA blocked), one retry then
  fallback; `ranges.py merge` is a script (no merge agent). source.py: 60 s per-provider timeout (tested: a hung provider is
  skipped at 60.0 s, the others return), GrowFaceless errors shown. Tests: on gs-amazon-1209 data the range checks flag the
  card cap in range 2, the AI cap in range 3, cards back to back, CC BY sources, and the merge finds youtube:Um8LDvFaigs in
  14 beats (+7 other sources over 3). Pod test (6 beats): 111 s, $0.03; warm retry 6 s, $0.002; blurdetect 4.5-5 sharp,
  7.8 soft-but-passed, 17.4 on the blurry b240 page crop -> blur_max 10. oversimplified map base: NASA Blue Marble (PD)
  instead of CC BY Sentinel-2. Open: OSM rivers (tactical-genius) and AWS Terrain Tiles (fathom, tactical-genius) need
  attribution in some regions (flagged in their SKILL.md); music credits.txt from sound.js (CC BY music) still written.
- Fixes from the timing test (2026-12-09 evening), all pushed: prefs #201 (2 h max per video), #202 (shot pass mark
  >=3, good-steward >=4), #203 (no credits anywhere, no CC BY/BY-SA sources).
  Stage 1: `vf ingest <drive link>` / `vf stage clean <link>` pull a Drive take pod-side into storage (2.58 GB in
  3.5 min, was ~10.5 via the Mac); --plan-only plans from a stream-copied audio track while the video uploads (95 s,
  was ~7.5 min) (8489437). host/review.md lists only flagged spans (look-alikes, cut-offs, self-corrections, number
  slips, pause+repeat, whisper p<0.3, every auto-cut): 147 of 418 chunks on gs-amazon, all 4 missed slips and 3 wrong
  cuts flagged (7913e47). Cut no longer upscales small takes (1080x602 went to 2584x1440). NVENC tested and OFF
  (opt-in HOST_ENC=nvenc): only 11-41 % faster at equal size, RTX 4090 pods often lack NVENC, and CUDA-decoded pieces
  likely start one frame off at some joins (0a71212). Stage 2: per-range gate (vf-source ranges.py claim/stage/check/
  merge, blind.py one scorer, repeat ledger max 3 beats per source, caps per range, blur_max 10 + source-lines gate,
  one retry then fallback), checks run as RunPod stages (6 beats 111 s/$0.03, warm retry 6 s), source.py 60 s
  per-provider timeout, GrowFaceless errors no longer hidden behind the cost line (de2e3a8 + synced skills).
  Stage 4: compositor float shot-end fix in all 25 skill engines + test (505567e); render audit on the 540p preview
  before approve, 4 parallel agents, one 1080p final (vf-workflow "Stage 4"); every on-screen credit drawer is a no-op.
  Later the same evening: FrameReader end-of-clip retry (coldfusion's) ported to the 17 engines that lacked it + test
  renderer/test/skill-framereader-end.test.ts (25 engines); no sound.js writes credits.txt any more and every find()
  refuses CC BY/BY-SA/MacLeod/Buckley music by name or library.json licence (24 engines + aviation library.js);
  doomsday's MacLeod beds replaced by our own (bed__dark-a/b, tension__war-a/b). fathom + tactical-genius relief now
  NASA SRTM via GIBS colour-index tiles (PD, decoded to metres, dequantised), TG rivers our own from that SRTM
  (`rivers()`, osmRivers alias); pod stills before/after match (jobs/map-attrib-test-1209*). atrium, neo,
  critical-latitude switched too (next entry). Open: vf timer start
  in a side session takes the session's first message, and renders under <job>-cloud don't finish the <job> timer;
  Mac internal disk hit 0 bytes during this work (Claude's /tmp + 35 GB of chat history) - consider
  CLAUDE_CODE_TMPDIR on KIOXIA. Next: a new timed full video to measure against 2 h.
- Concurrent range stages (2026-12-09): 4 `ranges.py stage` runs on one job folder at once are safe. Pod test
  jobs/range-race-1209 (3 rounds x 4 ranges, cold, then warm benches reused across ranges): every range got exactly its
  own qa/range-k and assets/foot files, nothing stale (the agent deletes returned files; ranges read only their own k).
  Fix: simultaneous calls lost the newest idle bench to each other and rented new pods (slower, never wrong); now each
  call tries every idle bench of the folder (control-plane/src/stage.ts idleBenches, test speed2). Deployed 2026-12-09
  (Worker ef2365c4).
- #203 map bases, atrium / neo / critical-latitude (2026-12-09): engine gfx/geo.js elevation is now NASA SRTM via GIBS
  (ASTER GDEM past 60N/56S, despiked: 3x3 median, 120 m, twice, for pits on ice caps) on land and NOAA ETOPO 2022 15"
  (public domain; NOAA ImageServer DEM_global_mosaic locked to raster 4593, bsq float32) where SRTM is transparent (sea),
  held <= 0 m at the coast so coastlines stay SRTM's. Same terrarium tiles (demx4-*.png), dequant() after each stitch,
  cache keys relief-srtm- / sat-srtm- / bathy-srtm- (old bases not reused). No AWS anywhere in the skills now.
  Pod stills before/after (jobs/map-attrib-test-1209-b/cmp): atrium Alps z10 + Gibraltar z8, neo Af-Pak sat z7 +
  Pacific bathy z4 + Alps relief z9, critical-latitude Atlantic z4 + Aegean z7 + Iceland z7 keep their looks; sea floor
  reads as before. ~$0.15.
- Failure audit 2026-12-09 (live D1, all 177 failed jobs): stage_failed 101, render_errors 53, failed_no_capacity 18
  (14 on 2-3 Dec = empty account; none since 4 Dec), other 5. Pods start in 15 s (CPU) / 45 s (GPU) on average.
  Fixes (d79324b, Worker ef2365c4): `vf stage` preflight fails before upload when the command runs a script the bundle
  lacks (missingScripts); failure messages lead with errorLine() (the cause above the stack). The full log tail of a
  render failure is in jobs.last_render_error. Vast.ai reviewed as a second provider (plan only, not built): it maps onto
  control-plane/src/runpod.ts's six functions + pods.provider + a selfDestruct branch.
- RIFE GPU slow-motion trial 2026-12-10 (jobs/rife-ab-1209, jobs/rife-fast-1210, ~$0.20 RunPod): RIFE v4.26 on an RTX PRO 4500
  ~8.5 s per 4 s clip vs ~60 s for minterpolate, SSIM 0.95-0.99, but blended shots on a fast trailer montage until
  extra cut/burst detection was added. Owner declined (keep the CPU minterpolate way); nothing was built into engines or the image.

**Same-bundle CPU vs GPU render test (2026-12-10):** johnson-boo (the-washington-chronicle, 1172 s, 1080p30) bundle
2d23ed01…, chunk cache off (`VF_CHUNK_CACHE=0`), both submitted 10:32 IST, EU-RO-1. CPU pod j_d2b0b168512f4156:
preview ready +9.0 min, 10.6 pod-min, $0.169. RTX 4090 pod (`compute:"gpu"`) j_4207e04e38fa4c00: preview ready +10.1 min,
10.6 pod-min, $0.157. Identical output (same preview frames and checks). For a canvas skill render, CPU vs RTX 4090 (vCPU counts not captured)
pod is a wash on time and cost; the GPU sat idle. (First try with jobs/epstein-vote-cloud failed: that bundle is stale,
missing assets/clips/b2.mp4 and audio/mix.wav.)

**LIVE 2026-12-11: RunPod failure fixes (docs/audit/01-runpod-DONE.md), applied and released from the Windows machine.**
Code 5345942 (handover/runpod-fixes-2026-12-11.patch; control-plane 467 tests pass; renderer CI run 48799360041 passed,
all tests on Linux). Image `sha256:bd8d6399d7bfc19620d1361eb9ef0387980327bde94dc4f56305e1d46dfaafc1` (4464 MB
uncompressed; adds pillow, opencv-python-headless, librosa, numba, import-checked in the build), pinned in 2885097,
Worker version 80566834 (deployed 2026-12-11, no D1 migration). qualify-image 48804036118: pull, custom final and POV
WebGL passed. Its optional blockworld scored-final check fails with "scene 2: __seek(0.000) took over 60 s" on the new
image and identically on the previous live image d06d4a99 (runs 48805982175, 48805995605): an older fault, not from this
image (blockworld last passed on bb587df5; the two releases since skipped that check). Pod tests on bd8d6399, EU-RO-1:
- `vf stage check` j_67cee3812f6543cf (RTX PRO 4500): CUDA whisper, python libs, RunPod path OK; $0.013.
- HOME skill link j_601f228f00ba46eb (CPU, --skill atrium --npm): HOME=/home/vf, ~/.claude/skills/atrium ->
  /tmp/vf/footage/skill, engine/lib util/media/compositor load through $HOME with no errors; pod disk 30 GB free; $0.016.
  (j_7920340ebec540df without --npm: the link worked; only the skill's npm module @napi-rs/canvas was missing, as expected.)
- Footage j_21e5bb51a96a494a (5 s test pattern + tone, skill atrium): previews, checks clean, final to Drive; $0.0098.
Still to watch: the first real footage job's log (disk free line) and wait_job output on a failure (error tail).

**LIVE 2026-12-11 (later): blockworld qualify fix, image de7b84de.** The qualify-image blockworld scored-final check
("scene 2: __seek(0.000) took over 60 s") failed on every image, bb587df5 included (it passed there on 2026-12-07,
run 47752546972, already taking 5.6 min; fails now, run 48809735751): a timing margin, not an image change. Cause:
with --disable-gpu all pages of one Chromium draw through its one software-GL GPU process; the 3 capture workers
shared one browser (PAGES_PER_BROWSER 6), so the worker that opened scene 2 mid-run built the 3D world behind the other
workers' frames (61.9 s locally for that one seek, every other seek <= 13 s). Fix 5d40f92: tokens.json
`render.pagesPerBrowser` (1-6, default 6, renderer/styles/README.md); blockworld and pov set 1, so each capture page
gets its own Chromium (that seek 11.5 s locally). 2D styles unchanged. qualify-image's POV step now accepts several
launches (9066a9e). Image `sha256:de7b84ded4bd91cddd601ba07b39b67765ca859640c97976e52cdd529a46382c` (renderer CI
48819928569), qualify-image 48823866469 passed all steps incl. blockworld (5 min 17 s), pinned in fa2684c, Worker version
35c38c3c. `vf stage check` j_67eb8f4155664e51 on it (RTX 4090): OK. Replaces bd8d6399 (same code plus this fix).
