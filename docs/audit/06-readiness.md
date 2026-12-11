# 06 Readiness check (2026-12-11, ~17:30 IST, read-only)

Inputs: git log since 2026-11-20, docs/audit 00-05 + DONE reports, docs/OPS_STATE.md, the side-session note, the live
skill files in `~/.claude/skills`, and the patch `handover/runpod-fixes-2026-12-11.patch`. Nothing was edited, committed or
rendered. Tests ran on this Windows machine only.

## 1. What changed, and which failure class each change brought in
| When | Change (commit / pref) | Failure class it introduced or exposed |
|---|---|---|
| 11-27 | doomsday's first pod render (fixed in 18e961f, podVcpus) | 192 ffmpeg workers on a big host. Fixed. |
| 12-01..12-04 | Drive quota full; RunPod account empty (402 shown as "no capacity") | 5 Drive upload failures and 16 `failed_no_capacity`. Fixed: e6160f9 (Drive), b3ebbdd (402 = no_funds), new account 12-04. None since. |
| 12-02..12-08 | 12 new skill styles in 7 days (steve-talks-food, wonny, washington-minutes, the-washington-chronicle, inside-the-ranks-usa, magnates-media, the-ruling-room, englishman, usa-counts, wendover, coldfusion, neo) | Most of the 171 failures were in these styles (01 report). Each style's example edit.js required its engine from `$HOME/.claude/skills/...`, which does not exist on pods (cause #7, 9 failures). Their stage commands imported PIL/cv2/librosa, which the image lacks (cause #8). Their bundles missed sidecars and output folders (cause #1, 24 failures). |
| 12-04 | Prefs #94/#95 copyright, #92 text boxes (9c295b5, 7dc83b5) | No crash. Stricter source rules meant more refused picks and more cards. |
| 12-07 | vf-source shared tool (prefs #161/#164/#166), warm `vf stage` workbench + chunk cache (85d4442), preflight (f2239d2) | The style sourcing scripts were replaced by one tool, so job files got two shapes (`start`/`src_start`, `dur`/`src_dur`, dict or list beats.json). Those are the format crashes of audit 04. The warm bench kept files between tasks, so a later task could run on stale copies (fixed in 28739a2). |
| 12-08 | 16-vCPU GPU pods, npm cache image 2e24908d (a98c761) | Fixed puppeteer-core and preview-still failures. |
| 12-09 | Pref #194 (one chat runs the whole video), #196 GPU whisper (d635b3c), image d06d4a99 pinned (78f816c) | The new planner writes `{"beats":[...]}` (dict). vf-source `beats_of()` only read a list, so range 2 of doomsday-1211 was blocked for 47 min (A12; fixed in the skill today). Inferred, not proven: the dict shape came in with the vf-workflow planner. |
| 12-09 | Range protocol, skill side (de2e3a8 notes): per-range pod stages, blind gate, repeat ledger (max 3 per source), 60 s per-provider timeout | The 60 s timeout was shorter than a GrowFaceless search (~180 s), so batch auto-picked 0 of 298 beats and agents picked every beat by hand (103 min). The 6 s cap plus a repeat limit of 3 caused refused claims, re-upload channels and 21.6 % cards. `fetch_rows` ran downloads on the Mac. |
| 12-09 | Concurrent ranges try every idle bench (df01b60, Worker ef2365c4) | Ranges shared one warm pod folder and each returned all of `assets/foot`. Range 4's clips were overwritten at 12:38 (A11). Fixed today in the skill: per-range `range-<k>/foot`. The main.ts cleanup of leftovers is still open. |
| 12-09 | Prefs #197/#200/#204 (GrowFaceless only, stock capped), #202 (pass mark), #203 (no credits; 505567e, e540f8a) | 505567e changed registry styles in the repo, but the image was not rebuilt (d06d4a99 is from 6f59669), so registry renders on pods still have the pre-#203 code. Stock was fetched for YouTube-only styles (A3). |
| 12-09 | d79324b errorLine/preflight | Fixed the hidden cause line for new jobs. wait_job still hides it, and identical errors are still retried 3 times. |
| 12-10 | Slow warm-pod uplink (459 MB in 9-15 min, 3 tries) | SLOW_UPLINK fast-fail was written but never committed. It is the uncommitted diff in the working tree now. |
| 12-11 | Prefs #208 (clips up to 10 s) and #209 (no fixed repeat limit) | #208 is in source.py (`std_max_s` 10). #209 is **not**: ranges.py still has `repeat_limit` 3 (see risk 2). |

Net: no pod job has failed since the 12-09 fixes, but there were only 25 jobs (01 report). Today's errors come from
fast style growth on job-file formats with no fixed schema, a sourcing protocol shipped the same day as two big pref
changes, and repo fixes that never reached the image or the Worker.

## 2. Fix list readiness (00-PLAN "Fix list")
| Fix | Status | Where / how verified |
|---|---|---|
| A doomsday render_edit.py (chunked text + encode, VF_PROGRESS, R2 cache, pill, catalog, expect.json) | DONE-UNVERIFIED | Live file = dev copy (md5 af09e6cf, 17:09 today, 3 VF_PROGRESS hits). 03-render-DONE says "in progress" and records no pod test result. The render stream was still writing slice tests at 17:15. |
| A doomsday templates/build_edit.py + SKILL steps 4-5 | DONE | File present. Tested on a scratch copy of doomsday-1211 (03 DONE). |
| A gta + paper-style VF_PROGRESS + part cache | DONE | `part_cache.py` in both. `render_on_pod.py` identical (md5 7ad64330). paper render.js has VF_PROGRESS. Local test only. |
| A aviation same render_on_pod/part_cache | OPEN | aviation has no `part_cache.py`, and its `render_on_pod.py` differs and still falls back to rendering locally (pref #124). |
| A vf-source (timeouts, search slots, one CC pass, channel lists, precheck, autopick, per-range folders, same-pick retries, pod-side downloads, any cwd, ledger release) | DONE | Files present (precheck.py, channels.json, `search_timeout_s` 300). test_sourcing 25/25 OK (below). Real pod run 12-11 (02 DONE). `growfaceless_searches` is 16, not the report's 8 (retuned from a measurement; the note says so). |
| A shared job-file loader (jobfiles.py/.mjs + docs/schemas) | DONE | Both twins present. Swapped into good-steward/wonny (05 DONE part 2). Other styles' readers still use local helpers. |
| A example edit.js resolve engine via bundle, not `$HOME` | DONE | 26 scripts use a bundle-first chain. usa-counts was already bundle-relative. born-in-lore/oversimplified cues.js read paper-style sfx from HOME, which the sound stage ships. |
| A vf-workflow (8 units, scripted plan/merge/assemble, budget, quarters, wait_job) | DONE-UNVERIFIED | 7 scripts present, fixture-tested. wait_job.mjs has not run on a real preview_ready job. No video has used this schedule yet. |
| A run.sh `set -euo pipefail` + ERR trap | PARTLY | pipefail in 25/25 run.sh, ERR trap in 0/25. |
| A kie.mjs retry on HTML answers | OPEN | 0 of 22 kie.mjs have a retry or HTML check. |
| A Commons 429 backoff | DONE | vf-source commons.py (backoff + bucket pause). |
| B repo: footage.ts, main.ts, Dockerfile, agent.ts, mcp.ts, watchdog.ts, preflight.mjs, vf.mjs (deliver, render.log, host.mp4 in R2, timer anchor) | DONE-UNVERIFIED, **needs owner machine** | The patch applies cleanly to HEAD (`git apply --check --cached`: OK). Against the working tree it FAILS on footage.ts, main.ts, footage-bundle.mjs and vf.mjs, because of the uncommitted carry-over. Every carry-over line is in the patch (checked line by line; 3 lines reworked into `uploadTimeoutMs`), so run `git checkout --` on those 4 files first. The patched copy passed tsc, vitest and the new renderer tests (below). Docker build, pod run and Worker deploy are not done. |
| B checks.ts reads `<out>.expect.json` (intended black) | OPEN | Not in the patch. Mitigated by vf-workflow quarters.py, which filters intended black itself. |
| B vf.mjs doomsday -> gta default `--skill-dir` (A20), GFD_JOB into `vf stage` | OPEN | Still in main and in the patch (vf.mjs:292/320). |
| B main.ts deletes leftovers after a failed warm task (A11 part 2) | OPEN | Not in the patch. |
| C owner decisions | RESOLVED BY PREFS, CODE PARTLY | Clip length = #208 (in code). Repeat limit = #209 (not in code). Card cap = #143 10 % (assemble.py enforces it; only good-steward has `ranges.caps.drawn`). |
| gta 30 vs 60 fps (04 DONE) | OPEN, owner | quality wants 60, the renderer draws 30, so check_final fails gta parts. |

## 3. Offline checks run here (no credits)
| Check | Result |
|---|---|
| `python3 ~/.claude/skills/vf-source/tests/test_sourcing.py` | **PASS**: `Ran 25 tests in 137.5s OK`, EXIT 0. Only ResourceWarnings (unclosed file in the test). |
| control-plane `tsc --noEmit` + `vitest run` (main) | **PASS**: 20 files, 460 passed, 5 skipped. |
| control-plane on the patched copy (scratch) | **PASS**: tsc clean. 21 files, 467 passed, 5 skipped (+7 new). |
| renderer `tsc --noEmit` (main and patched) | **PASS** |
| renderer `node --test test/*.test.ts` (main) | 158 tests: 138 pass, **15 fail**, 5 skipped. These are the 15 known Windows-only failures: golden previews x5, flat2d pack x3, package tar x6, stage.test time limit. |
| renderer `test/runpod-fixes.test.ts` (patched copy) | **PASS** 11/11. Needs repo `.vf/config.json`. |
| `node scripts/vf.mjs status` | No sync conflicts, no local changes pending (version 847, 11578 files). |
| py_compile over `*/scripts`, `*/engine` | 163 files, 0 failures |
| node --check over `*/scripts`, `*/engine` | 342 files, 0 failures |
| `git apply --check` on the patch | Working tree: FAILS (carry-over diff). Clean HEAD: OK. |

## 4. Top 10 risks for the next video (most likely to fail first)
| # | Risk | File | Fix |
|---|---|---|---|
| 1 | The doomsday renderer was rewritten today. It went live by sync before any recorded pod test. A doomsday video, or a revise of doomsday-1211, bundles it. | `doomsday/scripts/render_edit.py` | Get the render stream's pod result for slice-a/slice-b. If it failed, copy back `r03/dd-old`. Run one full-length pod render before the next doomsday video. |
| 2 | #209 is not in code. The ledger still refuses a 4th beat per source, so trailer-heavy styles fall back to cards. assemble.py then blocks at 10 %. | `vf-source/scripts/ranges.py` (`repeat_limit` default 3) | Default to no limit (or a very high one) per #209. Keep the overlap check (`src_start` window). |
| 3 | Card cap found late: only good-steward sets `ranges.caps.drawn`, so `ranges.py check` passes ranges that assemble.py later blocks at T+50. 13 styles have no `style/source.json` at all. | `*/style/source.json` | Add `ranges.caps.drawn: 0.10` (#143) to every style. Create source.json for agent-flappy, atrium, born-in-lore, consumer-exposed, critical-latitude, fathom, meidastouch, neo, oversimplified, tactical-genius, the-good-steward, the-washington-chronicle, usa-counts. |
| 4 | Repo fixes not live: an identical error is still retried 3 times with the cause hidden from wait_job, there is no disk check, the preview can drop on a slow uplink, and SLOW_UPLINK is uncommitted. | patch (14 files) | Owner machine: clean the 4 files, apply, test, push, CI image, qualify, pin, `wrangler deploy` (01 DONE "Owner-machine steps"). |
| 5 | Python libs (PIL/cv2/librosa) are missing on pods. They hit steve-talks-food, toyautopsy, meidastouch and fathom stage commands. | `renderer/Dockerfile` (in patch) | New image build + pin. Until then, use `uv run --with` in those commands. |
| 6 | New vf-workflow scripts have their first real run (plan.py, units.py settle, assemble.py, wait_job.mjs on preview_ready). | `vf-workflow/scripts/*` | Dry-run plan/units/assemble on the next job before T+12. Keep the Haiku wait_job waiter as a fallback. |
| 7 | GrowFaceless balance or limit: it was $0 on 12-10. If it runs out, sourcing silently becomes yt-dlp, which hits the pod bot-wall. | `vf-source/scripts/gfd.mjs` | Check the balance before T0. Make source.py stop with a clear message when GrowFaceless declines for funds. |
| 8 | gta: check_final demands 60 fps but parts render at 30, so the gta final check fails. | `gta/scripts/quality/check_final.py`, `gta/style/quality` | Owner decides: approve 30 for gta, or render at `GTA_FPS=60`. |
| 9 | aviation still renders on the Mac when RunPod fails twice, and has no part cache. | `aviation/scripts/render_on_pod.py` | Copy gta's `render_on_pod.py` + `part_cache.py`. |
| 10 | A failing stage gives no cause: 0/25 run.sh have an ERR trap, and kie.mjs does not retry HTML answers. `vf stage --skill doomsday` without `--skill-dir` bundles gta's source.json. | `*/style/example/run.sh`, `*/scripts/kie.mjs`, `scripts/vf.mjs:292,320` | Add `trap 'echo "FAILED line $LINENO: $BASH_COMMAND" >&2' ERR`. Retry kie 3 times on non-JSON answers. Drop the doomsday->gta default. |

## 5. Needs the owner's machine (team key here cannot push)
1. `git checkout -- renderer/agent/footage.ts renderer/agent/main.ts scripts/footage-bundle.mjs scripts/vf.mjs`, then
   `git apply handover/runpod-fixes-2026-12-11.patch`, then run the tests, commit and push.
2. CI image build (watch the pip layer), qualify-image, pin `RENDERER_IMAGE` in control-plane/wrangler.jsonc, push. This
   also ships 505567e (#203 registry styles) to pods.
3. `cd control-plane && npx wrangler deploy` (no migration).
4. Commit `docs/audit/` and `docs/schemas/` (untracked here). Update docs/OPS_STATE.md with the 12-11 streams.
5. Owner decision: gta 30/60 fps. Pref #12 delivery wording (`vf deliver` -> ~/Downloads).
