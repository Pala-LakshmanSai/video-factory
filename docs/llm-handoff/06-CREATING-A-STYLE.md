# 06 — Creating and refining a style (as the repo actually does it)

Sources: `docs/prompts/CHANNEL_CLONE.md` (the process that built fathom, 7 rounds), `docs/prompts/STYLE_CREATION.md`,
`docs/prompts/STYLE_REFINEMENT.md`, `docs/KIT_WORKFLOW.md`, CLAUDE.md, the live prefs, the skills in
`~/.claude/skills/*/`, and the logs in `style-kits/_refine/<id>/<date>/` (SUMMARY.md / LOG.md / round*.md).
The prompts are paste-ready; this file explains them. When this file and a live pref disagree, the pref wins.

## 0. Pick the build type

| Build | When | Where |
|---|---|---|
| **Skill style** (default for a channel clone) | every video needs its own cast, sets, footage or heavy custom animation | `~/.claude/skills/<id>/` (synced by `vf`, not git) |
| Registry style | the look is pure fixed templates (text, charts, stock cards) | `renderer/styles/<id>/` + `docs/styles/<id>.md` + `packages/contract/src/styles.ts` (git) |
| flat2d look | a flat 2D kit look (stickman/gta/kurg family) | `engines/flat2d/looks/<kit>.json|.js` (docs/ENGINE_FLAT2D.md) |

Style id: channel display name, lowercase-with-dashes, without "official/channel/tv/youtube"
(e.g. "Fathom Explores" → fathom-explores; in practice several ids are shortened, e.g. `fathom`). Stop if it exists.

## 1. Ground yourself

```bash
node scripts/vf.mjs pull
node scripts/vf.mjs prefs            # global prefs are hard rules for the new style too
node scripts/vf.mjs status           # sync roots, pending changes, conflicts
```
Read CLAUDE.md, docs/SYNC.md, docs/KIT_WORKFLOW.md ("Footage styles on RunPod", "Pod stages"), docs/styles/footage.md,
and one finished skill end to end: `~/.claude/skills/fathom/` (SKILL.md, style/BRAND.md, style/PROMPTS.md,
style/example/, engine/, scripts/) + `style-kits/_refine/fathom/*/SUMMARY.md`. For a host-led style also
`~/.claude/skills/good-steward/` or `wonny/` and docs/host/. For a footage-led style read `~/.claude/skills/vf-source/SKILL.md`.

## 2. Analyse the reference channel (measure, don't skim)

- Pick its 6 most-viewed long videos (+2 recent if the look changed). Download (work folder outside git, never republish):
  `node renderer/tools/lab.ts refs <CHANNEL> --top 6 --first 100000` (or yt-dlp). For a quicker study
  `--top 5 --first 600`. The `youtube-video-style-analyze` skill can add a Gemini breakdown.
- Frame sheets: one frame every 3 s over the whole video, full frames at each cut in the first 60 s and at each new
  graphic. `node renderer/tools/lab.ts compare --sample <ref.mp4> --refs <refs dir> --out <log>/refs-study`
  (side-by-side.jpg, hooks-first-12s.jpg, report.md). Read the captions (script voice, wpm).
- Numbers with ffmpeg — the skills' `scripts/metrics.py <video> [start] [dur]` prints JSON of exactly these
  (e.g. `~/.claude/skills/usa-counts/scripts/metrics.py`, also in the-ruling-room, magnates-media, atrium,
  agent-flappy, the-washington-chronicle, englishman-in-new-york):
  - picture: mean luma, contrast (YHIGH−YLOW), saturation on keyframes (`-skip_frame nokey`, `signalstats`);
  - pacing: `select='gt(scene,0.2)'` cuts/min, s/shot mean/median/sd;
  - loudness: `ebur128` integrated LUFS + LRA;
  - mix: demucs voice/bed split, bed LU under voice, bands (lowpass 150 / bandpass 600 / highpass 3000 + volumedetect);
  - host layer (pref #109) if the channel has a presenter: host share %, returns/min, run mean/sd, cutaway runs,
    wide vs punch-in, framing, grade, overlays.
- Picture-source mix (pref #114): % real footage / photos / archive / documents / drawn / 3D / AI-looking.
  It decides the sourcing: a real-footage channel gets real footage (vf-source), no Kie.
- All compute (downloads, demucs, measuring, sheets) runs on a pod with `vf stage` (pref #112/#124), e.g.
  `node scripts/vf.mjs stage --job <work> --skill <id> --cmd '["bash","../skill/scripts/round.sh","ref.mp4","ours.mp4","r1"]' --get r1`
  (exact argv per case; the pattern is `--cmd '<argv json>' --get <paths>`).

## 3. Write `style/BRAND.md` — the measured style bible

Skeleton derived from fathom, wendover-productions, inside-the-ranks-usa and wonny BRAND.md files. Every rule
checkable: hex, px, positions, seconds, LU.

```markdown
# <Name> style bible

Measured on <N> most-viewed videos of the reference channel (<channel>, <dates>, <views>): <what was measured>.
Learn the grammar; never copy their logo, sting, scripts, characters, exact frames or music. Every video designs its
own cast, props and sets (owner pref #2).

## What makes one frame recognisable
<3-6 sentences>

## Measured numbers
| video | luma | contrast | sat | cuts/min | s/shot (mean/median/sd) | LUFS / LRA | wpm | voice-bed gap |
|---|---|---|---|---|---|---|---|---|

## Picture-source mix (owner pref #114)
| source | share of runtime | how we make it |   <- real footage / photos / archive / documents / drawn / 3D / AI

## Families (look, camera, text) and their share of screen time
### 1. <family> (NN-NN %), `<engine function>`
<look, camera grammar, text rules, sizes at 1920x1080>

## Grade            <- signalstats targets; engine GRADES name
## Typography       <- identified fonts -> free OFL lookalikes in style/fonts, sizes in px
## Palette          <- hex list
## Camera and motion
## Continuity       <- hero models / sprites reused, hub sets, wide->medium->close ladders, one explainer kind
## Host layer: STRICT RULES   <- only if the channel has a presenter (pref #109 numbers)
## Pacing and structure       <- cold open, hook (first 15 s), acts, chapter cards, sting position, ending
## Sound            <- bed LU under voice, band balance, effects per minute, stings; final -14 LUFS (#72), floor #110
## Voice and script <- wpm, sentence shape, how numbers are said
## Layout rules (owner prefs #1, #92)
## Do not copy / Things that break the look
## Lessons (measured rounds; style-kits/_refine/<id>/)
```

Also, where the style uses AI stills, `style/PROMPTS.md`: per family medium, material, light, lens, DOF, framing, what
is never in the picture; test 2-3 stills per family against their frames first. Footage styles add notes such as
`style/FOOTAGE.md` / `SOURCING.md` (good-steward, wonny).

## 4. Build the engine (`engine/`) and the edit API

Copy the closest existing skill's engine and adapt (CHANNEL_CLONE step 2 copies fathom's). Typical layout:

```
engine/
  package.json        @napi-rs/canvas
  render.js           CLI: `render.js final <edit.js> <out.mp4>`, `stills <edit.js> <dir> <t...>`, `qa <edit.js>`;
                      its chunk loop MUST use the shared cache H.renderChunks (VF_CHUNKS / .vf/chunks.cjs, pref #169)
  sound.js            cues.js + voice.wav -> audio/ mix (bed level, effects, limiter to -14 LUFS)
  lib/compositor.js   evaluates an edit at any frame; GRADES; grain/vignette/bloom
  lib/media.js        FrameReader (clips, looping)
  lib/util.js         W, H, FPS, clamp, lerp, ease, rng
  lib/gfx/*.js        one module per graphic family (maps, boards, cards, crt, ...)
```

The per-video `edit.js` API (from `~/.claude/skills/fathom/engine/lib/compositor.js` header):

```js
// edit = { duration, shots: [...], gfx: [...], grain: 0.07, vignette: 0.8, bloom: 0.22, dust: 1 }
// shot = { id, t0, t1,
//   clip: 'file.mp4', src: 0, speed: 1      // video (AI clip or real footage)
//   | image: 'file.png'                      // still, moved by cam
//   | render: (ctx, lt, t) => {}             // code-drawn full frame (map, board, card)
//   cam: { from: { s, x, y, r }, to: {...}, ease },  grade: 'diorama' | {...},
//   in: { dissolve: d } | { fadeFromBlack: d },  out: { fadeToBlack: d },  dim }
// gfx = { t0, t1, z, draw(ctx, t) }          // screen-space overlays after shots
exports.build = async () => { /* optional pre-build: relief maps, routes, geo cache */ };
```
`cues.js` lists music per act (mood names from the sound library, e.g. dark_bed / tension_pulse) and effects per beat.
Other engines differ (paper-style has its own renderer; gta/doomsday are python/ffmpeg scripts; aviation uses
`engine/edit/part*.js`) — read the closest one.

`scripts/`: `prepare_voice.mjs` (whisper word timings, `--separate` demucs), `kie.mjs` (`batch img.json --conc 8`,
`credits`; key in `secrets/kie.key`, never commit), `bundle.sh <job> <job>-cloud` (engine without node_modules, fonts,
used assets, mix, `run.sh`), `check_setup.py` (OK/MISSING per tool/model/key), sourcing launchers into vf-source.

## 5. `style/source.json` — sourcing rules as data (read by vf-source)

Shape (from `~/.claude/skills/wendover-productions/style/source.json`; values vary per style):

```json
{
  "providers_default": ["youtube", "dvids", "commons", "nasa", "archive", "openverse"],
  "youtube": { "licence": "cc_first_then_any", "refuse_non_cc": false, "min_s": 1, "max_s": 10.0,
               "std_max_s": 6, "bake_look": true, "rule": "pref #164 ...", "cc_label": "...", "licence_label": "..." },
  "excerpt_kinds": ["youtube", "bilibili", "link"],
  "excerpt_audio": false,
  "output": "cover1080",
  "commons_thumb": "always",
  "credits": "full",
  "queue_gap_s": 4,
  "growfaceless": true,
  "notes": "<style>: what is the main picture source; pref #203 no credits ..."
}
```
Older skills (gta, aviation, paper-style) only have `{"footage": {"height": ..., "notes": ...}}`. Never write a
new per-style fetcher (pref #197): add `--with ~/.claude/skills/vf-source=vf-source` to stages that source.

## 6. Write `SKILL.md`

Skeleton derived from `~/.claude/skills/fathom/SKILL.md` (all 28 style skills carry the "Live owner preferences
come first" paragraph; copy it with the id changed — job sessions see live prefs only through it):

```markdown
---
name: <id>
description: Makes a <genre> video over a voiceover in the "<id>" style - <one dense sentence of the look>. Use whenever
  the user sends a voiceover or script about <topics> and wants the video, visuals or b-roll; asks for a script in this
  style; asks to change, redo or finish one of these videos; or mentions the <id> style or <Channel>.
---

# <Name>-style videos

> **Workflow (owner pref #194):** follow the `vf-workflow` skill ... each stage in a fresh subagent joined by `jobs/<job>/HANDOFF.md`.
> **No credits (owner pref #203) ...**
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER) ...**
> **Text boxes (owner pref #92, a BLOCKER like an overlap, pref #1) ...**
> **Footage sourcing (prefs #164, #166, #197):** every fetch through `vf-source` ...   (footage styles)

**Live owner preferences come first.** Before planning a video, get the owner's live preferences: the video-factory
connector's `style_guide` with style `"<id>"`, or `node scripts/vf.mjs prefs` ... save new ones with `add_preference`
or `node scripts/vf.mjs pref add <id> "<rule>"`, never only in local memory.

<2-3 lines: what the videos are; BRAND.md = bible, PROMPTS.md = recipes, style/example/ = finished sample.>

## Tools (once per machine)      <- `vf setup`, `python3 scripts/check_setup.py`, npm install, sound library, keys
## Where each step runs          <- exact `vf stage` command per step (voice, Kie, maps, stills/QA, sound) + render
## Steps
1. Voice (`vf stage voice ...`, cleaned first: `vf stage clean`, pref #192)
2. Story sheet  <job>/story.md
3. Shot list    <job>/shots.md (families, hub sets, one explainer kind, pacing from BRAND.md)
4. Assets       (code first, pref #70; hero models; Kie 1K nano-banana-2-1; sourcing via vf-source)
5. Geo          (if maps)
6. Edit         copy style/example/edit.js -> <job>/edit.js; stills + `render.js qa` on a pod
7. Sound        <job>/cues.js -> `vf stage sound`
8. Render on RunPod (bundle.sh -> vf footage -> acquire_gpu {style:"footage"} -> submit_job -> preview audit -> approve -> done)
9. Deliver      ~/Downloads/<title>.mp4 (pref #12)
## Changes      <- edit edit.js/cues.js/one asset, re-render (chunk cache re-renders only what changed)
```
Talking-head-capable styles add a "Host layer" section (docs/host/, `scripts/host.py check`, `vf footage --host`).

## 7. Example rebuild: sample over the reference's own voice

- Take the first ~3:15 (logs use 195 s) of their most-viewed video, separate the voice
  (`vf stage voice <audio> --job <work> --skill <id> -- --separate`), build our sample beat for beat over that voice
  with our own pictures. Internal only, never publish.
- Work folder `<work drive>/<id>-work/s1/` (edit.js, cues.js, assets/, audio/). Log folder
  `style-kits/_refine/<id>/<YYYY-MM-DD>/` (synced).
- Kie stills: `node scripts/vf.mjs stage --job <job> --skill <id> --only assets --cmd '["node","../skill/scripts/kie.mjs","batch","assets/img.json","--conc","8"]' --get assets --minutes 60`
- Stills / layout QA on a pod: `vf stage --job <job> --skill <id> --npm --only edit.js,assets,geo --cmd '["bash","-c","<ENGINE_ENV>=$VF_BUNDLE/skill/engine/lib node ../skill/engine/render.js stills edit.js chk <t...>"]' --get chk`
- Sound: `node scripts/vf.mjs stage sound --job <job> --skill <id>`

## 8. Render the sample on RunPod

```bash
bash ~/.claude/skills/<id>/scripts/bundle.sh <job> <job>-cloud
node scripts/vf.mjs footage --dir <job>-cloud --cmd '["bash","run.sh"]' --out final.mp4 --skill <id> \
     --seconds <duration> --plan-out <job>/plan.json        # preflight runs first (scripts/preflight.mjs)
```
MCP: `acquire_gpu {style:"footage", title, voiceover:{none:true}, chat_key}` (+ `compute:"gpu"` for Blender) →
`submit_job` → `wait_job until:"preview"` (12 frames + `preview_video` 540p + `checks`) → fix via `revise_scene
{scene:1, patch:{props:{bundle:"<new sha>"}}}` → `approve` → `wait_job until:"done"`. Never render on the Mac.

## 9. Refine in rounds (compare → gaps → fix → render → compare)

Per round k, on a pod: `scripts/round.sh <ref.mp4> <ours.mp4> <outDir> [times]` (in usa-counts, the-ruling-room,
magnates-media, englishman-in-new-york) writes `metrics.json` (`metrics.py` on both over the same span), pairs every
6 s, cuts.txt, levels.txt and `summary.jpg` ("reference vs round N"). Registry styles use
`node renderer/tools/lab.ts compare --sample <round mp4> --refs <refs> --out <log>/round-k/compare`.

1. Read the whole side-by-side (a frame every 3-6 s — usa-counts lesson: "measure every 6 s, not just the summary
   times") plus full frames at every map/text/graphic and across camera moves.
2. Score 1-10 per dimension, one line of evidence each (reference = 10): palette/grade, typography, layout,
   figures/props, continuity, motion/camera, pacing, storytelling, sound, hook (first 15 s), overall "same production
   team?". Any overlap/clipped text caps layout at 4.
3. Fix the biggest viewer-visible gaps (≤5 per round in STYLE_REFINEMENT) at the right layer: engine/grade code,
   prompts (re-roll only missed shots), edit, cues, mix. Write each lesson into BRAND.md/SKILL.md.
4. Render, write the round to `LOG.md`/`round-k.md`: job id, GPU minutes, cost, metrics, scores before→after,
   fixes, differences, lessons (see `style-kits/_refine/usa-counts/2026-12-08/LOG.md`).
5. Stop when every dimension ≥9 and metrics within ~1 point of the reference (luma, contrast, cuts, LUFS, LRA,
   bed) — CHANNEL_CLONE; STYLE_REFINEMENT uses ≥8 — or two rounds with no gain. Minimum 4 rounds for a clone.
   After each round put `<Channel> style sample - final (round N).mp4` + comparison jpg in ~/Downloads.

Real logs: 4 rounds (usa-counts, the-ruling-room), 7 (fathom, inside-the-ranks-usa), 8-10 (agent-flappy, born-in-lore,
atrium). Note: references are loudness-normalised differently; compare the voice-bed gap, our final is -14 LUFS.

## 10. Finish: sample, sync, registration

- **`samples/<id>.mp4`** (CLAUDE.md: a style is not finished without it): cut a ~90 s 720p excerpt of the approved
  render on a pod. The exact command is not documented; a plausible stage is
  `vf stage --job <job> --skill <id> --cmd '["ffmpeg","-ss","<t>","-t","90","-i","final.mp4","-vf","scale=-2:720","-c:v","libx264","-crf","23","-c:a","aac","sample.mp4"]' --get sample.mp4`
  (unverified), then copy into `samples/`; the `samples` root syncs (`vf push`). Check with `node scripts/vf.mjs samples`.
- `style/example/`: final edit.js, cues.js, Kie job files, run.sh, README.md (how the rounds went).
- `python3 scripts/check_setup.py` until ALL GOOD; anything `vf setup` doesn't install → add to `scripts/vf.mjs setup`
  and `.github/workflows/windows-setup.yml`.
- Engine render loop on `H.renderChunks` (pref #169).
- claude.ai: write `docs/styles/<id>.md` (served by `style_guide`), add the id to the footage summary in
  `packages/contract/src/styles.ts` and the acquire_gpu description in `control-plane/src/mcp.ts`, run
  `cd control-plane && npx vitest run`, `npx wrangler deploy` only if the deployed version equals main.
- Prefs: `node scripts/vf.mjs pref add <id> "<rule>"` for 2-3 defining rules; `pref retire <n> "<why>"` for replaced ones.
- Sync: a new folder in `~/.claude/skills/<id>/` is picked up by the next push (STYLE_CREATION/CHANNEL_CLONE);
  CLAUDE.md also gives `node scripts/vf.mjs track <id> ~/.claude/skills/<id>` (check `vf status` server roots;
  every current style skill is listed there). `node scripts/vf.mjs push`, then commit/push code+docs to main (not on a
  team-access-key machine). Add an entry to `docs/OPS_STATE.md` (job ids, costs).

Registry-style variant (STYLE_CREATION step 3): `renderer/styles/<id>/` tokens.json + 4-7 template HTMLs + kit.js
+ OFL fonts, `example-plan.json`, `docs/styles/<id>.md` (format of flatglow.md), register `status: "pending"` in
`styles.ts`, `renderer/test/style-<id>.test.ts` (mirror flatglow), `node renderer/tools/lab.ts sample <plan.json> --out style-kits/_styles/<id>/samples/v1`.
Flipping to "ready" / qualify-image / new renderer image needs owner OK.

## Gaps / unclear
- No documented command for cutting `samples/<id>.mp4`; the stage above is a guess.
- Whether `vf track` is still required for new skills (prompts say the push picks them up; CLAUDE.md says track).
- `scripts/vf` is a 153-byte wrapper next to `scripts/vf.mjs`; the prompts use both forms.
- `lab.ts` runs locally in the prompts, which predate pref #124 (RunPod only); prefer pod stages.
