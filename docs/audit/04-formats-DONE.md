# 04 formats fixes: what changed and how it was tested (2026-12-11)

Scope: the style skills' files in `~/.claude/skills` (not vf-source, not doomsday/gta/paper render code). Nothing
committed (team key); skill files sync by themselves. jobs/doomsday-1211 read only (entry shapes used as fixtures).
**Shared loader:** `vf-source/scripts/jobfiles.py` does not exist and 02-sourcing-DONE.md names no API, so the same
rules are applied locally in each reader: both beats.json shapes, `src_start|start`, `dur|src_dur` (sidecar as last
resort), `cid|id|source_id`, paths resolved against the job folder (backslashes, `./`, foreign absolute paths remapped
at `/assets/`), UTF-8 everywhere. When jobfiles lands, these helpers (`load_footage`, `local`, `source_key`,
`load_verdicts` in accuracy.py; `readBeats`/`local` in the wonny example) are the places to swap for it.
Originals of every edited file: `C:\Users\palal\AppData\Local\Temp\claude\s\780181012227\scratchpad\fix\` (`*.orig.*`,
`orig-th\`), fixtures in the same folder (`job\`, `wjob\`, `thjob\`, `gjob\`, `deliv\`, `vj\`).

## Changes

| Audit id | Fix | Files |
|---|---|---|
| F2, F3, F4, F5, F8, F9, V1, F6 (accuracy) | `accuracy.py` (both styles): `load_footage()` normalises every entry (in-point from `src_start`, `start` or the sidecar; length from `dur`, `src_dur` or the sidecar; `cid` from `cid`/`id`/`source_id`), `local()` resolves `file` against the footage.json folder (not the cwd; `.\\assets/..`, `/Volumes/...` and pod paths remapped), `source_key()` gives one key per source (YouTube id from the page when no cid), `load_verdicts()` accepts a list-shaped file and `score()` reads `"4/5"`; every JSON read is UTF-8 and stdout/stderr are UTF-8. Range-protocol entries (no `evidence` block) no longer need `check1`/`evidence.look` (blind verdict + scan are their checks; an EXACT beat gets a warning); an explicit `check1` other than pass, or a manual entry with `evidence` but no look/check1, still blocks. Fallbacks `{fallback, extend}` (with or without `none`) pass when the extended beat has a file (good-steward had no fallback branch; wonny also accepts `extend`). | `good-steward/scripts/accuracy.py`, `wonny/scripts/accuracy.py` |
| B2, F9 | `merge.py`: both beats shapes (t0/t1 from start/end), UTF-8 read/write, `file` resolved like above and written job-relative POSIX, `src_start`/`dur` filled from `start`/`src_dur`, UTF-8 console. | `wonny/scripts/merge.py` |
| B3, B4, F10, F11, F12, C2 | wonny example `edit.js` and `cues.js`: `readBeats()` (both shapes), `local()` for `file` (absolute, backslash, foreign paths); edit.js measures w/h/len with ffprobe when merge.py was skipped; cues.js looks songcheck up by clip file name (what songcheck.sh writes) then beat id; cues.js under `vf stage sound` (no beats/footage shipped) now stops with the exact `vf stage ... --only cues.js,voice.wav,beats.json,footage.json,songcheck.json,assets` command instead of ENOENT; SKILL.md step 6 says the same. | `wonny/style/example/{edit,cues}.js`, `wonny/SKILL.md` |
| 01 #7, C3 | 26 example scripts resolve the engine as: `$<STYLE>_ENGINE`, then `<edit dir>/../engine/lib` (bundle), `<edit dir>/../skill/engine/lib` (`vf stage`), `$VF_BUNDLE/skill/engine/lib`, then `$HOME` or `os.homedir()` (Windows node has no HOME). One line, so every bundle.sh `sed 's#^const E = .*#...#'` still works. This also fixes toyautopsy's cues.js under `vf stage sound` (it requires edit.js). | `*/style/example/edit.js` (21 skills) + agent-flappy/born-in-lore/oversimplified `edit-round0.js`, critical-latitude `showcase.js`, washington-minutes `families.js` |
| W1 | bundle.sh: `jf()` finds `words.json` / `voice.wav` in the job root, `<job>/voice/` or `<job>/host/voice/` (fails the bundle with all three paths named); the `J('...')` copy loops of good-steward and wonny use the same fallback; wonny's pod-mix branch takes voice.wav from there. | `agent-flappy`, `meidastouch`, `oversimplified`, `the-washington-chronicle`, `good-steward`, `wonny` `scripts/bundle.sh` |
| 04 §8 note | meidastouch bundle.sh now creates `$B/job/assets`, `$B/job/audio`, `$B/style` (it copied into a folder it never made). | `meidastouch/scripts/bundle.sh` |
| F6, F7, F9, F4 (bundle) | good-steward and wonny bundle.sh footage block: skips cards and fallbacks (no file), UTF-8 read/write (`ensure_ascii=False`), resolves `file` like accuracy.py, names every missing file instead of a traceback, and fills `owner` from the sidecar: `owner`, else for a CC upload (`cc: true`) the sidecar's `author` (vf-source never writes `owner`; see "Owner decisions"). | same two bundle.sh |
| C1 | good-steward example cues.js: `music: []` (sound.js refuses music, pref #88), sfx example built with `J()` next to the file. | `good-steward/style/example/cues.js` |
| W2, C11 | gta / aviation / paper-style `new_run.py`, `finish_part.py`, `join_parts.py`: `voice_root(job)` finds `voiceover.wav`, `parts/`, `parts.json`, `analysis/` in the job root, `voice/` or `host/voice/` (outputs stay in the job root); paper's `speakers.json` from either place. SKILL.md join commands now ship `voice,host/voice` too, and paper's ships `analysis,speakers.json` (C11; missing names are skipped by `--only`). | 9 scripts + `gta`, `aviation`, `paper-style` `SKILL.md` |
| W3 | englishman-in-new-york gets `scripts/prepare_voice.mjs` (the identical copy the 23 canvas skills use; its util.js reads the `[[t0,t1,w]]` words it writes), so `vf stage voice --skill englishman-in-new-york` (SKILL.md step 2) builds. | `englishman-in-new-york/scripts/prepare_voice.mjs` (new) |
| C10 | gta `check_final.py` writes `<stem>.final-check.json` (plus `final-check.json`, the latest); `deliver.py` already reads the per-stem file first, so FINAL and B-ROLL in one folder no longer refuse each other. | `gta/scripts/quality/check_final.py` |
| C8 | gta frame rate is one per-job value: `prepare_voice.py` uses `GTA_FPS` (default 30, unchanged) and writes it to `parts/partNN/FPS` and `parts.json`; `new_run.py`, `finish_part.py`, `join_parts.py` read it back (`part_fps`, old jobs = 30) instead of a hard-coded 30; join refuses parts with mixed rates. A 60 fps job (`GTA_FPS=60`) now gets correct lengths end to end. | `gta/scripts/{prepare_voice,new_run,finish_part,join_parts}.py` |

## Tests (local fixtures only; no pods, no credits)
- accuracy.py check, both styles x both beats shapes, footage with `start`+`dur`, `src_start`+`src_dur`, a `.\\assets`
  path, a `/Volumes/...` path resolved through its sidecar, a fallback `{none, fallback, extend}`, score `"4/5"`, Chinese
  and curly-quote titles, run from another cwd: **accuracy OK** (old code: ValueError on "4/5"; with int scores 11
  blockers: file not found x3, no look x3, check1 x3, "excerpt 0.0 s" x2). Overlapping in-points on one source given as
  `cid` vs page URL: **BLOCKER reuses the same footage** (old: two keys, missed). Manual entry with `evidence` but no
  look/check1: still blocked.
- wonny merge.py on the planner `{"beats": [...]}` shape with mixed entries: footage.json written with job-relative
  paths, w/h/len, src_start/dur filled (old: `KeyError 't1'`). Example cues.js/edit.js on the same job: 2 clip cues,
  3 shots, vertical post -> blurfit; on raw ranges footage (no w/h, foreign paths) edit.js measures and resolves them
  (old: cues "beats is not iterable", edit 1 shot = black). cues.js in a stage-sound layout: the clear error.
- Engine resolution: all 26 scripts evaluated in 3 layouts (bundle with HOME=/nonexistent, vf stage with HOME=with/home,
  local job with HOME unset): 78/78 correct; `node --check` on every example script. toyautopsy cues.js loads in a
  `job/` + `skill/engine` stage layout with HOME pointing at an empty folder.
- bundle.sh: `bash -n` on all six; `jf` finds root, `voice/`, `host/voice/` and stops the bundle (`set -e`, exit 1)
  when absent; the good-steward and wonny footage blocks run on the fixture (fallback skipped, foreign path copied,
  CC sidecar `author` -> `owner`; old block: FileNotFoundError on the foreign path).
- gta/aviation/paper join_parts and finish_part find `voice/parts/part01` (old join: no parts, ffmpeg concat error).
  gta join with two 120-frame parts at `FPS` 60 + a 4 s voice: FINAL-with-voice.mp4 60/1, 240 frames, 4.000 s.
- gta deliver: with per-stem checks both FINAL and B-ROLL are DELIVERABLE; the old shared file refuses FINAL.
- englishman: `voiceStage(... skill englishman-in-new-york)` builds (old: throws "has no prepare_voice").
- good-steward sound.js with the new example cues and a 5 s test voice: `audio/bed.wav` + `mix.wav` (195.0 s); the old
  example cues stop with "good-steward has no music (owner pref #88)".

## Owner decisions / not done here
- **`owner` from a CC `author`:** bundle.sh now treats a CC upload's uploader (sidecar `cc: true`, `author`) as the
  verified owner, so such clips play clean in good-steward (`G.youtubeLook`, still needs >= 10 characters). If the
  owner wants a re-upload check first, vf-source should write `owner` only after that check and the bundle line goes.
- **gta 30 vs 60 fps:** quality.json demands 60 ("only the owner lowers it") but the approved-look renderer
  (`style/approved-look/code/js/core.js` FPS = 30, render code owned elsewhere) and the default stay 30, so
  check_final still fails 30 fps gta parts. Either the owner approves 30 for gta, or the renderer moves to 60 and the
  pipeline runs with `GTA_FPS=60` (now consistent end to end).
- Repo files (not mine): `docs/host/README.md:35` `cp voice/* ..` (no `-r`) is no longer needed for gta/aviation/paper
  but still breaks parts/analysis copies; `scripts/footage-bundle.mjs` soundStage could ship beats/footage/songcheck.
- Not in this brief: B1 (source.py batch), B5 (hostplan beats.draft.json), F1 (doomsday double crop), G1/G2, H1/L1,
  W4-W8, C4-C7, C9, F13/W7 (kits).

## Per-style readers switched to jobfiles (2026-12-11)
State found: the 04 agent had already pointed these readers at `vf-source/scripts/jobfiles.{py,mjs}` after the table
above was written (its pre-jobfiles copies: `...\780181012227\scratchpad\fix2\*.pre-jobfiles`), but every one of them
**stopped** (`sys.exit` / `throw` / `exit 1`) when jobfiles was missing. Now each one falls back to its own local copy
of the same rules (the exact pre-jobfiles helper code), so an older vf-source or a pod stage built without
`--with ~/.claude/skills/vf-source=vf-source` behaves as before instead of breaking. Originals of this pass:
`C:\Users\palal\AppData\Local\Temp\claude\s\969092034584\scratchpad\styleswitch\` (same relative paths).

| File | jobfiles used for | Fallback when jobfiles is missing or does not load |
|---|---|---|
| `good-steward/scripts/accuracy.py`, `wonny/scripts/accuracy.py` | `load_beats` (+`rj`), `resolve` in `local()`, `norm_entry` in `norm_footage()`, `source_key`, `load_verdicts` | `_jobfiles()` looks in the vf-source the source.py shim found, `$VF_SOURCE_DIR`, `$VF_BUNDLE/with/vf-source`, `~/.claude/skills/vf-source`; none (or a broken copy, with a `warn:` line) -> `JF = None` and each helper runs its pre-jobfiles body |
| `wonny/scripts/merge.py` | `load_beats`, `resolve`, `rel` | same search (`$VF_SOURCE_DIR`, `$VF_BUNDLE/with/vf-source`, sibling skill, `~/.claude/skills/vf-source`); `JF = None` -> local `load_beats`/`local`/`rel` |
| `good-steward/scripts/bundle.sh`, `wonny/scripts/bundle.sh` | footage block `local()` (`resolve`) | no vf-source found: a `warn` on stderr instead of `exit 1`; the heredoc gets an empty path, `JF = None`, local `local()`. wonny ships `with/vf-source/scripts/jobfiles.mjs` only when it has one |
| `wonny/style/example/edit.js`, `cues.js` | `readBeats` (`loadBeats`, `readJson`), `local` (`resolvePath`) | still a synchronous `require()` of the ES module (Node >= 22.12; the engine requires these CommonJS files in one pass, so no top-level `await import`), now in `try`: no vf-source or a failed load (older Node, broken copy; one `warn` line) -> `JF = null`, local `readBeats`/`local` |

Pod stages: the only stage that runs these readers on a pod is wonny SKILL.md step 6 (`vf stage ... --only cues.js,...`),
which already passes `--with ~/.claude/skills/vf-source=vf-source`; the render bundle ships jobfiles.mjs itself
(bundle.sh). accuracy.py / merge.py run on the Mac; good-steward's example cues/edit do not read job files through
jobfiles. No stage command needed a change.

Tests (fixtures of this report, `...\780181012227\scratchpad\fix\`; harness = the 04 agent's `fix2/run.sh` with the
skills root, the bundle VFS and the output folder as parameters: `...\969092034584\scratchpad\sw\run.sh`):
- `bash run.sh jf` (live skills, jobfiles present): every accuracy (16), merge, example edit/cues (merged + raw), stage
  error and bundle-block output identical to the 04 agent's `out-post` except the paths and the newer vf-source
  blind prompt (MONTAGE line).
- `HOME=<fakehome> USERPROFILE=<fakehome> SK=<fakehome>/.claude/skills VFSX="" bash run.sh nojf` (a skills tree whose
  vf-source is the pre-jobfiles copy from `scratchpad\backup\vf-source`, no jobfiles anywhere): every accuracy, merge,
  example, bundle-block and footage.json output identical to `jf` (accuracy OK x6, overlap blocker x4, manual-entry
  blocker x4, wjob blockers; merge 4 entries + fallback warning; bundle copies b1/b2/b4 and names the 3 missing files);
  only the blind sheets differ (the old blind.py's Windows drawtext bug, fixed in vf-source since, not these readers).
- Broken copy (`VF_SOURCE_DIR` -> a folder with a syntax-error jobfiles.py/.mjs): merge.py warns and writes the same
  footage.json as `jf`; edit.js/cues.js warn and give the same 2 clip cues / 4 shots.
- bundle.sh head (VFS search + jobfiles.mjs copy) under `set -euo pipefail`: real HOME ships `with/vf-source`; a HOME
  without vf-source warns and goes on. `bash -n` both bundle.sh, `py_compile` all three .py, `node --check` both .js.
