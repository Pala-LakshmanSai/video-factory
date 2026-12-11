# RunPod job failures: root-cause audit (2026-12-11, read-only)

Window: `vf usage --days 14`, 2026-11-27 .. 2026-12-11 07:53 UTC, 1390 jobs. In that window: **65 failed + 14 cancelled
footage jobs** and **106 failed + 22 cancelled stage jobs**, so 171 failures in all. Every failure was read.

## How the error text was read (nothing was changed)
- Stage jobs: `GET /sync/stage/<job id>` (control-plane/src/stage.ts, stageRoute). It returns `error: "<code>: <message>"`,
  which is the full stored message (up to ~1.6 kB).
- Footage jobs: MCP `wait_job {until:"done", timeout_s:1}` over `POST /mcp` with the machine's access key. It is
  read-only on a terminal job (mcp.ts waitJob). It returns only `jobs.error_json`. For a footage render failure that is
  `scene 0 failed 3 times: <last 300 chars of the tail>`, which before d79324b was nothing but stack frames. The real
  log tail sits in `jobs.last_render_error`, which only `/admin/job` (GitHub admin cookie) and live D1 (no
  CLOUDFLARE_API_TOKEN on this PC) can read. The causes of the footage render failures below therefore come from
  docs/OPS_STATE.md incident notes, which name the job ids. Where no note exists, the job is listed as "cause cut off".
- Warm-bench tasks (`t_...` in stage_tasks) are not rows in `jobs`, so their failures are not in these counts. The
  2026-12-10 slow-uplink return failures (459 MB, 3 tries) were tasks of this kind.
- Scratch data with every job's full message: C:\Users\palal\AppData\Local\Temp\claude\s\780181012227\scratchpad\aud\cls.json

## Headline
- **No job has failed since the 2026-12-09 fixes** (d79324b, Worker ef2365c4, deployed ~17:50 UTC 2026-12-09). Of 25 jobs
  since then, 21 finished, 1 is at preview_ready (doomsday-1211), and 3 were cancelled by the user. Traffic dropped too,
  though: 22 jobs on 12-10/11 against 114-378 a day before, so this is not yet proof.
- About 60 % of all failures are mistakes in the bundle or command the session wrote: missing files or paths, a missing
  dependency, skill code not reachable on the pod, script bugs, tests. Platform problems (capacity/funds, Drive, pods
  lost, R2) make up 30 of 171 (18 %), and are all fixed or mitigated.
- The biggest open problem is visibility. 31 failures (23 footage + 8 stage) have no usable cause in what wait_job or
  `vf stage` shows. Each footage render failure also runs 3 times on the pod, although a style render that exits
  non-zero fails the same way every time.

## Causes (171 failures)

| # | Root cause | Footage | Stage | Total | Styles | Last seen | Status |
|---|---|---|---|---|---|---|---|
| 1 | Bundle/command misses job files or paths (ENOENT, `.png.json` hero sidecars, `./edit.js`, `footage/catalog`, `f_*.png`, out/log dirs, a template-string clip name) | 1 | 23 | **24** | gta 4, neo 3, consumer-exposed 3, good-steward 2, toyautopsy 2, inside-the-ranks-usa 2, steve-talks-food, fathom, washington-minutes, doomsday, born-in-lore, aviation, the-good-steward, the-washington-chronicle | 12-07 | PARTLY FIXED (preflight f2239d2/01cabb6/4abb243 cover edit.js clips/pictures; sidecars, dirs and stage-command inputs are OPEN) |
| 2 | Footage style render exited non-zero, cause cut off (only stack frames footage.ts:106/111 were kept) | 23 | - | **23** | inside-the-ranks-usa 6, good-steward 6, fathom 4, the-washington-chronicle 2, wonny 2, neo, magnates-media, englishman-in-new-york | 12-08 | Cause line FIXED for new jobs (d79324b errorLine); the cause is still hidden from wait_job on failed jobs and retried 3x: OPEN |
| 3 | Script bug in a style engine or stage command | 4 | 13 | **17** | see list below | 12-09 | Each fixed in its skill; the class stays OPEN (no stage-command lint) |
| 4 | No pod: `failed_no_capacity`, really RunPod 402 "balance too low" (14), plus "create outcome unknown" (1, 12-01) | 11 | 5 | **16** | good-steward 8, toyautopsy 4, agent-flappy 4, critical-latitude 1 | 12-04 | FIXED: b3ebbdd (402 reported as `no_funds`), new funded account 12-04, 5977e4f (held create). None since 12-04 |
| 5 | Stage TTL (`vf stage --minutes`) hit | - | 15 | **15** | washington-minutes 3, the-washington-chronicle 3, toyautopsy 2, host 2, fathom 2, wonny, steve-talks-food, agent-flappy, inside-the-ranks-usa | 12-07 | PARTLY FIXED (CUDA whisper 78f816c, 16-vCPU GPU try 7f34aca, npm cache b62c18f); fetch-bound stages are OPEN |
| 6 | Test / experiment (samples sizer, `check`, fathom ab.py chunk benchmark, speed-upgrade test renders) | 2 | 8 | **10** | samples 3, fathom 5, check 1, toyautopsy 1 | 12-07 | Not a defect |
| 7 | Skill code not reachable on the pod: edit.js requires `$HOME/.claude/skills/<skill>/engine/...` (pod HOME=/home/vf, skill is at /tmp/vf/footage/skill) | - | 9 | **9** | washington-minutes 4, fathom 3, neo 1, toyautopsy 1 | 12-06 | **OPEN** (21 of 23 skills' example edit.js still use `path.resolve(process.env.HOME, '.claude/skills/<x>/engine/lib')`; the preflight load test passes on the Mac because the path exists there) |
| 8 | Python/Node dependency missing from the image (PIL x2, cv2 x2, librosa x2, puppeteer-core, git) | - | 8 | **8** | steve-talks-food 4, toyautopsy 2, meidastouch, fathom | 12-07 | puppeteer-core FIXED (b62c18f image npm cache). Python libs **OPEN** in renderer/Dockerfile (only numpy/scipy/soundfile; pip is purged) |
| 9 | QA gate working as designed: compose flash/flicker scan near host edges | 8 | - | **8** | doomsday 5 (doom-1207), inside-the-ranks-usa 2, good-steward 1 | 12-08 | Rules in skills + flashcheck.py; preflight hostFrameErrors. Mostly FIXED; each failure still costs 3 renders (see #2) |
| 10 | Stage exited with no cause in the log (exit 1 after `npm notice`, or empty) | - | 8 | **8** | steve-talks-food 3, washington-minutes 2, host, doomsday, wonny | 12-09 (j_7ea6edb5) | **OPEN** |
| 11 | Kie generation failures (HTML instead of JSON from the proxy, content refusals, partial batches exit 2) | - | 7 | **7** | fathom 4, agent-flappy 2, neo 1 | 12-03 | OPEN (minor; batches return the files that did generate) |
| 12 | Source fetch blocked (YouTube bot wall, Wikimedia 429, a DVIDS fetch, tile socket reset) | 1 | 4 | **5** | toyautopsy, good-steward, the-washington-chronicle, fathom, inside-the-ranks-usa | 12-07 | Mitigated (ITR run.sh fetch retry, Commons thumb-URL pacing); OPEN as a class |
| 13 | Google Drive quota full at final upload (`/upload-session` 500 -> "drive session 403") | 5 | - | **5** | critical-latitude 2, the-good-steward 2, consumer-exposed 1 | 12-01 | FIXED: Drive moved to demo9gss (e6160f9); upload errors counted apart from render errors |
| 14 | Out of memory / disk | 3 | 1 | **4** | meidastouch 3 (webShot pages decoded in every chunk worker, pod killed), washington-minutes 1 (`No space left on device` in sound.js mux) | 12-07 | OOM FIXED (meidastouch crop_pages.py). Disk OPEN (no free-space check) |
| 15 | Budget cap (watchdog `$cost > cap`) | 3 | - | **3** | atrium (Blender on a CPU pod), magnates-media, doomsday (j_da776324, $4.75, at pct 0 with checks, i.e. after preview) | 12-09 | atrium FIXED (GPU compute, 11-30). Preview_ready billing until approve is **OPEN** |
| 16 | Preview stills ffmpeg failed (frame-thread init on a 192-vCPU host) | 3 | - | **3** | fathom, toyautopsy, atrium | 12-08 | FIXED a98c761 (image 2e24908d, mjpeg `-threads 1`) |
| 17 | Pod lost (3 pods lost / heartbeat_lost) | 1 | 1 | **2** | fathom, steve-talks-food | 12-04 | Platform; replacement and no-re-run rule work as designed |
| 18 | Returned files could not be uploaded to R2 ("see log") | - | 2 | **2** | steve-talks-food, fathom | 12-05 | **OPEN**: SLOW_UPLINK handling is uncommitted in the working tree (renderer/agent/footage.ts, main.ts), not on main |
| 19 | Stage command's own script not in the bundle (exit 127) | - | 2 | **2** | washington-minutes (fix.sh), the-washington-chronicle (sheets.sh) | 12-06 | FIXED d79324b (preflight missingScripts) |
| | **Total** | **65** | **106** | **171** | | | |

Cancelled (36: 14 footage, 22 stage). All were cancelled by the user or session: 14 parallel `check` probes on 12-01, the
atrium rounds of 11-30, re-submits, and the 2-h meidastouch flicker loop j_a8f92dbc. Since the fixes, 3 were cancelled:
j_0d4b3471 (host, 12-09 19:09, $0.10) and two washington-minutes jobs at 0 % on 12-10.

### Script bugs (#3)
- Stage: magnates-media `M.texture is not a function` (j_34baae3f, 12-07); host.py f-string (Python 3.12 only, j_91f1d94f);
  host stills `select=eq(n,p112_0)` bad filter expression (j_9f42465b, 12-09, which also logged CUDA_ERROR_NO_DEVICE);
  wendover host.py cut ffmpeg exit 183 (j_f8848fdc, 12-08); `KeyError: 'WHISPER_MODEL'` the-washington-chronicle study.py
  (j_91da2c2d); bad JSON (j_e3c8edb8); steve-talks-food `ReferenceError: n` / `tail -3` x2; washington-minutes run.sh
  syntax (j_43b266e1); fathom `FrameReader: no frames decoded` (j_617f532e, fixed: clamp clip start); the-good-steward
  whisper-cli (j_fb4fc216); toyautopsy sound.js `asendcmd: No commands were specified` (j_d839aff0).
- Footage: good-steward compositor float shot-end bug (j_6261a858, 12-09, fixed in the engine); coldfusion clip overrun
  (j_111251e5, fixed); inside-the-ranks-usa itr.js syntax error (j_ae60945c); doomsday first pod day, 192 ffmpeg workers
  (j_0e2fe3a3, 11-27, fixed 18e961f podVcpus).

### Examples per cause
| Cause | Job | Date | Style | Error line |
|---|---|---|---|---|
| 1 | j_4999a70795a343b6 | 12-07 | gta | `ls: cannot access 'footage/catalog': No such file or directory` |
| 1 | j_e5e195b367084865 | 12-02 | neo | `ENOENT ... assets/h-traveller1.png.json` |
| 1 | j_399aceeb722e459a | 12-01 | consumer-exposed | `Error: Cannot find module './edit.js'` |
| 2 | j_8aa97246354947d9 | 12-07 | inside-the-ranks-usa | `scene 0 failed 3 times: e (file:///app/renderer/agent/footage.ts:106:24)` |
| 4 | j_cc89db7b64074969 | 12-03 | good-steward | `failed_no_capacity: no pod in 12 attempts` (balance -$0.002) |
| 5 | j_3aa8a41f64fb4125 | 12-07 | inside-the-ranks-usa | `time limit (30 min)` after `Server returned 429 Too Many Requests` (Commons) |
| 7 | j_8366018a5f734b71 | 12-06 | washington-minutes | `Cannot find module '/home/vf/.claude/skills/washington-minutes/engine/lib/gfx/wm'` |
| 8 | j_95efc6623f814e09 | 12-05 | steve-talks-food | `ModuleNotFoundError: No module named 'librosa'` |
| 9 | j_74b10898382d4fb8 | 12-08 | doomsday | compose flash scan (OPS_STATE doom-1207) |
| 10 | j_7ea6edb5dc8746f1 | 12-09 | host | `host stage exited 1 (vcpus 8 ...)` and nothing else |
| 11 | j_b7b03b6f0b5148d2 | 12-02 | fathom | `Unexpected token '<', "<!DOCTYPE "... is not valid JSON` |
| 13 | j_c640c1512d5742dc | 12-01 | critical-latitude | resumableUpload (main.ts:295): Drive storage quota exceeded |
| 14 | j_db667d68927140e6 | 12-06 | washington-minutes | `Error submitting a packet to the muxer: No space left on device` (was hidden in a printed Buffer byte array) |
| 15 | j_da77632479df4422 | 12-09 | doomsday | `budget: $4.7518 > $4.75` |
| 18 | j_b8fb5b4c9217442d | 12-05 | steve-talks-food | `1 returned file(s) could not be uploaded (see log)` |
| 19 | j_75d568d8b96e4201 | 12-06 | the-washington-chronicle | `bash: sheets.sh: No such file or directory` |

## Fixes for the open causes
1. **Hidden footage cause and 3 identical retries (#2, #9, 31 failures).**
   - control-plane/src/mcp.ts `waitJob`: when `job.state === "failed"` and `last_render_error` is set, add
     `out.error_tail = errorLine(tail) + "\n" + tail.slice(-1500)` (import errorLine from agent.ts). Today a failed job
     shows only `error_json`, and the 12-08 OPS note has to say "poll every ~1 min while it retries".
   - control-plane/src/agent.ts `/error`: for a footage job (`plan.scenes[0].props.skill`) whose stage is a style
     render, compare `errorLine(log_tail)` with the previous `last_render_error`. If they are the same, fail now with
     that cause instead of answering `retry`. Keep retries for RenderStalled, pod loss and upload. That saves 2
     renders per deterministic failure (doomsday x5, inside-the-ranks-usa x6 on 12-07).
2. **Skill code via $HOME (#7).** renderer/agent/footage.ts `runCmd`: before spawning, when `m.skill` is set, symlink
   `$HOME/.claude/skills/<m.skill>` to `<dir>/skill` (mkdir -p `$HOME/.claude/skills`; skip if it exists). Also set
   `HOME` explicitly in `env`. In scripts/preflight.mjs `loadTest`, run the LOADER with `HOME` pointed at an empty temp
   dir plus that same symlink, so a require that only works on the Mac fails before upload.
3. **Python deps (#8).** renderer/Dockerfile, the python stage (line ~148): add `pillow opencv-python-headless librosa`
   to the `pip3 install` line, and extend the `python3 -c "import ..."` check with `PIL, cv2, librosa`. Or document
   `uv run --with` in every skill's run.sh, since pip is purged from the image.
4. **No cause in the log (#10, and Buffer dumps in #14).** renderer/agent/footage.ts `runCmd`: when the exit code is
   non-zero, decode Node `Buffer(n) [Uint8Array] [ 91, 97, ... ]` dumps in the tail back to text, and add the last 20
   stderr lines separately. In the skills' run.sh templates (style/example/run.sh), start with
   `set -euo pipefail; trap 'echo "FAILED line $LINENO: $BASH_COMMAND" >&2' ERR`. In the skills' engine/sound.js,
   catch the spawnSync errors and print `e.stderr.toString()`.
5. **Inputs a stage command reads (#1).** scripts/preflight.mjs: (a) for a kie batch (`kie.mjs ... <list>`), check that
   every `ref`/hero `*.png.json` sidecar the list names is shipped or made earlier in the same command; (b) for a
   redirection to `out/x` or `diag/x`, require that the folder exists or is created by an `mkdir -p` that comes first;
   (c) gta: give catalog.py the job-relative path (the `footage/src/footage/src` doubling, j_2be4f786).
6. **TTL on fetch-bound stages (#5, #12).** Skill fetch scripts (vf-source, the-washington-chronicle and
   inside-the-ranks-usa source.py/fetch.py): Commons through the 1920-px thumburl with 429 backoff everywhere (today
   only jobs/huang-twc/retry.py does it), and a per-provider timeout. renderer/agent/footage.ts: report the last output
   line in the TTL message (already in the tail; put it first, as errorLine does).
7. **Budget at preview_ready (#15).** control-plane/src/watchdog.ts (budget block, line ~101): leave out the time a job
   spends in `preview_ready` (or skip the cap while `state = 'preview_ready'`, and release the pod there after N min).
   Owner pref #194 (no stops) also says footage jobs should auto-approve.
8. **R2 return upload (#18).** Commit and deploy the working-tree SLOW_UPLINK change (renderer/agent/footage.ts
   `MIN_UPLINK_BPS`, main.ts `slowUplinkNote`, scripts/vf.mjs rerun on a fresh pod), and pin a new image.
9. **Disk (#14).** renderer/agent/footage.ts `runCmd`: log `df -h` of the work dir in `limits`. Fail early with "disk
   full" if a stage's free space is under 2x the bundle size.
10. **Kie (#11).** Each skill's scripts/kie.mjs: retry a non-JSON (HTML) proxy answer with backoff 3 times before
    `FAIL`, and print the HTTP status.
