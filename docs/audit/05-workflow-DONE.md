# 05 workflow (2-hour schedule) + jobfiles swap: what changed and how it was tested (2026-12-11)

Scope: `~/.claude/skills/vf-workflow` (SKILL.md + new `scripts/`), the jobfiles swap in good-steward / wonny scripts.
Nothing committed (team key); skill files sync by themselves (`vf status` lists the 7 new vf-workflow scripts as pending).
Not touched: vf-source, doomsday/gta/paper-style render code, repo code, jobs/doomsday-1211 (read only, used as fixture).
Backup of the old SKILL.md: `C:\Users\palal\AppData\Local\Temp\claude\s\780181012227\scratchpad\wf\SKILL.pre-05.md`.
Fixtures: same scratchpad, `wf\` (dd = plan test, q = queue/settle/merge test, qa4 = quarters test, w/w2 = waiter tests).

## Part 1: vf-workflow SKILL.md (audit 05 section 4)
- New "2-hour schedule" table: T+ window, who runs it, which model, the budget end and the overrun fallback for each
  stage. Plan 0-12, source + text layer 12-50, assemble 50-56, render 56-78, audit 78-90, fix 90-102,
  final 102-115, slack 5.
- Every fallback keeps quality. An unsourced beat becomes a drawn card within the cap, never a failed clip. Past the
  cap, those beats get more picking time. A stalled render is fixed and resubmitted on RunPod, never rendered at a lower
  resolution.
- "Clock rules":
  - T0 comes from the VO message, and the timer starts with `--at`.
  - `budget.py mark` runs at every stage edge.
  - Background `budget.py alarm` replaces polling.
  - Nobody polls a pod.
  - Watchdog: restart an agent that is silent past its budget + 5 min.
  - Side requests go to another session.
  - Models per role: Opus for the gates, Sonnet for the text layer and card stills, Haiku only for a bare `wait_job`
    loop. Sonnet blind checks only after an A/B.
- Stage 1 is scripted: the planner writes only `beats.spec.tsv` (chapter by chapter), and `plan.py beats` makes
  beats.json plus 8 units. Talking-head clean cut runs off the critical path.
- Stage 2: the sourcing stream's text is kept word for word. Only the references are aligned (range -> unit,
  `<range>.tsv` -> `units/u<k>.tsv`, merge now inside assemble). New subsection "unit queue and deadline": 8 units,
  4 agents, a fresh agent per unit, `units.py done` as the gate, `settle` at T+50, a +10 min round past the cap.
- New "Text layer" runs in parallel from T+12: `text.json`, card stills checked against pref #92, copy for the
  deadline cards.
- Stage 3 runs `assemble.py`, then the style's `scripts/build_job.py` template if one exists, else one assemble agent
  working from three files.
- Stage 4:
  - `wait_job.mjs` runs in the background.
  - `quarters.py` runs the moment the preview lands. Intended black (cards, fx devices) is filtered out.
  - 4 quarter agents run at once.
  - One fix agent per failing quarter.
  - A shot that fails its 2nd fix becomes a card within the cap.
  - ONE approve, then the final waiter.
- Orchestrator order, the brief template with a budget clock time, and "continue" reads `units.py status` +
  `budget.py status`. HANDOFF format unchanged.

## Part 1: new scripts (`~/.claude/skills/vf-workflow/scripts/`, usage in each header)
| script | replaces | what it does |
|---|---|---|
| `plan.py beats` / `units` | the planner agent's mkbeats.py | spec TSV (header-mapped columns, `# chapter:` marks) + words.json -> beats.json (start/end + t0/t1, text/line, shot/show, query, say, range); 8 equal-runtime units cut at chapter starts; `units/u<k>.tsv` in source.py batch format; beats over the style's `max_beat_s` stop the plan; other beats.json keys (inserts, marks) kept |
| `units.py` | fixed 4 ranges + hand fallbacks | queue (mkdir lock): init / next / done (ranges.py check + "no entry" gate) / release / status; `settle` = deadline fallback: blocked beats -> drawn cards (`"deadline": true`), shortest runs first, consecutive beats one card, joins an adjacent card, whole-video cap; past the cap -> `units/extend.json` + exit 2; ledger claims released; old footage.source kept as `.pre-settle-<t>.json` |
| `budget.py` | the misplaced timer anchor, agent polling | `t0` finds the owner's VO/take message (file, upload path, Drive/Dropbox/WeTransfer link) in the session transcript -> stages.json + ISO time for `vf timer start --at`; `mark`, `status` (OVER + fallback), `alarm` (sleeps to the deadline, run in background) |
| `assemble.py` | parts of the build agent | units done/settled, `ranges.py merge`, whole-video card cap (style/plan.json -> source.json -> 10 %, also for styles with no cap), every card has copy in text.json, `stills_checked`, then `<skill>/scripts/build_job.py` if present |
| `wait_job.mjs` | stage-4 agents polling wait_job | MCP `wait_job` over HTTP with the `vfk_` key; saves qa/preview.mp4, qa/checks.json, qa/wait-<until>.json; exits on failure (cause), stall (10 min no progress) or max time |
| `quarters.py` | stage-4 agents splitting and extracting stills by hand | quarters cut on shot edges; one 3-frame still per shot + one per `look` item, parallel ffmpeg; black on cards / fx devices -> `intended`; writes qa/audit/quarters.json |
| `common.py` | - | jobfiles import from vf-source, lock, BUDGET table, style policy, opts |

## Part 1 tests (local, no credits; one read-only MCP call)
- **plan.py beats** on doomsday-1211's `beats.spec.tsv` + words (copy):
  - 298 beats; start/end and text are identical to the agent-made beats.json (0 diffs in times, 0 in text). The
    header with the extra `chunk` column was mapped.
  - 8 units of 167-173 s each.
  - `plan.py units --units 4` gives 337-342 s units.
- **units.py** on a copy of doomsday-1211's 4 ranges (absolute clip paths, real verdicts, scans and ledger; all 4
  ranges pass `ranges.py check` as is):
  - init / next ×2 / done 1 works. `done 2` with 3 entries removed is refused ("no entry for 3 beats"). Before this
    fix, ranges.py check passed it.
  - **settle** with a 25 % cap and a failing verdict added for b149: b149 becomes a card, b080+b081 become one card,
    b090 becomes a card. Cards go from 293.2 to 317.8 s. All units end done, and `ranges.py merge` reports merge OK.
  - settle with a 10 % cap: nothing is carded (the video is already at 21.5 %). 4 beats go to extend.json, exit 2,
    and `extend` prints the picker commands.
- **assemble.py**:
  - Stops on units still open.
  - With a 10 % cap: BLOCKER cards 23.3 % over the cap, which ranges.py merge alone passes for doomsday.
  - text.json missing: BLOCKER.
  - With a 25 % cap and text.json: OK, then reports "no build template".
- **budget.py t0**:
  - On the doomsday-1211 session transcript it finds the Drive-link message at 11:18:05 IST. That matches audit 05's
    VO time; the timer had 11:05.
  - `mark` / `status` show OVER with the fallback.
  - An `alarm` due in 1 s fires and prints the fallback.
- **wait_job.mjs**:
  - Live: a read-only call on the old done job j_60e660d0ac1947b0, `--until done`. Exit 0 with the Drive link,
    3.9 GPU-min, $0.0385, so MCP over HTTP with the key works.
  - The preview path ran against a local mock MCP server (SSE answers, rendering 30 % -> 60 % -> preview_ready).
    preview.mp4 and checks.json were saved, exit 0.
  - Not yet run on a real preview_ready job.
- **quarters.py** on doomsday-1211's preview + its audit shots.json + checks.json:
  - Quarter cuts land at 342.42 / 685.57 / 1023.41 s, the same as the stage-4 agent's.
  - 364 stills in 71 s on this machine.
  - 37 of 100 black runs are intended (34 on cards, 3 on glitch/leak shots). 63 black runs and 11 flashes are left
    as `look` items with stills.
  - Spot-checked still s040 = b041 "Steve wakes in Times Square" (right shot).

## Part 2: jobfiles swap in the style scripts (subagent; pre-swap copies in `scratchpad\fix2\<skill>-<name>.pre-jobfiles`)
| File | Swapped to jobfiles | Wrapper kept, and why |
|---|---|---|
| `good-steward/scripts/accuracy.py`, `wonny/scripts/accuracy.py` | `load_beats` -> `JF.load_beats`; `local` -> `JF.resolve`; `source_key` -> `JF.source_key`; `load_footage`/`norm_footage` -> `JF.norm_entry`; `load_verdicts` -> `JF.load_verdicts` | `load_beats`: a missing beats file still stops the script (jobfiles gives []). `local`: a cwd try and the cut at /assets/ for relative paths with another folder in front. `source_key`: `source_id`, /embed/ and `v=` after other params, AI stills keyed, provider kept, tuple return. `norm_footage`: file via `local()`, in-point/length/id from the sidecar, non-numeric fields skipped. jobfiles comes from the vf-source tree the existing source.py shim already finds (clear `--with` error if absent) |
| `wonny/scripts/merge.py` | `load_beats`, `local` -> `JF.resolve`, `rel` -> `JF.rel` | missing-beats guard; relative-prefix cut; new `_jobfiles()` finder (VF_SOURCE_DIR, VF_BUNDLE/with/vf-source, sibling, ~/.claude/skills) |
| `good-steward/scripts/bundle.sh`, `wonny/scripts/bundle.sh` (footage block) | `local` -> `JF.resolve` | bash finder passes `$VFS` to the heredoc; wonny ships `jobfiles.mjs` to `$B/with/vf-source/scripts/` for edit.js/cues.js on the pod |
| `wonny/style/example/edit.js`, `cues.js` | `readBeats` -> `JF.loadBeats`, `local` -> `JF.resolvePath` | missing-beats throw, relative-prefix rule; `require()` of the ESM file (Node >= 22.12; pod image 22.20); `^const E = ` untouched (bundle sed rewrite still matches one line) |
| `wonny/SKILL.md` step 6 + cues.js error text | the documented `vf stage ... --only cues.js,...` sound command adds `--with ~/.claude/skills/vf-source=vf-source` | (it did not ship vf-source before) |
- Tests (`bash fix2/run.sh pre|post` + diff), on the 04 fixtures:
  - accuracy `check`, both styles × both beats shapes × footage / overlap / manual; plus no-scan, list-shaped
    verdicts, `blind`.
  - merge.py.
  - The example edit.js/cues.js, merged and raw, plus the stage-sound layout.
  - Both bundle.sh footage blocks.
  - **Every output identical** apart from the out-dir paths, the extra `$VFS` heredoc argument, the cues error now
    naming `--with`, and a line number. Footage.json files and blind JPGs are byte-identical.
  - Edge scripts (`fix2/edge/edge.py`, `edge.js`): 12+9 `local` cases, source-key grouping over 22 entries,
    9 footage entries, verdicts, beats shapes. Same results except the broader rules listed below.
  - `bash -n`, `node --check`, py_compile all pass. `vf-source/tests/test_sourcing.py` passes 22/22.
- Intentional differences (jobfiles is the broader rule):
  - `"PASS"` / `"Pass "` verdicts now count as pass.
  - Foreign paths are now also remapped at `ai/ cands/ qa/ voice/ host/ audio/ range-`.
  - A missing beats.json gives a one-line error instead of a traceback, and a BOM'd beats.json now reads.
  - Entries without `provider` ignore `cid` in the source key. They were already blocked.
- Not swapped:
  - merge.py's `src_start`/`dur` fill and the bundle blocks' `rj` and card skip: `norm_entry` would change the JSON
    written.
  - accuracy's `rj`: jobfiles reads broken JSON as `{}`.
  - edit.js/cues.js footage reads: `loadFootage` rewrites fields.

## For the repo stream (scripts/vf.mjs and others: NOT edited here)
1. **Timer start problem**: `requestTime()` in `scripts/vf.mjs` uses the session's first owner message since the last
   timer start, not the message carrying the VO/take. That made it 13-15 min early on doomsday-1211 (11:05 vs 11:18).
   - Fix: anchor on the latest owner message with an audio/video file, upload path or Drive/Dropbox/WeTransfer link.
     Same test as `budget.py` `MEDIA`.
   - Until then the skill passes `--at $(budget.py t0 <job>)`.
2. `vf wait <job_id> --until preview|done --get`: `wait_job.mjs` needs a `vfk_` key. GitHub-signed-in machines (the
   owner's Mac) fall back to a Haiku waiter. A `/sync/` job-status route, or the vf.mjs command, would remove that.
3. `vf timer mark <job> <stage>` server-side, so stage times show on the timers page (now local `stages.json` only).
4. Per-quarter partial previews (footage.ts + wait_job), so the audit can start before the whole preview is ready.
5. One warm bench per unit or agent (control-plane stage.ts idleBenches). GFD_JOB passed into `vf stage` env.

## Open (owner / other streams)
- Doomsday card cap: the skill defaults every style to 10 % (pref #143). `assemble.py` blocks doomsday at 10 % unless
  `doomsday/style/plan.json` sets `caps.drawn`. Doomsday max beat 6 s vs #147 also goes in that file (`max_beat_s`).
  Both are owner decisions, so the file was not created.
- Per-style build templates (`<skill>/scripts/build_job.py` reading text.json) do not exist yet. Stage 3 stays one
  agent until each style gets one (doomsday's build is with the render stream).
- Sonnet blind checks: the 50-beat A/B calibration against Opus has not been run.
- `wait_job.mjs` on a real preview_ready job; the first video on this schedule should record `budget.py status`
  in OPS_STATE.
