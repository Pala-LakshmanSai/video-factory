# Audit 02: stage 2 (footage sourcing), 2026-12-11

Read-only audit. Case study: `jobs/doomsday-1211` (22:46 video, 298 beats, 4 ranges). Code read:
`~/.claude/skills/vf-source` (SKILL.md, GFD.md, limits.json, scripts/source.py, ranges.py, blind.py, gfd.mjs, find.py,
scout.mjs), `vf-workflow/SKILL.md`, every `style/source.json`, the sourcing banners of the style SKILL.md files, owner
prefs. Also `renderer/agent/main.ts` (warm-pod stage runner), because the overwrite happened there. Nothing was changed.

## Summary

- Stage 2 took **102.7 min** (11:32:03 beats written -> 13:14:46 footage.json merged). The target is 35 min.
  Ranges finished at 71, 75, 96 and 99 min. The two slowest were slowed by tool bugs (beats_of crash, pod overwrite).
- `source.py batch` picked **0 of 298 beats**. Every GrowFaceless search either timed out or was cut off by the
  60 s provider timeout (281 timeout lines). Only 9 beats had caption words anyway, so batch could not have picked more than 9.
- The first blind check passed **79 of 259 judged picks (31 %)**: range 1 19/38, range 2 12/68, range 3 24/70, range 4 24/83.
  The failures named in the issues text, counted per keyword (one beat can name several):
  | cut in the shot | wrong content | watermark/logo | blur | fan-made/AI | subtitles |
  |---|---|---|---|---|---|
  | 107 | 49 | 51 | 31 | 8 | 7 |

  Every one of these, except wrong content, can be detected by a machine before an agent looks.
- Result: 193 clips, **66 drawn cards (22 % of beats; 52 % of range 4's runtime)** and 39 "extend a neighbour"
  fallbacks. Nothing blocked this: doomsday has no card cap (bug C3 below).

---

## 1. Bugs and conflicts

### A. Code bugs (file:line, what breaks, which styles)

| # | Where | What breaks | Styles |
|---|---|---|---|
| A1 | `source.py:1212` `PROVIDER_TIMEOUT = 60` vs `source.py:362/554` `gfd('search', ..., timeout=180)` | The batch drops the youtube provider after 60 s. GrowFaceless search takes 25-31 s when quiet and more than 180 s under load, so every search was lost. 4 ranges x `par` 6 (`gfd_slots()//3`) x 2 passes (CC + any) = 48 searches at once. Searches have no machine-wide slot limit; only clips do (`gfd.mjs` slot files). This is why batch picked 0/298. | every style that uses batch |
| A2 | `source.py:579-583` `youtube()`: `passes = [True, False]` unless `cc_only` | Every search runs twice (a CC pass and an any pass). Pref #203 means CC no longer buys anything: `_standard()` treats CC like standard (`source.py:1056`). This doubles the GrowFaceless search load for nothing. | all `cc_first_then_any` styles (14) |
| A3 | `source.py:1295-1297` batch stock fallback | When youtube returns nothing (here: because of the timeout), batch searches Pexels/Pixabay for named MCU beats. Doomsday's `providers_default` is youtube only, and #197 says never for named subjects. It used 41 stock searches and filled the look sheets with irrelevant tiles. Batch ignores `providers_default` for the stock step. | doomsday, wonny, any youtube-only style |
| A4 | `source.py:1050-1056` `_standard()`: `c.get('pd')` is never set anywhere | Nothing ever counts as public domain, so every YouTube clip is capped at `std_max_s` (6 s). This includes White House, House and DoD uploads. englishman-in-new-york's 15-30 s PD soundbites (#179) are impossible. Its `max_s` is also 6.0. | englishman-in-new-york, wendover, inside-the-ranks-usa, the-ruling-room, washington-minutes |
| A5 | `source.py:1069` std cap + `doomsday/style/source.json` (no `std_max_s`) | Doomsday inherits the default `std_max_s` 6 although #147 exempts it from #164. The logs show 69 of 298 beats over 6 s. Range 4 stage 1 alone refused about 20 picks ("got 8.2 s"). The ranges then capped clips at 6 s, so the edit holds or slows 55 clips (192 s of held stills, HANDOFF.md). | doomsday |
| A6 | `source.py:1063-1064` `min_s` 1 | Beats under 1 s are refused (b222 0.8 s, b255 0.7 s). Neither the planner nor batch pads them to 1 s. | every style |
| A7 | `source.py:1090` `ss = start - max(0, start-1)` | `get` assumes the fetched section starts exactly 1 s before `start`. GrowFaceless and yt-dlp `--download-sections` may snap to a keyframe or return a different head. Nothing checks this (the fetched duration is never compared to the asked section), so the in-point can drift by frames. Range 4 noted that "the evidence frames start a few frames earlier than the clip" and that the blind checker found cuts the scan did not. | every style |
| A8 | `source.py:908` `scenes(thr=0.3)` | A plain scene-score threshold of 0.3 misses wide-to-medium cuts in the same scene and dissolves. Range 2: the scan said 1 shot, the blind sheet showed a cut (b084). Over the job, blind found 107 "cut" failures. | every style; worst for trailers and news |
| A9 | `ranges.py:207-220` `fetch_rows.need()` | Skips any beat whose `assets/foot/<beat>.mp4` exists. A retry with a new pick in gets.tsv keeps the OLD clip, so agents had to delete files by hand (range 4 problem 4). Same on the pod (`where='pod'` never refetches). Also, a beat that changes from image to video (`.jpg` -> `.mp4`) leaves both files. | every style |
| A10 | `ranges.py:284` `stage()` calls `fetch_rows(...)` on the Mac before the pod | Conflicts with pref #124/#112 and with vf-workflow Stage 2 step 1 ("nothing downloads on the Mac"). The comment at `ranges.py:209/249` says "pods get 360p", but GrowFaceless serves 1080p to pods: range 3 downloaded all of its clips on RunPod at 1080p through a wrapper. | every style |
| A11 | `renderer/agent/main.ts:292-301` (warm stage) + `ranges.py:306` `--get qa/range-k,assets/foot` | All ranges of a job share ONE warm pod folder per job, and each range returns the whole `assets/foot`. After a task, only files that uploaded fine are deleted (`files.delete(p)` on failed uploads happens before the `rm` loop). Files from a failed task are not deleted either (`files.clear()` in catch). A later stage of ANY range then returns those stale clips and overwrites newer Mac copies: range 4 at ~12:38 lost about 38 clips (redo.txt) and spent ~15 min refetching. | every style using ranges |
| A12 | `ranges.py:133-144` `beats_of` (fixed today) | Crashed on the planner's dict-shaped beats.json. Range 2 was blocked from 12:13 to 12:29 and ranges 3 and 4 ran through scratchpad wrappers, because the edit to the synced skill was refused by the permission classifier. The fix exists now, but there is no test: the planner and ranges.py have no shared schema. | every style |
| A13 | `blind.py:109-118` `local()` and `ranges.py:348` | A relative `assets/foot/x.mp4` is resolved against the cwd, not the job folder (it searches for `'/assets/'` with a leading slash). `ranges.py check jobs/x 1` run from the repo root reports every file missing; every range found this and worked around it. | every style |
| A14 | `ranges.py:105-128` ledger | There is no `release` command (holders() supports `key: null`, but nothing writes it). Fallback beats (`none`/`extend`) keep their failed sources' claims, which still count toward `repeat_limit`. Ranges 1 and 4 both noted stale claims; range 2 had 20 claims refused partly because of them. | every style |
| A15 | `ranges.py:364` `montage: true` bypass | Any entry marked `montage: true` skips the cut gate. Range 3 marked every entry, range 1 marked 22. The gate is effectively off for trailers. | every style |
| A16 | `ranges.py:345` skips `fallback` entries | An "extend bNNN" fallback is never checked to see whether the neighbour's clip is long enough to cover both beats. With the 6 s cap (A5), a 6 s clip "extended" over 3 beats (b190-b192) is held or slowed. | every style |
| A17 | `ranges.py:238` and `source.py` batch `par` | Each range uses `max(2, slots//3)` = 6 threads. 4 ranges = 24 workers against 20 GrowFaceless slots, plus searches with no limit. `fetch_rows` calls `get()` once per clip, so `--merge-gap` never merges clips of the same trailer (doomsday took about 3 beats per source = merge candidates). | every style |
| A18 | `blind.py:140` sheet times `0.15, d/2, d-0.15` | Three frames cannot show a cut between them, and a subtitle or logo that appears for 1 s is missed. The blind agent reports "cut" only when frames differ, which is a matter of chance. | every style |
| A19 | `blind.py:40, 150` `open(..., 'w')` with no encoding | On Windows (this machine, cp1252), a beat line with non-Latin text (wonny Chinese, accented names) crashes VERIFY.md and the caption plates. Pods are fine. | wonny and others on Windows |
| A20 | `scripts/vf.mjs` stageCmd: `skill === "doomsday" ? "gta" : skill` | The default `--skill-dir` for doomsday is the gta skill. ranges.py passes `--skill-dir` so it works, but any `vf stage --skill doomsday` without it bundles gta's style/source.json (no doomsday policy). | doomsday |

### B. Policy and doc conflicts

| # | Conflict | Effect |
|---|---|---|
| B1 | `doomsday/SKILL.md:17-25` keeps the #94 "BLOCKER: never film/trailer footage" banner next to the #147 exemption (line 15). CLAUDE.md "Copyright" also lists #94 with no doomsday exception. | Agents hesitate or pick "safe" re-uploads. The blind prompt fails logos anyway. |
| B2 | `doomsday/SKILL.md` step 3 (download whole official trailers, `catalog.py` shot catalogue at 0.25, pick inside one shot) vs vf-source range protocol (search -> 6 s excerpts -> blind). | The old step 3 gives single-shot, watermark-free picks by construction and is what doomsday needs (see change 1). The new protocol replaced it and lost those properties. |
| B3 | `ranges.repeat_limit` 3 (default) vs doomsday, where 298 beats draw on ~30 official uploads | The limit forced re-uploads. Range 2 had 20 claims refused and was moved to "special-look and trailer re-uploads" (KinoCheck, ET), which then failed on watermarks. #147's reference channel reuses the same trailer many times. |
| B4 | Card cap: only good-steward has `ranges.caps.drawn` (0.105, pref #143). doomsday, coldfusion and the others have none. | Doomsday ended at 22 % cards (52 % in range 4); `ranges.py check` passed. #151 wants footage for everything except named comic moments. |
| B5 | Styles that say "licence/length rules live in style/source.json" but have none: meidastouch, the-washington-chronicle, tactical-genius, usa-counts (and the-good-steward, critical-latitude, neo, consumer-exposed, fathom, atrium if they source). | They get `DEFAULT_POLICY` (`source.py:64`): `cc_only` + `refuse_non_cc`, 1-10 s. meidastouch #115 (news clips up to ~20 s) is refused outright. |
| B6 | Stale `notes` in 8 source.json files say "Creative Commons uploads only; pref #94 forbids standard-licence YouTube clips" while `licence` is `cc_first_then_any` (magnates-media, the-ruling-room, washington-minutes, inside-the-ranks-usa, steve-talks-food, toyautopsy...). washington-minutes notes say "YouTube is never a source here", yet `providers_default` starts with youtube. | Agents read contradicting rules. |
| B7 | englishman-in-new-york `max_s` 6 vs #179 (PD and verified-CC soundbites 15-30 s) | Soundbites cannot be fetched (with A4). |
| B8 | `vf-source/SKILL.md` "Speed comes first: one free frame check" vs ranges protocol (blind check every pick on a pod) | Agents do both: storyboards (`cands/s*/sb`) and then blind. |
| B9 | Batch TSV design assumes dialogue (words column). Commentary styles (doomsday, coldfusion, wendover, magnates) have almost no on-screen speech that matches the VO. | Batch can never auto-pick for them; every beat becomes a "look" for an agent. |
| B10 | #164/#177 say "channel name credited on screen"; #203 says no credits anywhere. #203 is newer and wins in code (`needs_overlay` only). | Doc noise only; pref #164's text should be retired or reworded. |

---

## 2. Time breakdown, doomsday-1211 stage 2

Sources: file mtimes, `cands/s*/batch.log`, `stage*.log`, `qa/range-*/verdicts*.json`, `sources.ledger.jsonl` (`t`),
`vf timers`. The owner asked at 11:05. Stage 1 wrote beats.json and range-*.tsv at 11:32:03. Merge (footage.json) ran at 13:14:46.

| Phase | Range 1 | Range 2 | Range 3 | Range 4 |
|---|---|---|---|---|
| `source.py batch` (0 picks; youtube timeouts) | 11:35-11:47 (12 min) | 11:35-11:51 (16) | 11:35-11:45 (10) | 11:35-11:44 (9) |
| Hand picking: search, storyboards, claims (ledger first to last claim of round 1) | 11:44-11:57 (13) | 11:51-~12:10 (~19) | 11:45-~12:00 (~15) | 11:44-~12:05 (~20) |
| Downloads + first pod stage | Mac fetch + pod, to 12:24 (~27); 9 picks refused >6 s | stage failed twice (beats_of crash) 12:13, 12:20 | pod downloads all, 1580 s pod (26 min), to 12:23 | Mac fetch to 12:12, pod to 12:21 (~16); ~20 refused >6 s |
| Blind check, round 1 | 12:26 (2) | 12:29 (12/68 pass) | 12:25 (2) | 12:24 (3) |
| Retry picks + restage + blind | 12:27-12:46 (19) | 2nd agent 12:45-13:08 (23) after the 12:29 handoff | 12:25-12:43 (18) | 12:25-12:57: 5 restages (32) |
| Tool-bug recovery | - | ~16 (12:13-12:29 blocked) | wrapper | 12:57-13:14 refetch after the pod overwrite (17) |
| Range done | 12:46:44 (75 min) | 13:08:05 (96 min) | 12:42:40 (71 min) | 13:14:43 (99 min) |

Where the 103 min went, on the critical path (range 4 / range 2):

| Bucket | Minutes | Avoidable? |
|---|---|---|
| Batch that returned nothing | ~10-16 | yes: all of it (A1-A3, B9) |
| Agent hand-picking, round 1 | ~15-20 | mostly: auto-pick from a catalogue (changes 1, 4) |
| Downloads (GrowFaceless ~40-110 s/clip, 20 slots shared by 4 ranges, 1 job per clip) | ~15-26 | mostly: submit at pick time, merge spans, pod only (change 6) |
| Pod sheets and scan (warm) | 1-2 per stage | already fine |
| Blind check agents | ~2-3 per round | small; a cheaper model saves money more than time |
| Retries after a 69 % first-pass failure rate | ~20-32 | mostly: machine pre-checks (change 2), allow/deny lists (change 3) |
| Tool bugs (beats_of, overwrite, skip-existing, cwd) | ~15-17 | yes (change 7) |

GrowFaceless spend: $1.64 for the job. RunPod for range checks: about $1 (range 3's cold download stage was $0.43).

---

## 3. Ranked changes to get stage 2 to <= 30 min (20-25 min video, every style)

Minutes are wall-clock savings on the stage-2 critical path, estimated against this job. They overlap, so do not add them up.
Target flow after changes 1-7: central search/library build 5-6 min -> auto pre-check + auto-pick 5-6 min -> agents pick
leftovers 6-8 min -> blind on leftovers + auto-picks 3 min -> one retry round 5 min -> merge 1 min ≈ **27-30 min**.

### 1. Library-first sourcing: catalogue sources once on a pod, then pick shots, not URLs (~35-45 min)
- **What:** stage 2 starts with ONE pod stage per video, `ranges.py library <job>`. It reads all range TSV queries,
  dedupes them (many beats share "No Way Home ...", "Doomsday trailer ..."), runs the searches and channel listings with a
  search slot limit (change 3), and keeps the top results that pass the channel rules. It then fetches each kept source
  whole or in <=10 min sections at 1080p through GrowFaceless on the pod (`fetch.py` already does sections in
  parallel). Next it shot-detects each source (gta `catalog.py` approach, adaptive threshold) and writes a per-shot
  catalogue: shot id, t0/t1, blur, subtitle/watermark flags (change 2), and a contact sheet of shots per source.
  Range agents (and the auto-picker) choose `source#shot` and an in-point inside the shot, so every pick is a single
  shot by construction. "Downloading" a pick is then a local ffmpeg cut on the pod, not a GrowFaceless job.
- **Fits:** doomsday, gta, aviation and paper-style (they already have a `footage` library/catalog path; doomsday SKILL.md
  step 3 is this method, B2). It also fits every YouTube-heavy style (coldfusion, wendover, magnates, steve-talks-food,
  toyautopsy, the-good-steward) where 3-4 sources serve many beats.
- **Files:** `vf-source/scripts/ranges.py` (new `library` command, pick-by-shot rows in gets.tsv), `source.py`
  (`get` from a local library file), reuse `gta/scripts/footage/catalog.py` (move it into vf-source), `vf-workflow/SKILL.md`
  Stage 2, `doomsday/SKILL.md` step 3.
- **Risk:** medium. Whole-source fetches cost more GrowFaceless time per source (one 10 min section ≈ 40 jobs x 15 s
  billing ≈ $0.08) but far fewer jobs. The repeat limit must become per shot or time window, not per source (change 8).

### 2. Machine pre-checks on every candidate BEFORE an agent sees it (~15-25 min)
- **What:** on the pod, for every candidate clip (or library shot):
  - cuts: an adaptive scene detector (ffmpeg `scdet` plus a frame-difference histogram at 0.15, or PySceneDetect
    `AdaptiveDetector`), then auto-trim to the longest single shot that covers the beat (fetch with ±3 s padding so the
    trim can slide);
  - blur: blurdetect per shot;
  - letterbox/logo: corner regions with static edges across frames (temporal-median edge persistence), then auto-crop
    when the crop keeps >= 720 lines, otherwise reject;
  - burned-in subtitles: high edge density in the bottom 25 % that changes every 1-3 s, or tesseract OCR on 4 frames;
  - black frames (`blackdetect`);
  - the fetched duration matched to the asked section (A7).

  Failures are dropped or fixed silently. Agents only see candidates that passed.
- **Files:** `ranges.py pod()` (scan becomes a pre-gate over `cands`, not a post-gate), `source.py scenes()` (A8),
  new `vf-source/scripts/precheck.py`, `blind.py` (6 frames + one frame per detected shot, A18).
- **Saves:** in this job, cut + watermark + blur + subtitle + black issues made up most first-round failures (107 + 51 + 31 + 7
  keyword hits). Expected first-pass blind rate goes from 31 % to about 75-85 %, which removes most of the 20-32 min retry round.
- **Risk:** low to medium. A logo detector can also flag a film's own on-screen title, so keep the agent able to
  override with a reason.

### 3. Channel allow/deny lists in style/source.json, applied in search (~10-15 min)
- **What:** add
  `"channels": {"prefer": ["Marvel Entertainment", "Marvel Studios", "Sony Pictures Entertainment", "Disney+", ...], "deny": ["KinoCheck", "MovieTvClipz", "FILMISNOW", "Scene City", "TopMovieClips", ...], "deny_title": ["fan made", "concept trailer", "AI", "breakdown", "explained", "reaction", "edit", "fortnite"]}`.
  Use them as follows:
  - `youtube()`/`keep()` drops denied channels and titles;
  - `prefer` channels rank first;
  - their uploads are listed with `gfd channel` ($0.0002, cached 6 h) instead of being searched.

  Each style gets its own list: news styles prefer White House, C-SPAN, DoD; the-good-steward prefers brand-neutral
  creators; wonny keeps #135's clinic/brand deny. A shared deny list in `vf-source/channels.json` collects the known
  re-upload and watermark channels. Every blind "watermark: <channel>" failure appends to it automatically.
- **Also:** set doomsday `licence` to `any`, so the CC pass is not run (A2). It halves search load for doomsday. For the
  other styles, drop the CC pass when `bake_look` treats CC as standard anyway.
- **Files:** `source.py:552-600` (`_yt_pass`, `youtube`, `keep`), every `style/source.json`, `vf-source/channels.json` (new).
- **Risk:** low. A wrong allow list can hide a good re-upload; keep any non-denied channel as the second tier.

### 4. Auto-pick the best passing candidate per beat; agents judge only leftovers; cheaper blind model (~10-15 min)
- **What:** after change 2, `source.py batch` (or `ranges.py autopick`) picks the best passing candidate per beat. It
  ranks by: preferred channel, then caption match (for the few dialogue beats), then title/query overlap, then shot length
  >= beat length, then sharpness. It writes gets.tsv and the ledger claim, then the blind check runs at once on the
  auto-picks. Range agents only open look sheets for beats with no passing candidate or a blind fail. For commentary
  styles (B9), add a `show` column ("Doom on throne, trailer") and match it against storyboard frames with a vision
  model on the pod or in a cheap subagent, rather than captions.
- **Blind check:** run it with a cheaper, faster model (Sonnet/Haiku-class subagent) in 2-4 parallel slices per range.
  Keep the pass mark #202; run a second strong-model check only on score-3 borderlines (range 1 had 12 weak passes).
- **Files:** `source.py batch` (`source.py:1273-1340`), `ranges.py` (`autopick`), `blind.py` (split VERIFY into slices),
  `vf-workflow/SKILL.md` Stage 2 (model per step).
- **Risk:** medium. Auto-picks of the "right film, wrong moment" kind still need the blind check; it remains mandatory.

### 5. Plan beats at <= the style's clip cap and >= its minimum (~5-10 min, plus a quality gain)
- **What:**
  - Stage 1 splits every footage beat longer than the style's per-clip cap into shots (doomsday's reference cuts every 2-3 s anyway).
  - It merges or pads beats under `min_s` (A6).
  - It writes a `cap` column into range TSVs so no pick is refused at download.
  - Fix doomsday: set `std_max_s` to 600 (or drop the std cap when the rule is #147), so `_standard()` does not apply (A5).
  - Set `pd` on candidates from verified government channels (A4).
  - Set englishman `max_s` 30 for PD/CC (B7).
- **Files:** `doomsday/style/source.json`, `englishman-in-new-york/style/source.json`, `source.py:1050-1071`, the
  stage-1 beat planner (`mkbeats.py` pattern / each style's planner), `ranges.py check` (verify extend fallbacks fit, A16).
- **Saves:** 69 over-cap beats were refused or held in this job, about 30 refused downloads plus restages. The edit no
  longer holds stills for 192 s.
- **Risk:** low.

### 6. Pod-side downloads only, submitted at pick time, merged spans, per-range pod folders (~10-15 min)
- **What:**
  - Remove the Mac `fetch_rows` (A10).
  - Agents `gfd submit` each pick as it is made (already in GFD.md, unused by ranges), so downloads overlap with picking.
  - The range stage then only waits.
  - On the pod, fetch the range's gets.tsv in ONE `gfd clips` call with `--merge-gap 10` (A17), so the same trailer's
    clips become one span job.
  - Give each range its own pod workdir (`vf stage --workdir range-<k>` or `--get` with an explicit per-beat file list),
    so ranges never return each other's clips (A11).
  - In main.ts, delete failed-upload and failed-task leftovers before the next warm task.
  - Replace "skip existing" with "skip when the sidecar matches the pick (id, src_start, dur, crop)" (A9).
- **Files:** `ranges.py:207-240, 278-315`, `renderer/agent/main.ts:288-305`, `scripts/vf.mjs` stageCmd
  (`--workdir`), `gfd.mjs` (`clips` on pods with merge).
- **Risk:** low to medium. The warm-pod change touches every stage type; ship it with a two-range concurrency test.

### 7. Fix the tool bugs that cost ~30 min of recovery in this job (~15 min)
- **What:**
  - **beats_of schema test:** add a fixture test with both beats.json shapes (A12).
  - **Path resolution:** `local()` resolves against the job folder (A13).
  - **Ledger release:** add `ranges.py release <job> <beat>`, and make `check` release claims of `none`/`fallback`
    entries automatically (A14).
  - **Montage flag:** `montage: true` needs `montage_reason` and a cap per range (A15).
  - **Text encoding:** `encoding='utf-8'` on every write in blind.py (A19).
  - **Stock fallback:** stock only when `providers_default` or `generic` allows it (A3).
  - **Provider timeout:** at least the GrowFaceless timeout, plus a machine-wide search slot limit of about 8 in gfd.mjs (A1).
- **Files:** `ranges.py`, `blind.py`, `source.py:1212, 1295`, `gfd.mjs` (search slots), a `vf-source/tests/` folder.
- **Risk:** low.

### 8. Style-specific repeat rule: per shot or time window, not per source (~5-10 min)
- **What:** set `ranges.repeat_limit` per style (doomsday 12, or per source minute). Add `ranges.repeat_window_s`
  (e.g. two uses of one source must be >= 20 s apart in the source), checked at claim time with `src_start`. This
  removes the forced move to watermarked re-uploads (B3: 20 refused claims in range 2).
- **Files:** `ranges.py:116-128` (claim with start/dur), `merge` overlap check (already reads `src_start`), `doomsday/style/source.json`.
- **Risk:** low. The reference channel reuses trailers heavily; the merge's overlap check prevents the same frames twice.

### 9. More parallel ranges once search and clip load are centralised (~5-10 min)
- **What:** with change 1 (one central search and library stage) and change 6 (pod-side merged downloads), the range
  agents no longer compete for GrowFaceless. Run 6-8 range agents of ~40-50 beats each, instead of 4 of ~75.
  The `growfaceless_jobs / 5` rule in vf-source/SKILL.md then applies only to the library stage.
- **Files:** `vf-workflow/SKILL.md` Stage 2 item 4, `vf-source/SKILL.md` "Speed limits".
- **Risk:** low to medium. More HANDOFF files and seams, but the merge already handles seams.

### 10. Caps and rules as data in every style's source.json (quality guard, ~0 min)
- **What:**
  - Add `ranges.caps.drawn` to every style: doomsday ~0.05 (#151 comic level) plus a footage-first note; others per
    their prefs, 0.105 where #143 applies (B4).
  - Create source.json for meidastouch, the-washington-chronicle, tactical-genius, usa-counts and the rest of B5.
  - Rewrite the stale `notes` (B6) and remove the #94 banner from doomsday (B1).
- **Saves:** no time, but it stops the "fall back to a card" escape hatch that hid the sourcing problems here
  (66 cards, 39 extends).
- **Risk:** low. With real caps, ranges fail more often until changes 1-4 land, so ship them together.

## Suggested order
7 and 5 (bug fixes and policy data: hours of work, no design risk) -> 3 and 2 (deny lists and pre-checks: most of
the blind failures) -> 6 (pod-only, merged, per-range folders) -> 1 and 4 (library and auto-pick: the big structural win)
-> 8, 9, 10.
