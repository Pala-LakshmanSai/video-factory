# Video Factory: 2-hour, no-failure plan (2026-12-11)

Source reports in this folder: 01-runpod-failures.md, 02-sourcing.md, 03-render-delivery.md, 04-formats.md (file
formats, may still be in progress), 05-workflow-2h.md. Case study: jobs/doomsday-1211 (11:05 start, preview 14:13,
final still pending at 15:00: ~4 h).

## Where the time went (doomsday-1211)
| Stage | Took | Target | Main cause |
|---|---|---|---|
| 1 plan | 12 min | 8 | fine |
| 2 sourcing | 103 min | 30 | agents picked 298 beats by hand; batch auto-picked 0 (60 s provider timeout < 180 s GrowFaceless search); 69 % of first picks failed the blind check (re-upload channels, cuts, subtitles, blur); beats_of / src_start format crashes; 6 s cap applied to doomsday despite #147 |
| 3 build | 9 min | 4 | fine |
| 4a render to preview | 50 min | 12 | doomsday render_edit.py: whole-video caption track in one thread, one 41k-frame final encode, 4 subscribe PNGs looped full length, no chunk cache, no progress (showed 0 %) |
| 4b audit, fixes, final | 40+ min | 25 | 104 "black runs" are intended cards, 451 short cut pairs from missing `catalog`; final re-renders on a new pod |

## RunPod failures (171 in 14 days; none since the 12-09 fixes, low traffic)
Open causes, with fix (details: 01-runpod-failures.md "Fixes for the open causes"):
1. Same deterministic error retried 3x, cause hidden from wait_job -> control-plane agent.ts/mcp.ts.
2. Skill code required via `$HOME/.claude/skills/...` (missing on pods; 21/23 example edit.js) -> footage.ts symlink + preflight with empty HOME.
3. Python libs missing in the image (PIL, cv2, librosa) -> renderer/Dockerfile.
4. No cause in the log -> footage.ts tail decode; run.sh `set -euo pipefail` + ERR trap.
5. Stage-command inputs not shipped (sidecars, out dirs) -> preflight.mjs.
6. Fetch-bound stage TTL -> per-provider timeouts, Commons 429 backoff.
7. Budget cap while waiting at preview_ready -> watchdog.ts.
8. Return-upload stalls -> commit SLOW_UPLINK (exempt/raise for preview uploads) + new image.
9. Disk full -> free-space check. 10. Kie HTML answers -> retry.

## Fix list by owner of the files
A. Skills (sync by themselves from this machine):
- doomsday render_edit.py: chunked parallel text + final encode, VF_PROGRESS, shared R2 chunk cache, short-input pills, catalog in build_edit (03 fixes 1-10).
- gta, paper-style: VF_PROGRESS + renderChunks (03 fix 19).
- vf-source: provider timeout >= GrowFaceless search, search concurrency cap, drop the useless CC pass, channel allow/deny lists in style source.json, automatic cut/blur/subtitle/logo/black checks on candidates before agents, auto-pick best passing candidate, per-range pod folders, retries replace files, all downloads pod-side, check/merge work from any cwd, ledger releases failed claims (02).
- shared beats/footage loader with one schema (04).
- every skill's example edit.js: require engine via the bundle path, not $HOME (01 #7).
- vf-workflow: 8 ranges from a queue, scripted plan/merge/assemble, Sonnet for card/text work, audit per quarter as it renders, hard deadline fallbacks (05).
B. Repo (needs a push from the owner's machine; this one has a team key):
- renderer/agent footage.ts, main.ts, Dockerfile; control-plane agent.ts, mcp.ts, watchdog.ts; scripts/preflight.mjs, vf.mjs (deliver helper with Windows-safe names, host.mp4 kept in R2, render.log name, timer start at the voiceover); new image build + pin.
C. Owner decisions:
- doomsday clip length: #147 (any length) or the 6 s cap; per-source repeat limit; card cap for doomsday (now none -> 21.6 % cards).

## Compute: CPU vs GPU
- CPU pods: renders (frames drawn by Chromium --disable-gpu / @napi-rs/canvas, x264 encode: ~60 % of render CPU time is encoding), downloads, joins, sourcing checks. Measured 12-10: same render on CPU pod vs RTX 4090 pod = same time, GPU idle; CPU is cheaper.
- GPU pods: whisper word timing and take cleaning, demucs (sound), Blender (atrium), AI/ML models.
- fal.ai: serverless GPU model inference (image/video/audio models by API). It does not run our ffmpeg/Chromium renders or shell stages, so a GPU-only move would leave the CPU work (most pod minutes) with nowhere to run. Stay on RunPod; fal.ai only fits as an alternative to Kie for AI stills/video.

## Handoff
Next chat: read this file, then the five reports, then continue the work streams listed in "Fix list". The doomsday-1211
video's stage 4 is in progress (jobs/doomsday-1211/HANDOFF.md); do not edit doomsday render files until its final is
delivered.

## Work streams started 2026-12-11 ~15:10 (owner: "prioritise the workflow fixes over the video")
| Stream | Runs as | Owns | Report |
|---|---|---|---|
| Sourcing + shared job-file loader | session "Speed up and harden clip sourcing (vf-source)" | vf-source skill, style source.json, vf-workflow Stage 2, docs/schemas | 02-sourcing-DONE.md |
| RunPod failure fixes (repo) | session "Fix RunPod failure causes in repo (patch)", own worktree | renderer/, control-plane/, scripts/*.mjs; ends as handover/runpod-fixes-2026-12-11.patch | 01-runpod-DONE.md |
| Render path | subagent of the main chat | doomsday render_edit/build_edit, gta render_on_pod, paper-style parts | 03-render-DONE.md |
| Per-style formats | subagent of the main chat | style scripts (accuracy.py, merge.py, bundle.sh, cues.js, example edit.js) except vf-source and the render files | 04-formats-DONE.md |
| Workflow 2-hour schedule (05) | DONE 2026-12-11 (subagent of the main chat) | vf-workflow SKILL.md (rest), vf.mjs timer | 05-workflow-DONE.md |
Video doomsday-1211: paused by the owner. Its pod job j_cddbfe74d4674680 is re-rendering (revise_scene from the stopped stage-4 agent); do not approve or release it without the owner. Retest doomsday end to end after all streams land.
Owner decisions still open: doomsday clip length (6 s or #147), per-source repeat limit, doomsday card cap.

## Retest gate (owner 2026-12-11 ~17:30: "start the doomsday retest when everything's done, also the two chats that we forked should finish before starting; clean code, no older changes should overlap")
Start the retest only when ALL are finished: sourcing session (library rerun, GrowFaceless balance check, #209 confirm), RunPod patch session (checks.ts .expect.json, loudness skip, vf stage doomsday->gta default), aviation port agent, readiness risks 3/10 agent.
Then, before the retest, one clean-code pass (agent): every changed skill file + 00..06 DONE reports; no two streams' edits conflict; no leftover old helpers/backups/duplicate normalisers; all offline suites pass; main working tree: the old uncommitted diff (footage.ts, main.ts, footage-bundle.mjs, vf.mjs) is superseded by handover/runpod-fixes patch -> make the local CLI match the patch only where it works against the DEPLOYED Worker/image (no commit).
Retest: new job folder jobs/doomsday-1211-r2 (never reuse doomsday-1211), same voiceover (Drive 1tC1qtsu7V85bR0EG57P2YppXmfCFKn6d), vf-workflow end to end, timer start with --title "Doctor Doom Can't Beat Spider-Man... And Marvel Is Hiding Why", report stage times vs the 2-hour table.
Old job j_cddbfe74d4674680: cancelled by the owner 2026-12-11 (released, pod deleted).
