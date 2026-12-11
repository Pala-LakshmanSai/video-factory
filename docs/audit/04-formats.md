# 04 - Shared job file formats: writers, readers, mismatches (audit 2026-12-11)

Read-only audit of every shared job file across `scripts/`, `renderer/`, `engines/`, `style-kits/` and every
`~/.claude/skills/*/{scripts,engine,style/example}`. Evidence job: `jobs/doomsday-1211` (read only).
Paths: `vfs/` = `~/.claude/skills/vf-source/scripts/`, `sk/<style>/` = `~/.claude/skills/<style>/`, `fb.mjs` =
`scripts/footage-bundle.mjs`. Per-style engine and gta/aviation/paper pipelines were read by two sub-audits; their
line numbers were spot-checked (englishman, agent-flappy bundle.sh, wonny bundle.sh, gta prepare_voice, good-steward
sound.js / cues.js / gs.js / bundle.sh, util.js, splice.mjs all confirmed).

Severity: **CRASH** = exception or a gate that blocks a correct video; **SILENT** = runs, reads wrong data;
**LATENT** = crashes only when a writer that exists today is paired with that reader.

## Summary

43 mismatches: 20 CRASH, 8 LATENT, 15 SILENT (F3 counted once: silent in ranges, a crash-level gate in accuracy). The two fixed today (beats shape in ranges/accuracy, `start` vs
`src_start` in ranges merge) were the visible tip of four root causes:

1. **No canonical footage entry**: entries carry the in-point as `start` or `src_start`, the length as `dur` or
   `src_dur`, the source id as `cid` or `id`, the file as absolute, job-relative or `.\\`-mixed. Every reader picks one.
2. **No canonical beats/words shape**: beats are `{id,t0,t1,line,show}` or `{"beats":[{id,start,end,text,shot}]}`;
   words are `[[t0,t1,w]]` (canvas `prepare_voice.mjs`) or `[{w,s,e,i}]` (gta `prepare_voice.py`, used by doomsday).
3. **Two voice locations**: `vf stage voice` writes to the job root, `vf stage clean --voice` writes to `<job>/voice/`;
   most readers only look in one place.
4. **Encoding / path portability**: `ranges.wj` writes UTF-8 with `ensure_ascii=False`, several readers `open()`
   without `encoding=` (Windows cp1252); paths are joined with the OS separator and later matched with `/`.

Top items to fix first (they affect a live job or every ranged style):
- **SILENT, live now**: doomsday-1211 double crop on 31 beats (`build_edit.py:93-99` pins a crop that `source.py get`
  already baked in; `render_edit.py:138` crops again). Render `j_cddbfe74d4674680` shows them 1.25-1.35x over-zoomed.
- **CRASH**: `accuracy.py check` (good-steward, wonny) reads only `src_start` and `dur`, so `start`-style entries give
  false "reuses the same footage" blockers, and `src_dur`-only entries fail "excerpt 0.0 s".
- **CRASH**: `ranges.py merge` writes job-relative, mixed-separator paths (`.\\assets/foot/b001.mp4` in
  doomsday-1211/footage.json) although its header promises absolute paths; `blind.local` and `accuracy.py` then cannot
  find the files from another cwd, on the Mac or on a pod.
- **CRASH**: `gets.tsv` written on Windows by `source.py batch` holds `E:\...\cands\s1\x.cands.json`; the pod's remap
  in `ranges.py:223` only looks for `cands/`, and `rjson` at `:225` sits outside the try: the whole range stage dies.

---

## 1. beats.json

| Role | File:line | Shape / keys assumed |
|---|---|---|
| W | doomsday job `mkbeats.py:60-63` (planner, per job) | `{voice, words, length, ranges[], inserts[], marks, beats:[{id, range, start, end, dur, at, text, shot, query, say}]}` |
| W | `sk/wonny/scripts/hostplan.py:134-139,164` | list `{id,t0,t1,line,ctx,seg}` but to **beats.draft.json** |
| W | agents per `sk/good-steward/scripts/accuracy.py:11` doc | list `{id,t0,t1,line,kind,show,must,not,era,place,queries}` |
| R | `vfs/ranges.py:133-144` `beats_of` | both shapes, normalised (fixed today) |
| R | `sk/good-steward/scripts/accuracy.py:35-47`, `sk/wonny/scripts/accuracy.py` `load_beats` | both shapes (fixed today) |
| R | `vfs/blind.py:71-78` `brief` | `b['line']` direct, `show/must/not/era/place` optional (only fed normalised beats) |
| R | `vfs/source.py:1449-1455` `batch <beats.tsv\|json>` | JSON = list of `{beat,q,say?,dur?,generic?}` with string `generic` |
| R | `sk/wonny/scripts/merge.py:10-11,31,36,49` | accepts the wrapper, then `b['t0']`/`b['t1']` |
| R | `sk/wonny/style/example/edit.js:29,34`, `cues.js:10,18` | bare list, `id,t0,t1` |
| R | `style-kits/_good-steward/*/job/edit.js:755-807` | bare list, `id,t0,t1` |
| R | `fb.mjs` / `scripts/preflight.mjs:18` | only scans for media keys |

| # | Writer | Reader | Effect | Styles |
|---|---|---|---|---|
| B1 | planner `{beats:[{id,start,...}]}` or list `{id,...}` | `vfs/source.py:1449-1452` (usage says `<beats.tsv\|json>`) | CRASH: `KeyError 'beat'` (list) or iterating dict keys; a JSON bool `generic` -> `AttributeError .strip` | all |
| B2 | planner shape `{start,end}` | `sk/wonny/scripts/merge.py:31,36,49` | CRASH `KeyError 't0'` (wrapper accepted at :11, items not normalised) | wonny |
| B3 | planner wrapper | `sk/wonny/style/example/cues.js:10,18` | CRASH "beats is not iterable" | wonny |
| B4 | planner wrapper | `sk/wonny/style/example/edit.js:29,34` | SILENT: `beats.length` undefined -> no shots, black picture | wonny |
| B5 | `hostplan.py:164` writes `beats.draft.json` | every reader opens `beats.json` (docstring :2 says beats.json) | SILENT: stale/missing beats unless renamed by hand | wonny |
| B6 | planner shape | `vfs/blind.py:72` `b['line']`, kit `edit.js` `t0/t1` | LATENT: KeyError / NaN for any caller that skips `beats_of` | all |

**Fix:** `vfs/jobfiles.py` (+ `jobfiles.mjs` twin) `load_beats(job)` returning the canonical list
`{id, t0, t1, line, show, kind, must, not, era, place, range}`; planners write that list; every reader (merge.py,
source.py batch, edit.js/cues.js via the .mjs twin, blind) calls it. Schema in `docs/schemas/beats.schema.json`.

## 2. footage.json, footage.source-&lt;k&gt;.json, clip sidecars (&lt;clip&gt;.mp4.json)

| Role | File:line | Shape / keys |
|---|---|---|
| W sidecar | `vfs/source.py:1121-1135` (`get`) | `{provider, id, title, page, author, platform?, licence, date, cats, cc, src_start, src_dur, crop[x,y,w,h fractions], file(basename), src_w, src_h (pre-crop), transform?, w?, h?, vertical?}`; crop and trim are **baked into the file** (`:1095-1110`) |
| W entries | range agents (`vfs/SKILL.md` range protocol step 3) | `{file, provider, cid, page, start` **or** `src_start, dur, licence, title, note, montage, show, crop}`; cards `{none, drawn}`; fallbacks `{fallback, extend}` (no file); doomsday-1211: 46 entries `src_start`, 120 `start` |
| W merged | `vfs/ranges.py:401-450` | `{beat: entry}`, `file = os.path.join(job, file)` (:412), not abspath |
| W merged | `sk/wonny/scripts/merge.py:13-18,48,52` | re-merges `footage.part*/source-*/refix*` itself (relative file), adds `w,h,len` |
| W bundle copy | `sk/good-steward/scripts/bundle.sh:21-34`, `sk/wonny/scripts/bundle.sh` | `file -> assets/foot/<basename>`, copies `author,cc,licence,owner` from sidecar |
| R | `vfs/ranges.py:84-86` `key_of` | `provider` + `cid`, else `page`/`file` |
| R | `vfs/ranges.py:200-204,219,351-353` | sidecar `src_h`, `crop`, `licence` |
| R | `vfs/ranges.py:425-426` merge overlap | `src_start` or `start` (fixed today), `dur` only |
| R | `vfs/blind.py:109-118` `local` | absolute Mac path remapped only on `/assets/` or `/ai/` |
| R | `sk/good-steward/scripts/accuracy.py:97-169` (wonny same) | `file` relative to cwd, `evidence.look`, `check1`, `src_start` only, `dur` only, `cid or page`, sidecar `cc`,`licence` |
| R | `sk/good-steward/engine/lib/gfx/gs.js:291` | `cc === true && owner.length >= 10` |
| R | `sk/wonny/style/example/edit.js:30-58`, `cues.js:11,20-23` | `none,file,w,h,crop,in,speed,len`, `audio`; `J(f.file)` |
| R | doomsday job `build_edit.py:93-99` | `crop` -> writes `<file>.crop` pin `w:h:x:y` |
| R | `sk/doomsday/scripts/render_edit.py:86-111,138` | `<src>.crop` pin applied before scaling every clip |
| R | `scripts/preflight.mjs:197-217` | basenames of `file/src/...` media keys |

| # | Writer | Reader | Effect | Styles |
|---|---|---|---|---|
| F1 | `vfs/source.py:1095-1110,1124` (crop baked, file 1920x1080) | doomsday-1211 `build_edit.py:93-99` -> `render_edit.py:138` `fill()` | SILENT: crop applied twice (b010 crop 0.8 -> pin 1536:864:192:140 on an already cropped clip); 31 beats of the live render over-zoomed and off-centre | doomsday (any style that re-applies `crop`) |
| F2 | entries with `start` (gets.tsv-style, doomsday ranges 1/3/4) | `accuracy.py:168` `src_start` only (good-steward, wonny) | CRASH (gate): s0 = 0 for every such entry -> false "reuses the same footage" for 2+ beats on one source; real overlaps missed | good-steward, wonny |
| F3 | sidecar-derived entries (`src_dur`, no `dur`) | `ranges.py:426` (`dur` only), `accuracy.py:163,169` | SILENT in ranges (overlap never detected); CRASH (gate) in accuracy: `not f.get('dur')` = reuse blocker, "excerpt 0.0 s must be 1-6 s" | all ranged styles; good-steward, wonny |
| F4 | `ranges.py:412` join(job, file) with job as given (`.`) on Windows -> `.\\assets/foot/b001.mp4` | `accuracy.py:97` (cwd-relative exists), `blind.py:113` (no `\` remap), Mac/pod readers | CRASH (gate): "file not found" / "MISSING FILE" when run from another cwd or machine; doomsday's `build_edit.py:96` already works around it with `.replace('\\','/')` | all |
| F5 | range protocol entries (no `check1`, no `evidence.look`; `vfs/SKILL.md` step 3 does not ask for them) | `accuracy.py:103-109` | CRASH (gate): every ranged beat blocked by `accuracy.py check` although `ranges.py check` passed | good-steward, wonny |
| F6 | `ranges.py check` fallback `{fallback, extend}` (no file; 22 in doomsday-1211) | `sk/good-steward/scripts/bundle.sh:25` `f['file']` | CRASH `KeyError 'file'` (skips only `none`) | good-steward |
| F7 | sidecar has `author`, never `owner` (`source.py:1121`) | `good-steward/bundle.sh:28-30` copies `owner`; `gs.js:291` needs `owner` | SILENT: every CC clip gets the standard-licence zoom/grade/brackets (93/177 entries in the 12-03 kit) | good-steward (+ kits) |
| F8 | sidecar `id`; agents write `cid`; `ranges.py claim` CLI takes a URL | `ranges.py:86` (`cid` else page), `accuracy.py:166` (`cid or page`) | SILENT: one source under two keys (`commons:x` vs page URL) -> repeat limit (#201) bypassed | all |
| F9 | `ranges.wj` UTF-8 `ensure_ascii=False` (titles with `’`, Chinese captions) | `accuracy.py:75,125,192,195,203`, `wonny/merge.py:10,15,52` `open()` without encoding (no `-X utf8` re-exec) | CRASH on Windows: UnicodeDecodeError / UnicodeEncodeError | good-steward, wonny |
| F10 | `ranges.py merge` (no w/h/len) | `wonny edit.js:49-50` | SILENT if `merge.py` is skipped: vertical posts full-frame, punch-in `len` 0 | wonny |
| F11 | absolute `file` (vfs merge) | `wonny cues.js:21` `J(f.file)` | SILENT: clip audio dropped outside the bundle | wonny |
| F12 | `wonny/scripts/songcheck.sh:13,18` keys by file basename | `wonny cues.js:16,20` looks up by beat id | SILENT: any clip not named `<beat>.mp4` stays muted | wonny |
| F13 | `style-kits/_good-steward/*/job/footage.json` (264 + 37 `/Volumes/KIOXIA/...` paths), `job/edit.js:8` `process.env.HOME` | kit `edit.js:779` | CRASH off the original Mac (ENOENT; `HOME` undefined in Windows node) | kits |

**Fix:** one entry schema in `vfs/jobfiles.py` `load_footage(job)` / `save_footage(job, d)`:
`{file: job-relative POSIX path, provider, source_id, page, src_in, src_dur, crop_baked: bool, crop, licence, author,
cc, kind: clip|still|card|ai|host_cover|fallback, drawn?, extend?, montage?, screen?, evidence?, check1?}`; the loader
maps the old names (`cid|id -> source_id`, `start|src_start -> src_in`, `dur|src_dur -> src_dur`, backslashes ->
`/`), resolves `file` against the job folder, and reads with `encoding='utf-8'`. ranges.py, accuracy.py, blind.py,
both merge.py, bundle.sh python blocks and the .mjs twin for edit.js/cues.js use it. Rename the sidecar's
`author` reader in gs.js to the schema's field, and make `crop_baked` stop re-cropping in render_edit.

## 3. gets.tsv

| Role | File:line | Shape |
|---|---|---|
| W | `vfs/source.py:1285-1287` (`batch --no-fetch`) | `beat \t abspath(cands.json) \t index \t start \t dur \t (empty crop)` |
| W | range agents by hand (`vfs/SKILL.md` step 1) | same 6 columns; doomsday-1211 used job-relative `cands/s1/pool.cands.json` |
| R | `vfs/ranges.py:212-235` `fetch_rows` | 6 columns padded, last line per beat wins, `cands/` remap for foreign absolute paths |
| R | `vfs/ranges.py:290-295` `stage` | column 2 shipped if it exists |

| # | Writer | Reader | Effect | Styles |
|---|---|---|---|---|
| G1 | `source.py:1287` on Windows: `E:\...\cands\s1\b001.cands.json` | `ranges.py:223-225` on the pod (remap needs `cands/`; `rjson` before the `try`) | CRASH: FileNotFoundError ends the whole range stage | all, Windows machines |
| G2 | hand-written relative path | `ranges.py:223` resolves against the process cwd first | LATENT: works only through the remap; a path without `cands/` (e.g. `pool.json`) fails | all |

**Fix:** `jobfiles.read_gets(job, k)` / `append_get(...)` writing job-relative POSIX paths and resolving them
against the job folder (never cwd); wrap the per-row `rjson` in the existing try.

## 4. verdicts*.json, check.json, scan.json

| File | Writer | Readers | Shape |
|---|---|---|---|
| `qa/range-k/verdicts.json`, `verdicts.<time>.json` | blind subagent from `vfs/blind.py:96` prompt | `ranges.py:163-168,355-359`, merge `:442,449` -> `qa/blind/verdicts.json` | `{beat: {verdict, score, issues}}` |
| `qa/render/verdicts.<k>.json` | render-audit subagents (vf-workflow :50) | `accuracy.py check --verdicts` (:74-76) | same |
| `qa/range-k/check.json` | `ranges.py:389-391` | none (report only) | `{range, span, drawn_s, ai_s, caps, pass_mark, blockers, fallbacks}` |
| `qa/range-k/scan.json`, `qa/scan.json` | `ranges.py:258-274`, merge `:443,450` | `ranges.py:360-370`, `accuracy.py:100` | `{beat: {shots, blur, lines, screen, w, h}}` |

| # | Writer | Reader | Effect | Styles |
|---|---|---|---|---|
| V1 | LLM-written verdicts (score `"4/5"`, list-of-objects file, `issues` as list) | `ranges.py:358` `int(score)`, `accuracy.py:75` `.items()`, `:158` `int(score)` | LATENT CRASH: ValueError / AttributeError on a malformed but plausible file | all |

check.json and scan.json: one writer, matching readers (no mismatch).
**Fix:** `jobfiles.load_verdicts(path)` validating against `verdicts.schema.json` (score int 1-5) and printing the
offending beat instead of a traceback; the VERIFY prompt names the schema file.

## 5. words.json / w.json and the voice file

| Role | File:line | Shape / location |
|---|---|---|
| W | canvas `sk/*/scripts/prepare_voice.mjs:33,36-39` (23 identical copies) | `voice.wav`, `w.json` (raw whisper ms), `words.json` `[[t0,t1,"w"]]` seconds, at the given dir |
| W | `sk/{gta,aviation,paper-style}/scripts/prepare_voice.py:99-113,300` (doomsday uses gta's) | `voiceover.wav`, `analysis/words.json` `[{w,s,e,i}]`, `parts/`, `parts.json` |
| W | `fb.mjs:194-199` `vf stage voice` | job root |
| W | `fb.mjs:241-250` `vf stage clean --voice` | `<job>/voice/` (doomsday-1211: `voice/voiceover.wav`, `voice/analysis/words.json`) |
| R | `sk/*/engine/lib/util.js:46-47` `words()` (24 copies), `wonny/hostplan.py:18`, `washington-minutes/splice.mjs:49-50` | triples, job root |
| R | `sk/doomsday/scripts/render_edit.py:6,63,625` | `[{w,s,e}]` at edit.json's `words` |
| R | `fb.mjs:270-281` soundStage | `voice.wav` at root or `voice/` |
| R | bundle.sh: agent-flappy:13, meidastouch:11, oversimplified:14, the-washington-chronicle:13; wonny:41-42 | root `words.json` / `voice.wav` (`set -e` cp) |
| R | gta/aviation/paper `new_run.py:107`, `finish_part.py:61`, `join_parts.py:35` | root `voiceover.wav`, `parts/`, `analysis/` |
| R | `renderer/agent/checks.ts:187-191` | shallowest `voice|voiceover.(wav|...)` in the bundle |

| # | Writer | Reader | Effect | Styles |
|---|---|---|---|---|
| W1 | `vf stage clean --voice` -> `voice/` | the 4 bundle.sh `cp $J/words.json`, wonny bundle.sh:41 `voice.wav` | CRASH (`set -e`), avoided only by a manual `cp host/voice/* .` (wonny SKILL.md:81) | agent-flappy, meidastouch, oversimplified, the-washington-chronicle, wonny |
| W2 | `fb.mjs:239-244` puts gta-style output in `voice/` | `docs/host/README.md:35` `cp voice/* ..` (no `-r`) -> `new_run.py:107` | CRASH "No prepared part" (parts/ and analysis/ never reach the root) | gta, aviation, paper-style (talking head) |
| W3 | none: englishman has no `prepare_voice.*` | `sk/englishman-in-new-york/SKILL.md:42` prescribes `vf stage voice` -> `fb.mjs:182` | CRASH (throws before the stage) | englishman-in-new-york |
| W4 | `prepare_voice.py` `[{w,s,e}]` | `util.js words()`, `hostplan.py:18` (triples) | LATENT CRASH (objects are not iterable as arrays) | canvas styles fed a gta/doomsday voice |
| W5 | `prepare_voice.py` dict shape | `washington-minutes/splice.mjs:50` `w[0]` | SILENT: every word dropped, `words_sb.json = []` | washington-minutes |
| W6 | `splice.mjs:47,51` writes `voice_sb.wav`, `words_sb.json` | `fb.mjs:281` mixes `voice.wav`, `bundle.sh:19` ships `words.json` | SILENT: spliced soundbites never reach the video | washington-minutes |
| W7 | kit `_good-steward/2026-12-03/job-cloud/job/` (no words.json) | its `edit.js:758` | CRASH ENOENT on the pod | kit |
| W8 | `prepare_voice.py:222` `words.srt` at run root | paper `engine/render.js:28`, aviation `engine/lib/kit.js:24` (next to the project file) | SILENT: empty word list when the project sits in `work/` without a copy | paper-style, aviation |

**Fix:** one voice layout and one words shape: `vfs/jobfiles` `voice_paths(job)` (looks in root then `voice/`, returns
`{voice, words}`), and `load_words(job)` returning `[{w, t0, t1}]` from either writer; `clean --voice` writes to the
root (or every reader uses `voice_paths`). util.js `words()` and render_edit.py call the twin loaders.

## 6. cues.js / edit.js / edit.json / plan.json / scene_plan.json

| File | Writer | Reader | Shape |
|---|---|---|---|
| cues.js dialect A | job (agents) | sound.js: agent-flappy, atrium, born-in-lore, consumer-exposed, critical-latitude, fathom, good-steward, neo, oversimplified, steve-talks-food, tactical-genius, the-good-steward, the-washington-chronicle, toyautopsy, wonny | `{duration, music[], sfx[], clips?}`, cue `{f,t,from,dur,db,fin,fout,loop}` |
| cues.js dialect B | job | sound.js: coldfusion, inside-the-ranks-usa, magnates-media, the-ruling-room, usa-counts, washington-minutes, wendover-productions | `{duration, voiceLufs, cues[{..., lufs, hp}]}` |
| cues.js dialect C | job | meidastouch sound.js:75-95 | `{duration, voiceLufs, roomLufs, room[]}` |
| edit.js | job | each `engine/render.js` `require(edit).build()`; `preflight.mjs:88-110` load test | `{duration, shots[], gfx[]}` per engine |
| edit.json (doomsday) | job `build_edit.py` | `render_edit.py:621-751`, `fb.mjs:45-83` | render_edit header :3-25 |
| scene_plan.json | `fb.mjs:128-131` `footagePlan`, `engines/flat2d/tools/build-package.mjs:65-79` | `control-plane/src/plan.ts`, `engines/flat2d/tools/qa.mjs:109-150` | `{style, fps, resolution, scenes[{n, template, props, duration_s, narration, transition}]}` |
| paper `speakers.json`, `cards.json`, `cues.json`, `parts.json` | `make_voice.py`, `new_run.py`, run, `prepare_voice.py:234` | `mix_audio.py`, `join_parts.py`, `qa_sheet.py`, `new_run.py:167` | consistent |

| # | Writer | Reader | Effect | Styles |
|---|---|---|---|---|
| C1 | `sk/good-steward/style/example/cues.js:5-9` (2 music cues) | `sk/good-steward/engine/sound.js:81` throws on music | CRASH for anyone copying the example | good-steward |
| C2 | `sk/wonny/style/example/cues.js:10-21` reads beats/footage/songcheck/clips | `fb.mjs:280` soundStage ships only cues.js, voice.wav, audio, edit.js | CRASH ENOENT under `vf stage sound` (works only inside bundle.sh) | wonny |
| C3 | `sk/toyautopsy/style/example/cues.js:6` requires edit.js -> `$HOME/.claude/skills/toyautopsy/engine/lib` | `fb.mjs:281` sets `HOME=$VF_BUNDLE/with/home` | CRASH MODULE_NOT_FOUND, yet toyautopsy SKILL.md:68 prescribes `vf stage sound` | toyautopsy |
| C4 | dialect A cues | dialect B sound.js (and B -> A) | LATENT CRASH (`C.cues` undefined / `NaNdB`) | cross-style copies |
| C5 | empty `music`/`sfx`/`cues` arrays | sound.js without an empty guard (atrium :63, steve-talks-food :74, 9 others, all B except the-ruling-room) | LATENT CRASH `amix=inputs=0` | see list |
| C6 | cues with `music`/`sfx` | meidastouch sound.js (reads `room` only) | SILENT: music and sfx dropped | meidastouch |
| C7 | paper `audio/README.md:102` allows a flat cues list | `join_parts.py:71`, `mix_audio.py:205` `['type']` | LATENT CRASH KeyError | paper-style |
| C8 | gta `prepare_voice.py:29`, `new_run.py:115`, `finish_part.py:85,90`, `join_parts.py:44-67`, `cut_clips.py:55` (30 fps) | `style/quality/quality.json` 60 fps -> `check_final.py:62,120-122` | SILENT wrong lengths for 60 fps kit jobs, and check_final fails every gta part | gta |
| C9 | (no writer) `shot-plan.json`; `check_plan.py:85-86` `a["end"]` | gta check_plan | LATENT CRASH KeyError / always "no shot plan" | gta |
| C10 | `check_final.py:144` always `final-check.json` | `deliver.py:28-43` | CRASH (refusal): FINAL and B-ROLL in one folder overwrite each other's check | gta |
| C11 | `paper-style/SKILL.md:106` stage `--only voiceover.wav,parts.json,parts` | `join_parts.py:62,96` (speakers.json, analysis/words.json) | CRASH FileNotFoundError on the pod join | paper-style |

**Fix:** a `cues.schema.json` with one dialect (A plus optional `lufs`) and a `jobfiles.mjs` `loadCues()` that
accepts A/B/C and returns the canonical form; every sound.js uses it and guards empty buses. Stage commands get their
shipped-file list from the same schema (what the cues/edit/joins read).

## 7. ingest.json, host/cuts.json, edl.json, review.md, sources.ledger.jsonl, HANDOFF.md

| File | Writer | Reader | Shape |
|---|---|---|---|
| ingest.json | `scripts/vf.mjs:421-441` | `vf.mjs:425`, `fb.mjs:254` | `{"drive:<id>"\|url: {take\|take.vfpartNNN: {sha256, size}}}` |
| host/cuts.json | `sk/wonny/scripts/hostplan.py:113-160`, agents per docs/host | `scripts/host.py:57-66,173-263,347`, `renderer/agent/checks.ts:194-201`, `preflight.mjs:289-381`, `vf.mjs:102-106` | `{mode, camera, scale, face, rules, segments[{start,end,line,scale?}], overlays[{t0,t1,png}]}` seconds on the voice timeline |
| edl.json | `host.py:890-892`, `slipcut.py` | `host.py:80-99,821-824,927`, `hostplan.py:21`, `vf.mjs:110` | `{pacing, keep[[a,b]] raw-take s, retakes, lowconf, chunks[[t0,t1,text]], slips?}` |
| review.md | `host.py:780-898` | people / agents only | text |
| sources.ledger.jsonl | `vfs/ranges.py:126-127` | `ranges.py:105-113` | `{beat, key, range, t}` per line |
| HANDOFF.md | agents from `sk/vf-workflow/SKILL.md:87` template | `vfs/ranges.py:42` (`^Style:`), `:150` (`Length: mm:ss (S s)`) | text |

| # | Writer | Reader | Effect | Styles |
|---|---|---|---|---|
| H1 | template `vf-workflow/SKILL.md:87` `Length: <mm:ss>`; doomsday-1211 `Length: 22:46 (22:39 VO + 2 film inserts)` | `ranges.py:150` regex needs `(S s)` | SILENT: never matches; falls back to the last beat's end, so caps and the last range's span ignore a host ending or inserts | all ranged styles |
| L1 | `ranges.py claim` with a page URL (doc step 2 says `provider:id`) | `ranges.py:371-373` claims `provider:cid` | SILENT for non-YouTube: two ledger keys for one source (see F8) | all |

ingest.json, cuts.json, edl.json, review.md: single writer, matching readers (no mismatch found).
**Fix:** HANDOFF keeps prose only; machine fields move to `job.json` (`{style, length_s, talking_head, title}`)
read by `jobfiles.job_meta(job)` (ranges `skill_dir`/`length_of` first, HANDOFF regex as fallback). The ledger key
goes through the same `source_key(entry)` the footage loader uses.

## 8. Not verified / notes

- `renderer/agent/checks.ts:187-191` aligns the render with `voice/voiceover.wav`; doomsday renders with inserts
  (6.6 s of gaps) differ from that track after the first insert. I did not check whether the A/V offset check then
  reports a false offset.
- `accuracy.py render` samples frames at beat `t0/t1` (VO time); a style that inserts gaps (doomsday inserts) would
  audit the wrong frames after the first insert. doomsday does not use accuracy.py today.
- `sk/meidastouch/scripts/bundle.sh:8-15` never creates `$B/job` (not a format issue; `cp` fails on a fresh folder).
- `paper qa_sheet.py:54` macOS-only font; gta/aviation `finish_part.py:87` spec compare without `.strip(",")`.

## Recommended single fix (all files)

Add `~/.claude/skills/vf-source/scripts/jobfiles.py` (+ `jobfiles.mjs` for edit.js/cues.js/sound.js) as the only
reader/writer of shared job files, with JSON schemas in `docs/schemas/` (`beats`, `footage-entry`, `sidecar`,
`words`, `verdicts`, `scan`, `cues`, `cuts`, `edl`, `job`). Loaders accept every legacy shape listed above, return the
canonical one, read and write UTF-8, store job-relative POSIX paths and resolve them against the job folder; writers
validate against the schema before saving. Then: replace each reader row above with the loader, add a
`vf check-job <dir>` that validates every file in a job folder against the schemas (run it in preflight and in
`ranges.py check/merge`), and add a selftest that pairs every writer's sample output with every reader.
