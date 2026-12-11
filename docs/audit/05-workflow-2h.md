# Audit 05: workflow timeline vs the 2-hour target (pref #201)

Read-only audit, 2026-12-11. Sources: the doomsday-1211 session transcript and its 36 subagent transcripts
(`~/.claude/projects/E--video-factory/40b120d6-.../subagents/*.jsonl`, UTC timestamps converted to IST), file times in
`jobs/doomsday-1211`, `vf timers --days 14`, docs/OPS_STATE.md ("2026-12-09 Speed audit", "Full-video timing test"),
docs/llm-handoff/10-RECENT-IMPROVEMENTS.md (wv-1210 pod benchmark), ~/.claude/skills/vf-workflow, vf-source and the
style SKILL.md files.

## 1. Measured stage times

### doomsday-1211 (22:39 VO, 298 beats, no host), exact times (IST)
| Step | From - to | Min | What took the time |
|---|---|---|---|
| Timer start to VO | 11:05:28 - 11:18:05 | 12.6 | The session's first message was unrelated (pod fixes). The timer reads the session's first message, so the measured time starts 13-15 min early |
| VO to "Start" | 11:18:05 - 11:20:26 | 2.4 | The owner asked about the sourcing rules |
| 1 plan | 11:20:42 - 11:33:05 | 12.4 | Pod: clean plan 38 s plus cut and voice 125 s (both on a warm 4090 bench). The rest was one Opus agent planning 298 beats (mkbeats.py at 11:32) |
| 2 source, 4 ranges | 11:33:39 - 13:08:21 | 94.7 | R1 73 min, R3 70 min, R4 84 min. R2 crashed on the `beats_of()` format bug (blocked 11:33-12:20), then was re-picked by 2 agents (12:30-13:08). First-pass blind pass rates: R2 12/68 (18 %), R3 25/71 (35 %), R4 24/83 (29 %). R3's first pod stage alone took 1,580 s |
| 2 merge + fixes | 13:08:24 - 13:14:50 | 6.4 | `ranges.py merge` (script, seconds), then a 6-repeat fix agent (4 min) and a b251 fix agent (2 min) |
| 3 build | 13:15:00 - 13:23:40 | 8.7 | The agent wrote a 16 KB job-specific build_edit.py, ran preflight and an upload of 20 files/3.7 MB, then submitted |
| Render to preview | 13:23:40 - 14:34:10 | 70.5 | Pod only. The footage job reports 0 %. The first stage-4 agent polled `wait_job` about 45 times and died at 13:54 without a report. Nothing ran until the owner typed "continue" at 14:09; the restarted agent polled again and got the preview at 14:34:10. The main chat said "about 14:13", which the agent log contradicts |
| 4 audit (4 quarters) | 14:35:17 - 14:46:46 | 11.5 | Q1 5.3, Q2 6.5, Q4 8.3, Q3 11.1 min |
| 4 fix, approve, final | 14:47 - ... | running | Still running at 14:49 (3 h 44 min on the timer) |

Split from "Start" to the preview: **agent time ~134 min (64 %), pod wait ~71 min (34 %), idle ~3 min**. All sourcing
was agent time with pod stages nested inside it. The render was pure pod time.

### Every timed video with stage data
| Video (style) | Plan | Source (incl. merge) | Build | Render to preview | QA/fix/final | Total |
|---|---|---|---|---|---|---|
| gs-amazon-1209 (good-steward, 30:14 talking-head take) | 35 | 93 (31 ranges + 62 merge/caps/blind) | 32 | inside QA | 52 (incl. render, 3 failed renders, 7-shot fix) | **3 h 36 min** |
| doomsday-1211 (doomsday, 22:39 VO) | 12.4 | 101 | 8.7 | 70.5 | 11.5 + running | **>= 3 h 44 min, unfinished** |
| wv-1210 (wendover, 27:50 take, pod steps only, no agent stages) | ingest 6.7 + clean plan 3.5 + cut/voice 24.8 | - | sound 6.4 | final 26.5 (pure render 11.2) | - | 67.9 pod-min |
| Render-only data points | | | | johnson-boo 19.5 min video: 9.0 (CPU) / 10.1 (4090); doom-heroes 17 min: ~40; doom-1207 14 min (host): 11.4 GPU-min | | |

| Stage | Median (n) | Worst |
|---|---|---|
| 1 plan | 24 min (2) | 35 (gs-amazon: Drive->Mac hop, failed cut; fixed since) |
| 2 source + merge | 97 min (2) | 101 (doomsday-1211) |
| 3 build | 20 min (2) | 32 (gs-amazon) |
| render to preview | 33 min (4: 9, 26.5, 40, 70.5) | 70.5 (doomsday-1211) |
| 4 audit + fix + final | 52 min (1 complete) | unfinished |
| whole video | 3 h 36 min (1 complete) | >= 3 h 44 min |

Other `vf timers` rows have no stage data. Their totals are lower bounds measured from the first work, not from the
request: wonny 1 h 20, gs 1 h 15, doomsday 1 h 49 / 1 h 57 / 5 h 06, steve-talks-food 2 h 54, meidastouch 3 h 15,
washington-minutes 10 h 49, inside-the-ranks 11 h 26. The median of the 9 rows over 20 min is 2 h 54. Several of these
include overnight waits from before pref #194. **No video has met 2 h from the request yet.**
The 2-video medians are weak; section 5 makes every future video record its own stage marks.

### Claude usage (doomsday-1211, every model call is Opus 5.5)
- **36 subagents, 3,046 model calls, ~486 M input tokens processed (almost all cache reads), 2.34 M output.**
  Main chat: 232 calls, context peaked at 291 k, because the owner's side requests (pod fixes, "implement these fixes")
  ran in the video's chat.
- Range agents: peak context 277 k / 365 k / 324 k / 371 k (R1-R4) and 279 k / 294 k (R2 re-picks); 190-290 calls and
  113-236 k output tokens each. That fits the ~200-330 k per range agent seen in the session.
- 12 blind-check agents (1-6 min each, peak 71-282 k), 5 in-point finders, 2 retry pickers, 3 fix agents, 1 build,
  2 stage-4, 4 audit.
- The stage-4 agents made about 80 `wait_job` calls with 100-190 k context each. That is pure token burn while the pod
  renders, and one of those agents died silently.

## 2. Critical path (doomsday-1211)
VO -> plan (12) -> **R2 crash + re-pick (95, the slowest range; R1/R3 sat finished for 22-25 min)** -> merge fix (6) ->
build (9) -> **render (71)** -> audit (12) -> fix + final.
Sourcing and the render together are 166 of the ~210 min. Neither one can fit in 2 h as the workflow stands today.

## 3. Rules and habits that cost time without protecting quality
1. **Hard stage barriers.** Build starts only after all 4 ranges and the merge are done. Its creative layer (cards
   text, tags, pops, chapter cards, graphics, film inserts, music cues) depends only on the transcript, so it could run
   from T+10 in parallel with sourcing. Only the final assembly needs footage.json.
2. **The slowest-range barrier.** Fixed ranges of 68-83 beats finish 25 min apart, and the merge waits for the last one.
   A work queue of 8 half-ranges pulled by 4 agents (work stealing) evens this out. Smaller units also hold
   context near 150 k instead of 370 k.
3. **No timebox on a range.** "One retry, then fallback" is right, but nothing enforces a deadline. R4 ran 84 min,
   and 3-4 stage -> blind -> check rounds ran per range. Apply the fallbacks with a script at a fixed minute.
4. **Picking accuracy is the real bottleneck.** 65-82 % of first picks failed the blind check, so most of stage 2
   is the retry loop. Ranges competed for the same official uploads: R2 had 20 claims refused by the shared ledger and
   picked again. Range 3 reported `source.py batch` gave "0 usable picks". A **global source pool**, searched once
   per video with captions fetched once and beats assigned across ranges, removes the race and the refusals.
5. **Doomsday beats longer than 6 s.** source.py caps standard-licence excerpts at 6 s, so 19+ beats per range got a
   6 s clip and the edit had to hold or slow it. Result: 55 held stills (192 s) and 75 slowed clips, more for the
   audit to look at. Pref #164 says doomsday keeps its own rule (#147). Either plan doomsday beats at 6 s or less at
   stage 1 (the owner proposed this at 12:16) or lift the cap for doomsday. Either is an owner decision.
6. **A fresh blind agent per round.** 12 spawns each re-read VERIFY.md and the sheets. Keep blindness (it never
   picked) but keep one checker per range alive and feed it batches through SendMessage, or check by batch as picks land.
7. **The audit waits for the whole preview, the preview waits for the whole merge, and agents poll.** Opus agents ran
   `wait_job` loops for 50 min, and one died silently, which cost the 13:54-14:09 gap. Waiting should be a background
   script (`vf wait ... --get qa/preview.mp4`) that wakes the orchestrator. Audit quarters should start when their
   chunks are rendered.
8. **The doomsday render path takes 70 min for 22:46.** Canvas skills render 19.5 min in 9 min, and doom-heroes took ~40 min
   for 17 min. The doomsday render is ~3-7x slower than other skills and is the second-largest block. Audit 04
   (render path) should profile `doomsday/scripts/render_edit.py` on the pod: per-shot ffmpeg, workers =
   `VF_THREADS`, slowed and held shots, inserts.
9. **Tool friction cost ~50 min of R2 plus several agent detours.** `beats_of()` could not read the planner's
   beats.json (fixed in-run at 12:25). `ranges.py check` only works with cwd = the job folder. `ranges.py stage` fetched
   on the Mac by default (pref #124; R3 had to use a wrapper). A shared warm bench overwrote R4's clips at 12:38, and
   they were re-fetched. `fetch_rows` skips existing files, so each retry had to delete clips by hand.
10. **No card cap for doomsday.** `style/source.json` has no `ranges.caps.drawn`, so `check` passed R4 with 199 s
    of cards (52 %). The whole video has ~293 s of cards (21.6 %) against pref #143's 10 %. This fallback hid the time
    problem by lowering quality. The 2-hour plan must not depend on it.
11. **Side work in the video's chat.** From 12:16 to 12:25 the orchestrator implemented fixes the owner asked for and
    answered status questions. Its context grew to 291 k. Side requests should go to another session
    (hand_off_to_session).
12. **The timer starts at the session's first message, not the voiceover** (+13-15 min here). This does not cost
    production time, but it makes the measurement wrong (pref #193 asks for exact times).
13. **Build writes a new per-job script.** build_edit.py (16 KB) was written from scratch by an agent. It should be
    a per-style template in the skill that reads footage.json + beats.json + a `text.json` the agent writes.

## 4. Proposed 2-hour schedule (every style)
T0 = the owner's VO or take arrives. Times are wall minutes. Scripts are `vf`/skill commands, not agents.

| T+ | Critical path | In parallel | Runs as / model |
|---|---|---|---|
| 0-2 | job folder, `vf timer start` (anchored on the VO message), `vf ingest` | - | orchestrator (Opus) |
| 2-8 | **plan**: pod voice timing / `vf stage clean --plan-only` (1-2 min pod), then `vf plan beats --style <id>` (script: phrase split, max beat length from style, e.g. doomsday 6 s, 8 work units) | talking head: clean cut runs in the background to ~T+35 (off the critical path; host.mp4 kept in storage) | script + pod; no agent |
| 8-13 | **global pool**: `source.py pool <job>` searches each chapter once, fetches captions once and auto-assigns caption-matched picks across all beats within the repeat limit -> gets.tsv per unit; `ranges.py stage --no-wait` starts at once | Blender / Kie hero stills (atrium, neo, fathom, AI-still styles) start as their own pod jobs from the plan | script + pod |
| 10-45 | - | **text layer**: one agent writes `text.json` (cards within 10 %, tags, pops, chapter cards, graphics, inserts, music cues) and renders every card to a still for the pref #92 check now | Sonnet (template edits; Opus for styles with heavy board/graphics design) |
| 13-45 | **source**: 4 agents pull 8 units from a queue. Each picks only the beats the pool left open, writes in batches of ~15, stages each batch at once (own warm bench per agent) | blind checker per agent, kept alive and fed by batch; scan + check by script after each batch | pickers Opus; blind checker Opus (Sonnet only after a 50-beat A/B calibration against Opus verdicts) |
| 45-48 | **deadline**: `ranges.py settle` (script) applies the printed fallback to every open beat within the caps (drawn 10 % for every style) | - | script |
| 48-52 | `ranges.py merge`, cross-range repeat fix (script picks the next pool alternate; an agent only if none), style build template assembles edit from footage.json + text.json, preflight, submit (assets already uploaded per unit) | - | scripts |
| 52-74 | **render to preview**, target <= 22 min for a 25-min video (canvas skills already ~9-11 min; doomsday must come down from 70) | `vf wait --until preview --get` in the background; no agent alive | pod + script |
| 60-82 | **audit** per quarter as its chunks land (stills by script, `audit_stills.py` for every style), 4 agents | host scan (talking head) | Opus x4 (accuracy gate, pref #145) |
| 82-94 | fixes (one agent per quarter with fails, parallel), resubmit the same bundle (chunk cache re-renders only changed chunks, ~5 min), re-audit only the fixed shots | - | Opus fix agents |
| 94-108 | `approve` -> final 1080p -> `vf deliver` (download to ~/Downloads, pref #12, timer finish) | - | script |
| 108-120 | **slack** for one pod failure or retry (`failed_no_capacity` was 18 of 177 failed jobs) | | |

Per-style notes: footage styles (doomsday, good-steward, coldfusion, wendover, itr, wonny, meidastouch, gta...) follow
the table as written. Drawn/AI styles (oversimplified, agent-flappy, born-in-lore, paper-style, fathom, atrium, neo...)
replace the "pool" step with the Kie/Blender batch started at T+8, and their sourcing units are still lists. Talking-head
styles add `host.py compose` (parallel chunks, ~2 min) inside the render. Use the wv-1210 pod numbers: ingest 6.7,
clean plan 3.5, and cut+voice 24.8 must stay off the critical path.

Token effect: with 8 smaller units and no polling agents, the peak context per agent is ~150 k instead of 280-370 k.
Total input should drop by roughly half from ~486 M. This is an estimate.

## 5. Changes needed (files)
- `~/.claude/skills/vf-workflow/SKILL.md`: the schedule above. Streaming stages (text layer parallel to sourcing),
  unit queue + deadline, no agent waits on pods (background `vf wait`), a watchdog (a subagent without a report within
  N min gets restarted by the orchestrator), side requests go to a new session, a model per subagent, `vf timer mark`
  at each stage.
- `~/.claude/skills/vf-source/scripts/ranges.py`: `settle` (deadline fallbacks), paths resolved against the job (any
  cwd), pod-side fetch as the default (no Mac download), retries replace existing clips, default `caps.drawn` 0.10 in
  `pol()`, unit queue (`ranges.py next <job>`).
- `~/.claude/skills/vf-source/scripts/source.py`: a `pool` mode (one search plus captions per chapter, global
  assignment within `repeat_limit`), and the batch auto-pick quality range 3 reported (0 usable picks).
- `~/.claude/skills/doomsday/style/source.json`: `ranges.caps.drawn: 0.10`, max beat seconds for the planner.
  `doomsday/scripts/build_edit.py` as a template (from jobs/doomsday-1211/build_edit.py) reading `text.json`.
  `doomsday/scripts/render_edit.py`: profile and fix the 70-min render (see audit 04).
- Every style skill: `style/plan.json` (max beat s, card cap) and a build template that reads `text.json`, so stage 3
  becomes a script.
- `scripts/vf.mjs`: `plan beats`, `wait --until preview --get`, `deliver`, `timer mark <job> <stage>`, and `timer start`
  anchored on the message that carries the VO/take.
- `control-plane/src/stage.ts` (idleBenches): one warm bench per unit/agent, never shared mid-stage (the R4
  overwrite). `renderer/agent/footage.ts` + control plane `wait_job`: per-quarter partial previews so the audit can start
  early.
- `scripts/audit_stills.py` (generalise good-steward's `accuracy.py render` to every style's edit format).
- docs/OPS_STATE.md: record doomsday-1211's final stage times once it finishes.

## 6. Risks
- **Quality versus deadline:** a hard deadline plus fallbacks raises card and hold share unless first-pick accuracy
  rises (the pool, beats of 6 s or less). The 10 % card cap must block, and a range that is over the cap at the
  deadline gets more picking time, not more cards (pref #143, #145).
- **Model changes:** Sonnet for blind checks or audit could pass wrong shots. Switch only after a calibrated A/B, and
  keep Opus for the gates by default.
- **Chunk cache:** doomsday film inserts shift every later timestamp, so per-range pre-renders become useless unless
  inserts are decided at plan time.
- **GrowFaceless:** the 20-job account limit means more agents only queue. Its balance was $0 on 2026-12-10, which makes
  sourcing fall back to yt-dlp and breaks the plan.
- **The render path:** doomsday at 70 min makes 2 h impossible for that style until audit 04's fix lands. The plan
  assumes a preview within <= 22 min.
- **Pod failures:** pod capacity or upload failures (warm-bench uploads at 9-15 min, open issue 1) use up the 12 min of slack.
- **Silent subagent death and owner interjections:** both caused unplanned gaps today. They need the watchdog and the
  separate-session rule.
