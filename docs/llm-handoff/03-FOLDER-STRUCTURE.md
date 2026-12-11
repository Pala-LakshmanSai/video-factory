# 03 · Folder structure

Snapshot 2026-12-10 (git `main` at 844c604). Repo root: `/Volumes/KIOXIA/multi style video production project`
(an external drive; the same checkout may be used from more than one Mac). Per-file descriptions: `04-FILE-REFERENCE.md`.

## Three kinds of storage

| Kind | What | How it moves between machines/accounts |
|---|---|---|
| **git** | everything `git ls-files` lists (454 files): code, registry styles, docs, CLAUDE.md | `git pull` / push to `Pala-LakshmanSai/video-factory` (`.vf/config.json` `repo`). The SessionStart hook fast-forwards `main`. |
| **synced store** ("vf roots") | `~/.claude/skills/<name>/` (one root per video skill), `style-kits/`, `samples/`, `secrets/` | `node scripts/vf.mjs pull|push` against the Worker's `/sync/*` API (index in D1, bytes in object storage / GitHub release assets, content-addressed by sha256). Stop hook pushes, SessionStart hook pulls. See docs/SYNC.md. |
| **local-only** | `jobs/`, `.vf/local/`, `.wrangler/`, `.playwright-mcp/`, `vf-selftest-tmp/`, `.claude/worktrees/`, `node_modules/`, `renderer/test/out/` | never synced (gitignored or simply untracked). |

Synced roots registered on the server (from `.vf/local/state-<machine>.json`, `roots`):
`@repo/style-kits` (root `style-kits`), `@repo/samples` (root `samples`), `@repo/secrets` (root `vf-secrets`), and
`~/.claude/skills/<name>` for: agent-flappy, align-images, atrium, aviation, born-in-lore, coldfusion, consumer-exposed,
critical-latitude, cut-silences, doomsday, englishman-in-new-york, fathom, good-steward, gta, inside-the-ranks-usa,
magnates-media, meidastouch, neo, oversimplified (excludes `engine/node_modules`, `scripts/node_modules`), paper-style,
steve-talks-food, tactical-genius, the-good-steward, the-ruling-room, the-washington-chronicle, toyautopsy, usa-counts,
vf-source, vf-workflow, washington-minutes, wendover-productions, wonny, youtube-video-style-analyze.
`node scripts/vf.mjs status` prints the live list.

## Repo tree (git-tracked unless marked)

```
.
├── CLAUDE.md                     project rules for Claude (sync, layout, copyright, starting a video, rendering)
├── README.md                     plain-language overview + setup for non-technical users
├── .gitignore / .gitattributes / .dockerignore
├── .claude/
│   ├── settings.json             project hooks (SessionStart / UserPromptSubmit / PostToolUse / Stop -> scripts/vf.mjs hook ...)
│   └── worktrees/                [local-only] git worktrees of parallel Claude sessions (empty now)
├── .github/workflows/            6 CI workflows (control-plane tests, renderer image build, image qualify, docs publish,
│                                 RunPod registry auth, Windows installer test)
├── .vf/
│   ├── config.json               { api: Worker URL, repo: GitHub repo }   (git)
│   ├── assets.json               sha/size of shared assets (whisper model, voice models, ...) for `vf assets get` (git)
│   └── local/                    [local-only, gitignored] vf sync state per machine, hash cache, lock, sync.log, conflicts/,
│                                 replaced/, prefs-seen/, beats/, samples.html, footage/ staging ...
├── bench/                        GPU benchmark: README + plan-60s.json (standard 60 s explainer plan)
├── control-plane/                Cloudflare Worker "video-factory" (MCP tools, pod agent API, /sync, /admin, crons)
│   ├── src/                      28 .ts files (index.ts entry; mcp, agent, selector, runpod, watchdog, reaper, sync, stage,
│   │   │                         usage, blobs, access, ...) 
│   │   └── db/schema.sql         base D1 schema (= migrations/0001)
│   ├── migrations/               0001..0017 D1 migrations (jobs, sync, access keys, usage, timers ...)
│   ├── test/                     24 vitest files + helpers (fake D1 over node:sqlite, fake RunPod/Drive)
│   ├── wrangler.jsonc            Worker config (vars, KV/D1 bindings, crons, required secret names)
│   ├── worker-configuration.d.ts generated `wrangler types` (16k lines)
│   ├── .dev.vars.example         names of local dev secrets (values blank)
│   └── package.json, package-lock.json, tsconfig.json, vitest.config.ts, README.md, .gitignore
├── docs/
│   ├── SPEC.md, CONTRACT.md, Video_Factory_Architecture_v2.md, Video_Factory_System_Spec.pdf   system spec (v2)
│   ├── SYNC.md, SETUP.md, ROLLBACK.md, OPS_STATE.md (live ops facts, 896 lines), KIT_WORKFLOW.md, ENGINE_FLAT2D.md
│   ├── PROJECT_INSTRUCTIONS.md   served live to claude.ai Projects (docs-sync CI)
│   ├── team-setup.html           team setup page
│   ├── host/                     talking-head host rules: README.md, FULLSCREEN.md, CORNER.md
│   ├── prompts/                  reusable prompts: NEW_ACCOUNT_SETUP, STYLE_CREATION, STYLE_REFINEMENT, CHANNEL_CLONE
│   ├── styles/                   31 <style>.md docs (+ .gitkeep): one per registry style and per skill style
│   ├── runs/                     2 test-run reports (2026-11-16)
│   ├── handover/                 2026-12-09-speed-fixes.md
│   └── llm-handoff/              these onboarding docs
├── engines/flat2d/               shared canvas engine for flat-2D kits (stickman / gta / kurg looks)
│   ├── engine.js, rig.js, shapes.js, ui.js, scene.html
│   ├── looks/                    gta.json, kurg.{js,json}, stickman.{js,json}
│   ├── examples/{gta,kurg,stickman}/   video.json + scenes.json (+ gta/custom.js)
│   ├── tools/                    validate, qa, repeat-check, build-package, test-guards (.mjs)
│   └── fonts/                    Inter, Montserrat, Poppins + OFL licences (8 files)
├── packages/contract/            @video-factory/contract: src/index.ts (generated from docs/CONTRACT.md), src/styles.ts (style registry)
├── renderer/                     pod image + render engine (254 tracked files)
│   ├── Dockerfile, package.json, package-lock.json, tsconfig.json
│   ├── agent/                    pod agent (main.ts entrypoint, cp client, footage/stage/package/score/upload/checks, vf-chunks.cjs)
│   ├── engine/                   render.ts (headless Chromium -> ffmpeg), ffmpeg.ts, timing.ts, voice.ts (Kokoro TTS)
│   ├── audio/blockworld/         blockworld procedural score (score.py, scripts/audio*.py, cues.py, cue_eq.json, test, CREDITS)
│   ├── styles/                   registry style templates
│   │   ├── README.md, _shared/runtime.js
│   │   ├── explainer/, bold-shorts/, documentary/   6 HTML templates + tokens.json + example-plan.json each
│   │   ├── discovery/            7 thin HTML templates + discovery.js + tokens + example plan
│   │   ├── flatglow/             6 templates + flatglow.js + kit.js (generated bundle) + fonts/ (7)
│   │   ├── stickman/             5 templates + kit.js + stage.js + tokens + example plan
│   │   ├── pov/                  3 templates + pov.js (bundled three.js) + pov.css + src/pov-entry.js + fonts/ (5)
│   │   └── blockworld/           episode.html + bundle.js (29k lines, three.js) + tokens + example plan + fonts/ (7)
│   ├── test/                     24 node:test files
│   │   └── golden/<style>/       117 reference JPEGs: bold-shorts 24, discovery 21, documentary 15, explainer 18,
│   │                             flatglow 18, stickman 21 (scene-N-M.jpg)
│   └── tools/lab.ts              style lab (refs / sample / compare)
├── scripts/                      vf.mjs (the CLI, 2273 lines) + vf shell wrapper, installers, host.py, preflight, bundles ...
│   └── win-bin/                  rsync shim for Windows
├── jobs/                         [local-only, untracked, ~67 GB, 88 entries] one working folder per video / test
├── style-kits/                   [synced root "style-kits", gitignored, ~12 GB] kit sources (see below)
├── samples/                      [synced root "samples", gitignored, ~0.7 GB] <style>.mp4 ~90 s sample per style (36 now)
├── secrets/                      [synced root "vf-secrets", gitignored, mode 700] factory secret files (names only:
│                                 runpod.key, growfaceless.key; never open or print)
├── .wrangler/, .playwright-mcp/, vf-selftest-tmp/   [local-only tool caches / scratch]
└── node_modules (per package)    [local-only]
```

### `style-kits/` (synced, not git)
Kit sources the registry styles and flat2d looks were built from, plus history and research:
`3d minecraft/` (blockworld kit), `gta/` (kit copy with SKILL.md, scripts, style), `pov-rule-3d/`,
`DISCOVERY-DOCUMENTARY-KIT.md`, `POV-claude style.md`, `STICKMAN-EXPLAINER-KIT 2.md`, `citygrow-kit-guide.md`,
`claude kurg.. style .md` (Flatglow/kurg kit), `AUDIT-*.md` (audits of those kits), `_history/` (flat2d repeat-check
fingerprints, used by `engines/flat2d/tools/repeat-check.mjs`), `_good-steward/<date>/`, `_host-test/`, `_refine/`,
`_styles/doomsday/`. Exact contents of the `_*` research folders: unclear, not inspected in depth.

## Synced skills: `~/.claude/skills/<name>/` (not git)

Typical layout of a "video style" skill (most of the 26 render skills follow it; fathom, neo, good-steward, wendover-productions etc.):

```
~/.claude/skills/<style>/
├── SKILL.md            frontmatter (name, description = trigger text) + the full how-to for this style; served
│                       live to claude.ai through the connector's style_guide tool
├── README.md           (some skills) human notes
├── style/
│   ├── BRAND.md        measured look of the reference channel: palette, type, families, pacing, sound, STRICT RULES
│   ├── PROMPTS.md      AI still / video prompt grammar (Kie.ai) where the style uses AI pictures
│   ├── source.json     footage-sourcing policy read by vf-source tools (licence gates, pass mark, range caps)
│   ├── example/        a worked job (edit.js, cues.js, README.md ...) to copy from
│   ├── fonts/          OFL fonts the engine registers
│   └── geo/, sfx/, library/, ref/, sheets/, frames/ ...   (per style) map data, effects, vetted footage catalogues, refs
├── engine/             Node canvas renderer (@napi-rs/canvas style; package.json + package-lock.json)
│   ├── render.js       `node render.js stills|sheet|...|final <edit.js> ...` (1920x1080, 30 fps unless noted)
│   ├── sound.js        music bed + effects + voice mix to -14 LUFS (englishman-in-new-york: mix.js instead)
│   └── lib/            compositor.js (evaluates edit at a frame), media.js (ffmpeg frame reader/writer),
│                       util.js (math, easing, fonts, word timings), vfmark.js (chunk-cache marks, some styles),
│                       gfx/ (the style's drawn graphic families: boards, cards, maps ...), style toolkits (toon.js, toy.js, cards.js ...)
├── scripts/            prepare_voice.mjs, kie.mjs, bundle.sh, check_setup.py, compare.sh, metrics.py, music.mjs,
│                       source.py / dvids.py / commons.py (shims to vf-source), refstudy/round/sheets.sh ...
└── secrets/            (most render skills) per-skill key files: never open; not described here
```

Variants:
- **gta, aviation, paper-style** ("sealed run" skills): `scripts/new_run.py`, `run_sealed.py`, `watch_run.py`,
  `finish_part.py`, `join_parts.py`, `render_on_pod.py`, `prepare_voice.py`, `scripts/footage/` (catalog, cut, pack,
  snapshot + shims fetch/find/preview to vf-source), `PROMPT-TEMPLATE.md`, `style/approved-look/`, `style/frames/`,
  `style/sheets/`, `style/REFERENCE.txt`. gta has no `engine/` (its runs write their own code; renders use the flat2d-like
  run folder) and has `scripts/quality/` (check_plan/picture/final, deliver). Runs live outside the repo in
  `/Users/Shared/<style>-runs` (Mac) per `new_run.py`.
- **doomsday**: Python only: `scripts/render_edit.py` (EDL -> video), `scripts/make_overlays.py`, `style/STYLE-BIBLE.md`,
  `assets/`, `examples/`.
- **vf-source**: shared sourcing tool, no engine: `scripts/` (source.py, ranges.py, blind.py, fetch/find/preview.py,
  dvids.py, commons.py, gfd.mjs, scout.mjs, vfs_util.py), `GFD.md`, `limits.json`, `owner-patches/`, `secrets/`.
- **vf-workflow**: `SKILL.md` only (the orchestration procedure).
- **align-images, cut-silences**: Premiere Pro MCP helpers (align-images has python scripts + a `venv/`).
- **youtube-video-style-analyze**: `SKILL.md` only.
- `~/.claude/skills/synced/` holds one opaque id folder: purpose unclear (not a registered vf root).

Unrelated helper skills present in the same folder (not part of the factory, not synced as vf roots): agent-reach,
cavecrew, caveman*, investigate-first, lean-build, migration, ponytail*, reverse-engineer-anything, safe-refactor,
surgical-patch, verify-and-stop (several are symlinks into `~/.agents/skills`).

## Job folders: `jobs/<job>/` (local-only)

One folder per video, named for that video (CLAUDE.md "Video timers": never reuse another video's folder). Created by
the orchestrating chat (`vf-workflow` skill); `vf timer start <job folder>` is run as soon as it exists. Contents vary by
style; seen in `jobs/gs-amazon-1209/` (good-steward) and `jobs/escobar/`:

| File / dir | What |
|---|---|
| `HANDOFF.md` | ≤ ~60-line stage handoff the next subagent starts from (vf-workflow "HANDOFF.md"); `HANDOFF.source-<k>.md` per sourcing range |
| `voice.wav` (or host take audio) | the voiceover; `raw/` the raw talking-head take |
| `words.json`, `w.json` | word timings `[[t0, t1, "word"], ...]` (from `prepare_voice.mjs` or `vf stage voice`) |
| `lines.txt`, `pauses.txt` | sentence lines and pauses from voice prep |
| `plan.json` / `plan.js` | the video plan (beats, chapters) |
| `beats.json` (or `beats.md`) | per-beat what-to-show list the sourcing stage fills |
| `footage.source-<k>.json`, `footage.fix*.json`, `footage.json` | sourced picks per range, fixes, merged result |
| `gfx.json`, `drawn.js`, `cues.js` | graphics list, drawn cards, sound cues for `engine/sound.js` |
| `edit.js` | the edit (`async build() -> {duration, shots, gfx}`) the skill engine renders |
| `assets/`, `ai/`, `audio/`, `cands/`, `geo/`, `host/` (`host.mp4`, `cuts.json`, `edl.json`) | media used by the edit |
| `qa/` | `preview.mp4` from the pod, `range-<k>/VERIFY.md` + `verdicts.json`, `render/` audit |
| `credits.txt` | source credits |
| `*-stage.log`, `chk*.jpg`, `sheet*.jpg` | stage logs and contact sheets |
| `ingest.json` | link -> stored file map when a take came in by `vf ingest` |

## Hooks the project relies on

**Project hooks** — `.claude/settings.json` (git), all call `node "$CLAUDE_PROJECT_DIR/scripts/vf.mjs" hook <x>`:

| Event | Command | Timeout | What it does (scripts/vf.mjs) |
|---|---|---|---|
| SessionStart | `hook session-start` | 60 s | installs/refreshes the user-level hooks if stale, runs `vf pull` in the background (git fast-forward + synced files, waits ≤ ~30 s), writes the Kie.ai proxy config (`writeKieProxy`), then prints sync version, SYNC CONFLICTS, access-key role notes and the live owner preferences (`hookSessionStart`) |
| UserPromptSubmit | `hook prompt` | 10 s | background files-only pull (at most once a minute), and prints owner preferences added/retired since the session started (`hookPrompt`) |
| PostToolUse | `hook beat` | 6 s | video-timer heartbeat: at most every 2 min POSTs `/sync/video-beat` for this session (`hookBeat`) |
| Stop | `hook stop` | 10 s | spawns `vf push --auto` (one running + at most one queued); skipped for read-only keys (`hookStop`) |

**User hooks** — `~/.claude/settings.json` (written by `userHooks()` in scripts/vf.mjs; outside the repo):
SessionStart / UserPromptSubmit / Stop each run `node "~/.video-factory/hook.mjs" <session-start|prompt|stop>`
(timeout 10 s). The shim (`~/.video-factory/hook.mjs`, text in `USER_HOOK` in vf.mjs) reads the repo path from
`~/.video-factory/repo` and only acts when the session is NOT inside the repo (e.g. a job folder elsewhere): it spawns
`vf hook bg-pull` / `bg-pull-files` / `stop` so skills stay synced outside the repo too. The same file also has an
unrelated `PreToolUse` Bash hook `rtk hook claude` (RTK token-saving proxy; not part of the factory).

Other per-machine files outside the repo: `~/.video-factory/machine-id` (vf state key), `~/.claude.json` MCP server
`video-factory` (added by `vf setup` → `connectMcp()`, HTTP transport to `<api>/mcp`, optional access-key header).
