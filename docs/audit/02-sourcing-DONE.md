# 02 sourcing fixes: what changed and how it was tested (2026-12-11)

## Shared job-file loader (audit 04) - API for the per-style agents
`~/.claude/skills/vf-source/scripts/jobfiles.py` (Python) and `jobfiles.mjs` (Node twin, same functions in camelCase).
Python from a style script: `sys.path.insert(0, os.path.join(<vf-source>, 'scripts')); import jobfiles as JF` where
<vf-source> is `$VF_BUNDLE/with/vf-source` on a pod (stage `--with ~/.claude/skills/vf-source=vf-source`) or
`~/.claude/skills/vf-source` on the Mac. Node: `import * as JF from '<vf-source>/scripts/jobfiles.mjs'` (ESM;
`createRequire` users: `await import(...)`). Schemas: `E:\video-factory\docs\schemas\*.schema.json`.
| function | returns |
|---|---|
| `rj(path, default)` / `wj(obj, path)` (`readJson`/`writeJson`) | UTF-8 JSON read (default on missing/broken) / atomic UTF-8 write, `ensure_ascii=False` |
| `resolve(job, p)` / `rel(job, p)` | any path (job-relative, `.\\x`, Windows/Mac absolute from another machine) -> the file under this job folder / job-relative POSIX for writing |
| `job_meta(job)` (`jobMeta`) | `{style, length_s, title, talking_head}`: job.json first, then HANDOFF.md (`Length: mm:ss`, `mm:ss (S s)`, `S s`) |
| `load_beats(job or path)` (`loadBeats`) | sorted list `{id, t0, t1, line, kind, show, must[], not[], era, place, range, query, say, ...}` from either beats.json shape |
| `norm_beat(b)` | one beat, same canonical fields |
| `batch_rows(path)` | source.py batch rows from TSV, rows JSON or beats.json |
| `norm_entry(e, job, absolute=False)` (`normEntry`) | canonical footage entry: `kind` (clip/still/card/ai/host_cover/fallback/none), `file` job-relative POSIX (absolute with absolute=True), `cid` (from id), `src_start` (from start), `dur` (from src_dur); the old names `start`, `src_dur` stay filled |
| `load_footage(job, name='footage.json', absolute=False)` (`loadFootage`) | `{beat: canonical entry}` (any footage*.json) |
| `save_footage(d, path, job)` (`saveFootage`) | writes canonical entries, job-relative POSIX files |
| `source_key(e)` (`sourceKey`) | `provider:id` (YouTube URL -> `youtube:<id>`); null for cards/AI/fallbacks |
| `read_gets(job, k, only)` / `append_get(job, k, beat, cands, i, start, dur, crop, tag)` (`readGets`) | gets.tsv rows `[beat, cands(resolved), index, start, dur, crop, tag]`, last per beat wins / one row, job-relative path |
| `load_verdicts(path)` (`loadVerdicts`) | `{beat: {verdict 'pass'/'fail', score int 0-5, issues str}}`, tolerant of "4/5", lists, issues as a list |
| `voice_paths(job)` / `load_words(job or path)` (`voicePaths`/`loadWords`) | `{voice, words}` in root or voice/ (gta `analysis/words.json` too) / `[{w, t0, t1}]` from `[[t0,t1,w]]` or `[{w,s,e}]` |

Scope: the synced skill `~/.claude/skills/vf-source`, every style's `style/source.json`, `vf-workflow/SKILL.md` Stage 2.
Nothing committed to git (team key). Skill files sync by themselves. Backup of every file as it was before:
`C:\Users\palal\AppData\Local\Temp\claude\s\969092034584\scratchpad\backup` (this machine only).
Not touched: licence and length limits (doomsday's 6 s `std_max_s` question stays the owner's call, audit C), repo
code (renderer/agent, vf.mjs), jobs/doomsday-1211 (read only, used as calibration data).

## Changes, in the report's order

| # | Fix (audit id) | Where |
|---|---|---|
| 1 | Provider timeout >= GrowFaceless search (A1): the youtube provider now waits `search_timeout_s` (300 s, slot wait included; limits.json, `VF_GFD_SEARCH_TIMEOUT`) instead of the 60 s provider timeout; caption reads wait 195 s. Other providers keep 60 s. `timed()` takes a per-item timeout. | `source.py` SEARCH_TIMEOUT, CAPTION_TIMEOUT, timed, search_cands, attach_say |
| 2 | Machine-wide search cap (A1/A17): `search` and `channel` hold one of `growfaceless_searches` (8) slots in `~/.cache/vf-source/gfd-search-slots/` (same O_EXCL slot files as clips, own pool); cache hits never wait. | `gfd.mjs` searchSlots, cachedPost; `limits.json` |
| 3 | No useless CC pass (A2): one search pass with licence `any`; a CC-only pass only where CC matters (`cc_only` or `refuse_non_cc`); `youtube.cc_pass: true` brings both passes back. Halves search load for all 12 `cc_first_then_any` styles. | `source.py` youtube() |
| 4 | Channel prefer/deny lists (change 3): `channels {prefer, deny, deny_title}` in each YouTube style's source.json + shared `vf-source/channels.json` (KinoCheck, MovieTvClipz, Scene City, FILMISNOW, Sci-Fi City, Movieclips; fan-made / concept / reaction / AI-trailer titles). Denied results are dropped in search (logged), preferred channels ranked first, `get` refuses a denied channel, a preferred channel is never denied by a title word, `allow_shared_deny` lets a style opt out of a shared entry. Lists added to: doomsday (Marvel/Sony/Disney official first; breakdown/theory/edit/fortnite titles and channels such as Comicstorian, Screen Culture denied), coldfusion, englishman-in-new-york, good-steward, inside-the-ranks-usa, magnates-media, steve-talks-food, the-ruling-room, toyautopsy, washington-minutes, wendover-productions, wonny. | `source.py` _channels, channel_denied, channel_preferred; `channels.json`; 12 x `style/source.json` |
| 5 | No stock for YouTube-only styles (A3): batch's stock fallback only when `providers_default` has a non-YouTube provider or the style says `"stock": true` (doomsday and wonny: none). | `source.py` stock_ok, batch |
| 6 | Machine checks before any agent (change 2): new `precheck.py` (ffmpeg + stdlib; pods have no PIL/cv2): adaptive cut detector, blur per shot (same blurdetect scale as `blur_max`), black frames, burned-in subtitles (outlined text in the bottom band), corner logo (edges persisting in a corner while the middle moves; letterbox found first). The pod runs it on every footage file; failures get NO blind sheet (VERIFY.md lists them under "Failed the machine checks"); `ranges.py check` blocks them; `"precheck_ok": "<why>"` in an entry overrides subtitles/logo/black after a look. Style switch `precheck {subs, logo, black_max}` (wonny: subs and logo off, a post's own captions/IDs are fine). `source.py scenes()` (peek/frames) uses the same detector (A8). | `precheck.py`; `ranges.py` pod, machine_fails, check; `blind.py` blind(machine=) |
| 7 | Auto-pick (change 4): `ranges.py stage` auto-picks on the pod every beat that has `<beat>.cands.json` but no entry and no pick: ranks candidates (preferred channel +3, caption hit +2, query/title overlap, too short -5; denied channels and sources at the repeat limit skipped), fetches a ~14 s window of the top 2 in parallel (a 3rd if both fail), runs precheck on the window, cuts the longest clean single shot that holds the beat (`get(src_file=...)`: no second download). Batch caption picks without an entry get one too. Entries come back in `qa/range-<k>/auto.json` and join `footage.source-<k>.json` on the Mac after a ledger claim (a beat the picker wrote meanwhile keeps theirs); their picks join gets.tsv tagged `auto`. `check` now blocks a beat that has candidates but no entry ("autopick left it"), so agents work only on leftovers. Style switch `autopick {on, tries, window_s}`; `VF_NO_AUTOPICK=1` turns it off. | `ranges.py` autopick, pod, collect, check; `source.py` get(src_file, src_t0) |
| 8 | Per-range pod folders (A11): the pod writes new files only to `range-<k>/foot/` (cleared at the start of every task) and returns `qa/range-<k>,range-<k>/foot` instead of all of `assets/foot`, so ranges sharing a warm pod never return each other's clips. | `ranges.py` pod, stage |
| 9 | A retry replaces old files (A9): a pick is fetched unless the file on hand has the SAME pick in its sidecar (source id, src_start, src_dur, crop); `collect` moves new files over the beat's old ones and deletes a stale other-extension file (image -> video). A pick whose download fails is a machine fail; its old file is never judged. | `ranges.py` same_pick, pod, collect |
| 10 | All downloads pod-side (A10, pref #124): `stage` no longer downloads on the Mac (`fetch_rows` removed); the Mac ships existing files only so the pod can reuse unchanged picks. | `ranges.py` stage |
| 11 | check/merge from any cwd (A13): job paths made absolute; `blind.local()` reads a relative path against the job folder. | `ranges.py` main; `blind.py` local |
| 12 | Failed claims leave the ledger (A14): `ranges.py release <job> <beat>...`; `check` releases the claims of card/fallback entries by itself. | `ranges.py` release, check |
| 6b | Dissolves (found by the pod test): `precheck.find_dissolves` flags a frame that is the average of its neighbours 8 frames away while they differ beyond a global brightness shift (fades/exposure ramps are not cuts); counts as a cut. | `precheck.py` |
| 7b | Autopick self-check (found by the pod test): every clip autopick cuts is analysed again; a failing one is never returned (slide past the transition, next shot, next candidate); reasons in `qa/range-<k>/autopick.log`, printed by `collect`, named in check's blocker. | `ranges.py` autopick, collect, check |
| 13 | Windows text (A19): every VERIFY/caption write is UTF-8; drawtext gets a font file and an escaped path on Windows. | `blind.py` |
| 14 | Back-compat kept: both beats.json shapes, `start` and `src_start`, 6-column gets.tsv (a 7th tag column is optional), old scan.json rows (missing precheck keys = no flag), `--no-wait` stages (`ranges.py collect` does the Mac half later). | tests |

Docs: `vf-source/SKILL.md` "Range protocol" (rewritten: machines first, agents on leftovers) and "Speed limits";
`vf-source/GFD.md` "How searches run"; `ranges.py` / `precheck.py` headers; `vf-workflow/SKILL.md` "Stage 2" (rewritten).

## Tests

### Offline suite (no credits): `python3 ~/.claude/skills/vf-source/tests/test_sourcing.py` -> 22/22 OK
Synthetic clips: clean, hard cut, cross-fade, fade to black, burned-in subtitles, corner logo (all detected, clean clip
unflagged); job files (audit 04): planner-shape batch rows, Windows/Mac absolute gets.tsv paths, entry aliases and source
keys, HANDOFF Length forms, malformed verdicts, both words shapes, Python/Node loader parity;
beats_of both shapes; ledger claim/limit/release; `local()` from another cwd; same_pick; collect (replace, image->video
swap, auto entry claimed and added to gets.tsv); merge from another cwd with `start` and `src_start` mixed (overlap found);
channel deny/prefer/deny_title and stock_ok; one search pass per licence mode; youtube waits for a slow search despite a
1 s provider timeout.

### Calibration of precheck on real clips (jobs/doomsday-1211, read only)
156 clips (every clip whose blind verdict names a machine-visible issue + 50 random clean passes), latest verdict per beat:
| check | caught (blind-named) | flagged on clean passes |
|---|---|---|
| cuts (adaptive) | 37/53 (old 0.3 threshold: 21/53) | 4/31 non-montage passes (old: 1/31); b038 among them does have cuts the blind accepted |
| cuts + dissolve test (added after the pod test) | 38/53, incl. the one blind-named dissolve | 5/31 |
| logo | 9/20 | 2/50 |
| subtitles | 3/7 | 1/50 (a comic panel's speech bubbles) |
| black | 11/15 | 2/50 |
| blur (blur_max 10, unchanged) | 4/37 (the blind's "blur" is mostly motion blur) | 4/50 |
Overall 68 of 75 blind fails carried at least one machine flag. First tuning flagged a cut every 5th frame on
low-frame-rate sources padded to 30 fps (motion spike per real frame); the detector now compares with the
neighbourhood's second peak, not its median. Cost: ~6 s per 3 s clip on this (slow) Windows machine.

### Local end-to-end pod run (no credits): fake job, 5 beats, public-domain provider over local HTTP
- b001: candidate 0 (a cut every 1.5 s) rejected, candidate 1 auto-picked (clean shot); b002: candidate 0 rejected for
  subtitles, candidate 1's window broke (test web server, no Range support) -> left; b005: no clean shot -> left.
- b003: the Mac's old file had another pick (src_start 9.0) -> re-fetched (3.0) and replaced by `collect`; when the
  download failed, the beat became a machine fail instead of judging the old file (bug found and fixed by this run).
- `collect` from another cwd: 2 files moved, auto entry claimed and added; `check` from another cwd released the card
  beat's stale claim and blocked the two leftovers.

### Real pod stage (GrowFaceless + RunPod): jobs/vfsource-test-1211 (3 doomsday beats, no video)
Search on the Mac (`source.py batch`, one pass, real GrowFaceless): 3 searches in 2 min, no timeouts (old code: 60 s
provider limit); every top result came from a preferred channel (Marvel Entertainment, Marvel UK) ranked first.
Four `ranges.py stage` runs on RunPod (CPU, EU-RO-1), all downloads on the pod:
| run | what it tested | result | pod time / cost |
|---|---|---|---|
| 1 | cold pod, autopick 3 beats | autopick picked all 3 from official uploads, but 2 files were lost: BUG, the two parallel tries wrote the same file and the loser's cleanup deleted the winner. Fixed (each try its own `.try-` file, winner renamed; failed tries cleaned; collect skips dot-files; a missing file is a machine fail, not a "MISSING FILE" sheet) | 170 s, $0.049 |
| 2 | warm pod, autopick t001/t002 again, t003 unchanged | 3/3 clips, t003 reused ("same pick", only 2 new files), blind sheets for all 3 | 24.5 s, $0.007 |
| - | looking at the sheets | t001/t002: clean, sharp single shots from the right trailers but the wrong moment (Steve Rogers, not Doom/Thor): the blind check stays mandatory, as the audit expected. t003: a slow DISSOLVE (Earth into a boot) that the scene detector scored 0.03 | - |
| 3 | t003 again after adding the dissolve test | autopick chose the same window shot (letterbox elsewhere in the 14 s window diluted the dissolve), but the pod scan of the cut clip caught it and kept it out of VERIFY.md (machine fail). Fixed: autopick re-checks every clip it cuts, slides past a found transition inside the shot, else tries the next shot/candidate | 134.5 s, $0.044 |
| 4/5 | t003 with the self-check | left for the picker with the reason in `qa/range-1/autopick.log` and in check's blocker ("no clean single shot of 2.5 s (9 shots); cut clip failed the checks: 2 shots") | 162 s, $0.044 |
GrowFaceless: `gfd usage --job vfsource-test-1211` shows only the Mac's 2 searches ($0.004): GFD_JOB is not passed to
the pod, so pod windows are untagged (each window is one 15 s job, ~$0.002; about 10 windows in total). Total RunPod: about $0.19 for 5 stages. The test job folder stays: jobs/vfsource-test-1211.

## Not done here (other streams or the owner)
- Library-first sourcing (change 1), blind sheets with more frames (A18), fetched-section offset check (A7), beats
  under `min_s` (A6), `pd` for government channels (A4), montage cap (A15), extend-fit check (A16), per-shot repeat
  windows (change 8), more ranges (change 9), caps and missing source.json files (change 10): not in this task's list.
- main.ts leftovers on failed warm tasks (A11's second half) and vf.mjs doomsday->gta default (A20): repo stream.
- Doomsday 6 s cap vs #147 (A5, B1): owner decision.
- Needs a git push from the owner's machine (team key here): `docs/schemas/*.schema.json` + README, this file.
- Pod GrowFaceless calls are not tagged with the job (`GFD_JOB` is not passed into `vf stage`): repo stream (vf.mjs env).
- Autopick fetches a window at ~35 % of a source when no caption matches: on fast-cut trailers it often finds no clean
  shot as long as the beat (t003 above) and on commentary beats it picks the right film but the wrong moment (t001/t002).
  The library/catalogue approach (change 1) or a vision match on `show` is the next step for those styles.
- Per-style readers (accuracy.py, merge.py, bundle.sh, cues.js/edit.js) still need to switch to jobfiles: the per-style agent.

## Library-first sourcing (audit 02 change 1), owner prefs #208/#209 (2026-12-11, second round)
Why the old flow was slow and failed (owner question): batch only auto-picked when a source SAYS the narrator's words
(commentary videos never do) and every search timed out, so agents picked all 298 beats by hand; they picked from
thumbnails and titles without seeing the seconds they would get, so 69 % of first picks had a cut (trailers cut every
1-2 s), a re-upload watermark, blur or subtitles, found only after the download.
What changed:
- `vf-source/scripts/library.py` (new): `search` (Mac, searches only): topic searches for the whole video (`sources.tsv`
  from stage 1, else derived from the beat queries and folded: 24 doomsday beats -> 9 topics), a search only for beats
  with no good source, same upload on two channels kept once, captions for say-beats -> `library/plan.json`.
  `stage` (one RunPod stage): 360p proxies (measured 44 s vs 200 s at 1080p for the same 2 min, same cost), one
  GrowFaceless call per source (own 7 min limit, one immediate retry, 12 min budget for all: the stage goes on with what
  landed), each source catalogued the moment it lands (`precheck.catalogue`: cuts + dissolves, black and subtitles per
  shot, channel logo per source; ~3 s per 2-min proxy), one contact sheet per source, `beats.tsv`, caption picks,
  `timing.json`. `collect` puts caption picks into the units' gets.tsv. `show <beat>` names its sheets.
- Picks are shots: gets.tsv `beat<TAB>lib:S03<TAB>17` or `17-18` (a run of consecutive clean shots of one upload when
  the beat is longer than any shot: entry `montage`, blind sheet says MONTAGE). `ranges.py stage` fetches the 1080p
  section on the pod and snaps it to the shot inside the 1080p file; a pick on a failed shot, a too-short shot or an
  unknown shot is refused with the fix in the message. `ranges.py claim <job> <beat> lib:S03` claims the source.
- `check` lists library beats with no entry and names their sheets; the old window autopick never runs on library beats.
- vf-workflow Stage 2 rewritten around the workflow stream's 8-unit queue (`units.py next` prints library commands when
  library/catalog.json exists); `library.py` also reads `units/u<k>.tsv`.
- Owner prefs applied with the owner's approval: #208 every style's `youtube.max_s`/`std_max_s` 10 (1-6 s stays the
  normal pick; beat length up to 10 s; doomsday's old 600 s is 10 now); #209 doomsday `ranges.repeat_limit` 999 and
  `ranges.caps.drawn` 0.10, and `ranges.py merge` marks every reuse of a source (`reuse`, `needs_overlay`) for the edit.
- Search cap 16 (measured: 8 at once 0.07 searches/s, 16 at once 0.28/s, 32 at once 0.22/s).
Tests: 25 offline tests (library topics, shots_for, resolve_pick added); local library run on synthetic sources
(catalogue, sheets, caption pick, collect, range stage with single/montage/refused picks); real runs below.
Real run 1 (jobs/vflib-test-1211, 24 doomsday beats): search 66 s (9 topics, 106 sources found, re-upload channels
dropped, 18 chosen, 42 min footage). Library stage 25 min, $0.41: one gfd call for all 31 parts waited on its slowest
jobs and 4 sources never came -> per-source calls, limits, retry and budget above. 812 clean shots, 13 sheets.
Real run 2 (same job, after the fixes; warm pod, so the 14 sources fetched in run 1 were on disk): search 1 s (cached),
17 sources after the duplicate-upload merge, 38 min of footage; library stage 7 min ($0.12): cached sources instant, 3
slow sources hit the 7-min per-source limit (2 still landed in time), 1 missing ("Trust Issues" clip: failed on
GrowFaceless both runs; its beats have other sources). 765 clean shots, 16 sheets. A cold run fetches every source at
once, so the stage is bounded by the per-source limit: ~7-8 min plus catalogue (~3 s per 2-min part).
Also: `source.py balance` (T0 check, exit 1 under limits.json min_balance_usd $3 with no plan credits; 06 risk 7) and
GrowFaceless refusals for funds/limits/key stop search, batch, library and range stages with `GROWFACELESS REFUSED:
<cause>` (outputs written first; no silent yt-dlp fallback). Offline tests: 26.
Picking test 1 (a picking agent, range 1 = 12 beats, sheets only): 2.5 min (17:38:38-17:40:58), 9 picked, 3 "no shot".
It found a BUG: sheets showed other videos than their titles. Cause: proxy files were named by S-number; run 2's plan
renumbered the sources and the warm pod reused run 1's files under the new numbers. Fixed: proxy files are named by
the video (`youtube_<id>_<t>`), thumbnails and sheets are cleared at the start of every library run. Run 3 (same pod,
video-named files): every sheet matches its title.
Blocked videos: 4 sources failed in every run: GrowFaceless answers `upstream_blocked` each time (direct test: 3
retries in 8 min, never a file). Fixed: library proxies send a declined job again only once (`GFD_DECLINED_RETRIES`,
new in gfd.mjs, default 4 elsewhere), and `library.py collect` remembers sources that never arrived in
`~/.cache/vf-source/gfd-blocked.json`; `search` skips them for 24 h, so the next plan picks other uploads.
PICK_RUN
