# RunPod failure fixes: done (2026-12-11)

Patch: `handover/runpod-fixes-2026-12-11.patch` (`git diff main` of worktree `claude/recursing-mcnulty-7ede7a`, base
643b068 = main). 16 files, +968 / -93 (after the interaction audit, the two render-path items and 06-readiness risk 10 below). Checked with `git apply --check` on a clean export of main: it applies.
Nothing was committed or pushed: this machine signs in with a team key.

The patch already contains the uncommitted carry-over diff from the main checkout (SLOW_UPLINK, edl path, voice.wav,
ingest key, audio-only clean). Apply it to a **clean** main, or first discard that working-tree diff
(`git checkout -- renderer/agent/footage.ts renderer/agent/main.ts scripts/footage-bundle.mjs scripts/vf.mjs`), or the
apply conflicts.

## Changes

### Pod agent (`renderer/agent/`, ships in the image)
| Audit item | Change |
|---|---|
| 01 #8 / 03 fix 14: return upload stalls | Carry-over SLOW_UPLINK fast-fail for stage returns (`MIN_UPLINK_BPS` 5 MB/s, pod not kept warm, CLI reruns on a fresh pod). **New:** `uploadReturns(..., { failFast: false })` for the preview mp4: one try of 10-60 min (0.25 MB/s floor; a timeout is not retried, other errors get 3 tries), never SLOW_UPLINK. A slow pod uploads the preview late instead of dropping it. The stored host style render stays fail-fast: it is only a cache, and it runs before the preview. `uploadTimeoutMs()` exported. The Drive final upload was never affected (resumable upload). |
| 01 #2 / #7: skill code via `$HOME` | `runCmd` links `$HOME/.claude/skills/<m.skill>` to `<bundle>/skill`: mkdir -p, a stale link is replaced, a real folder is left alone, a name with `/` or `..` is refused. `HOME` is set explicitly in the command env. `linkSkillHome()` exported. |
| 01 #4 / #10 / #14: no cause in the log | A failed command's tail: Node `<Buffer 4e 6f ...>` and `Buffer(n) [Uint8Array] [ ... ]` dumps decoded back to text (`decodeBufferDumps`), plus `--- last stderr lines ---` (the last 20 stderr lines) when stdout pushed them out (`failureTail`). |
| 01 #9: disk full | `diskCheck` runs before every command: `disk free X GB (bundle Y GB)` goes in the limits line. If less than the bundle's size is left (so under 2x the bundle in all; 1 GB floor), the command does not start and fails with `disk full: ...`. **Deviation from the audit:** the audit said "under 2x the bundle size". The check runs after the bundle is downloaded, and pods have a 30 GB disk (selector.ts), so 2x *free* would have refused healthy 10 GB+ bundles. |
| 01 #6: TTL message | A stage that hits `--minutes` says `...; last output: <line>` (`lastOutputLine`, VF_PROGRESS skipped). |
| 03 fix 12: chunk-cache PUTs | `vf-chunks.cjs`: each chunk PUT gets 4 tries with backoff, and each retry asks for a **fresh signed link** (links last 1 h, and a long render outlived the ones fetched at its start). The timeout follows the size (>= 2 min, 0.25 MB/s floor). The end wait follows the bytes queued (5 MB/s, 2-3 min) instead of a fixed 120 s race. It is kept short because the join waits for it. The log names stored, failed and still-running PUTs (`putWaitMs` exported). |
| 01 #3: Python libs | `renderer/Dockerfile`: `pillow==11.2.1 opencv-python-headless==4.11.0.86 librosa==0.11.0 numba==0.61.2`, checked by `python3 -c "import numpy, scipy, soundfile, PIL, cv2, librosa"` in the same layer and again in the blockworld step. `ENV NUMBA_CACHE_DIR=/tmp/numba-cache`: librosa's numba cache would otherwise try root-owned site-packages, and the agent runs as `vf`. **Not built here** (no Docker on this machine): CI must prove it. |
| 03-render "Open": intended black | `checks.ts`: `expectedBlack(file)` reads `<render stem>.expect.json` (doomsday render_edit.py; windows sorted and merged, bad entries dropped). `analyse(..., intended)` keeps every black run in `black` but counts only runs outside those windows (0.15 s slack) as a problem, e.g. `1 black run(s) inside the video: 6-7 s (1 more inside intended black, not counted)`. No expect.json: unchanged. With `--host` the composite has a different stem than the style render, so no windows are found and the old rule applies. |
| 03-render "Open": loudness no-op | `engine/ffmpeg.ts`: `loudnessOf()` (one ebur128 pass: LUFS + true peak) and `atLoudness()` (within 0.5 LU of -14 and <= -1.5 dBTP). `normalizeLoudness` measures once and leaves an on-target mix untouched (`loudness: ... already at X LUFS / Y dBTP, left as it is`): no 3-4 extra measuring passes, no AAC re-encode, no second generation of AAC loss. Off-target mixes go through `encodeLoud` as before (one more measuring pass than before). |

### Control plane (`control-plane/src/`, Worker deploy)
| Audit item | Change |
|---|---|
| 01 #1: identical retries | `/error`: for a **footage** job (plan style `footage`), not an upload, when `errorLine(tail)` is the same cause, from the same bundle sha and scene, as the previous `render_error` event, the job fails now: `scene 0 failed 2 times with the same error (not retried: ...)`, so 2 renders instead of 3. Causes that `repeatable()` accepts keep the usual retries: network (ECONNRESET, fetch failed, 429/5xx), timeouts, kills/OOM, stalls, and a bare `render exited N (vcpus ...)` line, which names no cause. A revised bundle starts over. Each `render_error` event now stores `cause` and `bundle`. Registry styles are unchanged. |
| 01 #1: cause hidden from wait_job | `waitJob`: a failed job with code `render_errors`/`upload_errors` also returns `error_tail` = `<stage> [scene n]: <cause line>\n...\n<last 1500 chars>`. New optional field `WaitJobOut.error_tail` in packages/contract. |
| | New `src/errorline.ts`: `errorLine` (moved from agent.ts, re-exported there; now also matches `no space left` / `disk full` and skips the stderr marker), `repeatable`, `errorTail`. |
| 01 #7: budget at preview_ready | `watchdog.ts` budget: when cost passes the cap, the pod cost billed while the job sat in `preview_ready` is subtracted first (intervals from the `state` events; an open one runs to now only while still at preview_ready). The message says how much was not counted. The job TTL still ends an idle wait. Pods are **not** released at preview_ready (see open items). |

### CLI (`scripts/`)
| Audit item | Change |
|---|---|
| 06-readiness risk 10: doomsday stage ships gta | `vf stage --skill doomsday` without `--skill-dir` now ships `~/.claude/skills/doomsday` (new exported `stageSkillDir`), not gta's folder and its `style/source.json`. doomsday's SKILL.md already says `--skill gta` where it runs gta scripts (footage download, catalog, film-line timing), so those are unchanged. `vf stage voice --skill doomsday` still uses gta's prepare_voice.py on purpose (doomsday has none). |
| 01 #5: stage-command inputs | `preflight.mjs`, stage kind: (a) `kieInputErrors`: for `kie.mjs batch <list>`, every local `refs` picture and video `image` needs its `<file>.json` sidecar shipped, or must be an `out` of an earlier entry in the same list. (b) `redirectDirErrors`: `> dir/x`, `2> dir/x`, `>> dir/x` and `tee dir/x` need the folder shipped or made by an earlier `mkdir -p` in the same command. `/dev/*`, `$VAR`, absolute and job-root targets are skipped. |
| 01 #2: preflight with an empty HOME | `loadTest` runs edit.js/cues.js with `HOME`/`USERPROFILE` set to a throwaway folder that holds only `.claude/skills/<this skill>` (symlink, or junction on Windows), the same as the pod. Requiring another skill or a file in the Mac's home now fails with "does not load with the pod's home folder". The link is removed before the temp folder, so cleanup cannot reach the real skill (tested). |
| 03 fix 16: host.mp4 kept in R2 | `fetchStageFiles` records every returned sha as stored (`seen.json`) and caches each downloaded file's checked hash, so no re-hash. `uploadBundle` → `wholeIfStored`: a file over 1 GiB that storage already holds whole (host.mp4 from `vf stage clean`) ships as `{sha256,size}`, not as fresh 512 MiB parts (only files whose whole sha is already cached are checked: a take you upload is never hashed twice): about 2.45 GB less upload per talking-head render. host.mp4 is **still downloaded** to the job folder, because local `host.py check`/`prescan` (preflight) read it. Skipping that download as well needs those checks moved onto a pod (open item). |
| 03 fix 17: render.log overwritten | `stageFileDest`: a returned `*.log` that would replace a **different** local log lands as `<name>.<stage id>.log`. The local log is kept, and the CLI says so. |
| 03 fix 18: delivery | `vf deliver <final.mp4> "<title>" [--copy] [--to <dir>]`. The default target is `~/Downloads` (homedir, so Mac and Windows). `safeTitle` removes `? *`, turns `: / \` into ` - `, `"` into `'`, `< >` into `( )` and `\|` into `-`, drops trailing dots and spaces, renames reserved names (CON...), and keeps names to 180 characters. It never overwrites: identical content prints "already delivered", different content gets ` (2)`. Default is move (rename, or copy+verify+remove across drives); `--copy` keeps the source. |
| 05 item 12: timer start | `requestTimeFrom(jsonl)` (exported): `vf timer start` now anchors on the owner message since the previous timer start that hands over the VO/take (an audio/video file name, a Drive/Dropbox/WeTransfer link, or a non-text attachment). Without one it falls back to the first owner message, as before. |
| carry-over | footage-bundle.mjs `--edl` relative to the job folder, a stored take checked for a picture on the pod, `--voice` with prepare_voice.py, soundStage reads voice/voice.wav. vf.mjs ingest keyed by `drive:<file id>`, SLOW_UPLINK rerun with `--cold`. |

## Interaction audit (second pass, same day)
- **Other branches:** `speed/preflight-host-prefs` and `speed/preview-warm-cache` (12-07) are already in main. `overlay/clip-overlay`
  (1fb79f9, never merged) still applies to main. On top of this patch, only its `vf-chunks.cjs` hunk clashes, on the one
  `module.exports` line; merging it later means resolving that line by hand. Its preflight hunk applies cleanly.
- **Fail-fast vs QA gates:** `host.py compose --fix-flashes` makes its fix within the same run, so a compose flash
  failure repeats identically on a retry. Failing it at the 2nd try loses nothing. `revise_scene` after a final-render error
  still works after the 1st error.
- **Speed regressions found and fixed:**
  - The chunk-cache end wait could hold the join for 20 min; now 3 min at most.
  - The preview upload could retry 3 timed-out tries of 20 min; now one.
  - The host style-render store could hold the preview for up to 60 min; back to fail-fast.
  - `uploadBundle` would have hashed big takes twice; now it uses cached hashes only.
- **Unchanged behaviour:** `HOME` passed to commands is the same value as before (now explicit); the symlink is only added.
  The disk check is one `statfs`. Image Node 22.20 has `fs.statfs`. The new python layer adds roughly 150-250 MB
  (numba/llvmlite, scikit-learn, opencv): a slightly slower first image pull on a new host.
- **Speed, honestly:** these fixes remove failure rounds: 1 of 3 renders saved per deterministic failure, stage failures
  caught before a pod is rented, no budget kill at preview_ready, no dropped preview, about 2.45 GB less upload per host
  video. They do not make a healthy render faster. The big time items are elsewhere: doomsday render_edit chunking
  (03 fixes 1-8) and sourcing (02).

## Tests (this Windows machine)
- `control-plane`: `npx tsc --noEmit` clean. `npx vitest run`: **21 files passed, 467 tests passed, 5 skipped** (baseline 460; +7 new in
  `test/runpod-fixes.test.ts`: same-cause fail-fast and wait_job error_tail, retries kept for other causes / revised
  bundle / network / registry styles / uploads, repeatable(), errorLine disk-full, errorTail, previewIntervals, overlapCost).
  One earlier run showed one file failing to load and did not repeat in 3 later runs (looks like a flaky test, not caused by these changes).
- `renderer`: `npx tsc --noEmit` clean. `node --test test/*.test.ts`: 172 tests, 152 pass, **15 fail, exactly the 15
  that fail on unchanged main here too** (Windows only: `tar --format ustar` with C: paths in package.test, golden-frame SSIM
  in render.test, pack-style in engine-flat2d*, process-group kill in stage.test:103). New
  `test/runpod-fixes.test.ts`: **14/14 pass** (doomsday stage skill folder, expect.json black windows, loudness skip with a real ffmpeg mix, Buffer decode, failure tail, runCmd skill link + HOME + decoded tail,
  disk check, upload timeouts + preview retry without SLOW_UPLINK, chunk PUT wait, kie sidecars, redirect folders,
  preflight pod HOME, deliver names, render.log dest, timer anchor).
- Manual: `vf deliver` on a temp file with `--to <temp>`. It wrote "How Did This Happen The Challenger - Part 1.mp4", and a second
  run said "already delivered".
- Not tested here: the Docker build (pip pins), a real pod run, and a real Worker deploy.

## Owner-machine steps
1. `cd ~/video-factory && git checkout main && git pull`. Make sure the tree is clean (the carry-over is in the patch).
2. `git apply handover/runpod-fixes-2026-12-11.patch` (copy the file over first if this repo is not shared), then
   `cd control-plane && npx tsc --noEmit && npx vitest run`, and `cd ../renderer && npx tsc --noEmit && npm test`.
3. Commit and push to main. CI builds the renderer image: watch the python layer (`import ... PIL, cv2, librosa`). If pip
   cannot resolve on Ubuntu 22.04 / Python 3.10, loosen `numba`/`librosa` first.
4. Qualify the image on a pod (the usual qualify-image run). Also run one footage job and one stage job. Check that the
   stage log shows `disk free ... GB` and that a skill edit.js using `$HOME/.claude/skills/<skill>` loads.
5. Pin the new digest in `control-plane/wrangler.jsonc` (`RENDERER_IMAGE`), which also brings 505567e's registry-style
   changes (pref #203) onto pods. Commit and push.
6. Deploy the Worker (`cd control-plane && npx wrangler deploy`). No D1 migration is needed: the new event fields live in
   `data_json`.
7. Note it in docs/OPS_STATE.md.

## Open (not in this patch)
- Skill side (other sessions or sync): `set -euo pipefail` + ERR trap in style run.sh templates, sound.js printing
  `e.stderr`, kie.mjs retrying HTML answers, per-provider timeouts and Commons 429 backoff, the gta catalog.py
  job-relative path (01 fix 5c), every skill's "Deliver" step calling `vf deliver`, edit.js requiring the engine by bundle path.
- Pref #12 wording ("Mac's internal storage") should name ~/Downloads on any OS now that `vf deliver` exists: the owner decides.
- Releasing the pod while it waits at preview_ready (03 fix 13: keep the footage render in R2 keyed by bundle sha so a
  later final does not need the same pod). Today the wait is only left out of the budget.
- Skipping the host.mp4 download as well needs preflight's host check and prescan to run on a pod.
