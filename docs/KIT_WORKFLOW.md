# Kit workflow: unique per-video code from style kits

Use this when each video must look its own (new cast, new sets, new shots), not assembled from fixed templates.
The registry templates (`list_styles`) stay available for quick or simple videos.

## Where things live

- **Kits** (source of truth): `style-kits/` in this project (not in git; synced to every machine and Claude account by
  `scripts/vf`, see docs/SYNC.md). One folder or standalone `.md` per style, each with its `AUDIT*.md`. Add a style by dropping its kit here and auditing it
  (no Remotion, offline, `window.__seek(t)` contract).
- **Per-video packages**: built in a scratch/work folder, uploaded per job, kept 7 days in the control plane.

## Uniqueness rule (owner's requirement)

A style is a *look*: line weight, palette, proportions, type, camera grammar, pacing. It is **not** a cast.
Every video designs its own characters, props and sets for its topic using the kit's drawing primitives.
Example (stickman look): a CEO-affair video draws its CEO, partner, boardroom and night office; a Dubai
future-city video draws its developer, planners, desert and skyline. Kit "recurring hero" characters
(e.g. the hoodie figure) appear only when the owner asks for a recurring host. Never reuse a previous video's
cast or sets unless asked (a series' Part 2 keeps Part 1's cast on purpose).

## Layout rule (owner, every style)

Layout rule for EVERY style (owner, 2026-11-16): never overlap two or more infographics or texts (titles, labels, numbers/counters, charts, boards, cards, arrows, props used as graphics, images); give each its own clear space, fully inside the safe area and never under the letterbox bars; every text must stand out clearly from what is behind it (contrast at least 4.5:1, use a solid plate behind text on light or busy backgrounds).
For flat2d videos this is enforced by `engines/flat2d/tools/qa.mjs`: packing waits until it reports 0 errors; failing scenes go back to their scene writer with the QA lines, then QA runs again.

## Steps per video (run from Claude Code, which can read `style-kits/`)

1. Read the chosen kit and its AUDIT file. Write the voiceover (or take the user's) and a shot list.
2. Build a package folder: the kit runtime (drawing library, fonts with licences) + this video's code,
   exposing one `<template>.html` per shot type, each following `renderer/styles/README.md`
   (`window.__scene`, synchronous pure `window.__seek(t)`, optional `__ready`, no network, `data:` images only)
   + `tokens.json`.
3. Write `scene_plan.json` with `"style": "custom"`, template ids = your html names, transitions cut|fade|slide,
   one job (one GPU) per video, any length.
4. Check stills on a pod (`vf stage`; render a few frames through `renderer/engine` with `stylesDir` = parent of the package).
5. `node scripts/pack-style.mjs <package-dir> scene_plan.json` → `.tar.gz` + `.b64` (≤ 8 MiB, no symlinks, no URLs).
6. MCP: `upload_package {name, data_b64}` → `package_id`; `acquire_gpu {style: "custom", …}`;
   `submit_job` with `scene_plan.package = package_id`; `wait_job` preview → review → `revise_scene` if needed →
   `approve` → `wait_job` done → Drive link.

## Connecting Claude Code to the factory (once)

`claude mcp add --transport http video-factory https://video-factory.lakshmansai121.workers.dev/mcp`,
then sign in with GitHub when prompted (only the allowed login gets in).

## Footage styles on RunPod (doomsday, gta, aviation, paper-style)

The skill styles render with their own scripts (ffmpeg/python/node) over downloaded footage, not in the Chromium
engine. Registry style `footage` runs that same script on a pod: one GPU job per video at any length, every vCPU
(`VF_THREADS` = the pod's CPU quota from cgroup, the command pinned to that many cores; scripts use it instead of `os.cpu_count()`). Never render locally (owner pref #124): a failed pod job is fixed and retried on RunPod.

1. Make the edit as usual (doomsday: `edit.json`; others: the part's work folder with its render command).
2. `node scripts/vf.mjs footage <job>/edit.json --plan-out <job>/cloud/scene_plan.json` (doomsday: ships only what
   the edit uses: voice, words, the clips it cuts from plus their `.crop` caches and catalog `shots.json`, the music
   bed, the skill's scripts/overlays/sfx; absolute paths are rewritten into the bundle).
   Any other skill: `node scripts/vf.mjs footage --dir <folder> --cmd '["node","render.js"]' --out broll.mp4 --skill gta [--seconds N]`
   (ships the folder without node_modules/.git; the command runs inside it and must write `--out`).
   Files go to R2 `footage/<sha256>` through signed links; already-stored files are skipped, so after a dropped
   connection the same command resumes. It prints the bundle sha and writes the scene_plan.
   **Preflight** (scripts/preflight.mjs, before any upload or pod; one line per problem, `--no-preflight` skips it):
   `node --check` on the bundle's engine/scripts and the job's .js, python syntax, a load test of edit.js (`build()`)
   and cues.js, files named in picks/footage/edit json that neither ship nor are in fetch.json/links.json, expired
   signed links, images over 40 MP (warning), a host plan or host-led skill without `--host` (`--no-host` when faceless
   on purpose); with `--host`: host windows on whole frames, style cuts within 0.4 s of a host edge (edits whose
   `build()` returns `shots[{t0,t1}]`), `host.py check` and `host.py prescan` (the take's own flashes; `--no-host-scan`).
   `vf stage` checks the syntax of the scripts its command names.
   **Host renders** (`--host`): the style render is kept under a style key (the bundle without `host/*`): on the pod
   across revisions, and in storage by the pod agent, so a host-only fix (cuts.json, host.mp4, overlays) ships the
   stored render and only composes (`--rerender-style` forces a new one); compose runs with `--fix-flashes` (a flash at
   a host edge moves that edge 1-2 frames onto/clear of the other cut and recomposes only that chunk; writes
   `<out>.cuts.fixed.json`; `--no-fix-flashes` restores the old fail-fast).
3. MCP: `acquire_gpu {style:"footage", title, voiceover:{none:true}, chat_key}` → `submit_job {job_id, scene_plan}`
   → `wait_job until:"preview"` (12 frames of the finished render) → `approve` → `wait_job until:"done"` → Drive link.
   A fix: re-run `vf footage` and `revise_scene {scene:1, patch:{props:{bundle:"<new sha>"}}}`; the pod fetches only
   the files that changed and renders again.
   **Moving preview + checks** (2026-12-07): with the 12 stills, `wait_job` gives `preview_video` (a 960x540 mp4 of the
   whole render, signed link valid 1 h; watch it for shake, flashes and sync) and `checks` (renderer/agent/checks.ts, one
   decode pass on the pod): one-frame luma flashes, cut pairs under 0.4 s (host.py's flicker rule over the whole
   render), black runs, host-window jitter in 1080p px (`host/cuts.json` segments; a locked host is ~0, over 2 flags),
   and the A/V offset of the render's audio against `host/host.mp4` or `voice.wav` (envelope cross-correlation; over
   45 ms flags). `checks.problems` lists what to look at; the final stays 1920x1080. While rendering, `stage` and
   `eta_s` show progress (below).
   **Progress** (`VF_PROGRESS <done> <total>`): a bundle command that prints such lines (any unit) on stdout/stderr gets
   pct and an ETA in its job status (heartbeats; `wait_job`, `vf stage`), instead of 0 % until the end.
   **Chunk cache** (renderer/agent/vf-chunks.cjs, shipped in every bundle as `.vf/chunks.cjs`, path in `VF_CHUNKS`): a
   skill's render.js hands its chunk loop to `H.renderChunks`: a fixed grid (2-10 s chunks by length, slowed-shot ranges
   whole), each chunk keyed by sha256 of its frame range + the edit's entries overlapping it (+-1 s and their
   neighbours), the edit's scalars/untimed entries, the files they name (content sha), the engine folder's code, crf and
   ffmpeg's version. Hits come from the pod (`$VF_BUNDLE/.vf-chunk-cache`, kept across revisions, <= 20 GB) or R2
   `footage/chunks/<key>.mp4` (`POST /agent/<job>/chunks` signs GET/PUT links; deleted 7 days after storing), checked
   by frame count. A fix re-renders only the chunks it touches. Every skill engine with a chunk loop uses it (21 of 22,
   2026-12-08; paper-style has its own renderer). Closures are opaque: an engine's factories can mark what they make
   with `_vf = {fn, args, files}` (inside-the-ranks-usa's itr.js does) for per-entry keys; any other function or class
   instance is keyed on a pod by its source plus the sha of the whole bundle (`.vf/files.json`), so an unchanged
   bundle reuses every chunk on any pod and a bundle change re-renders the chunks such code draws in (off a pod it is
   uncacheable). When most chunks cannot be keyed the engine's own partition runs as before. Off: `VF_CHUNK_CACHE=0`
   (inside-the-ranks-usa also `render.js final ... --no-cache`). The helper runs one chunk encoder per vCPU (no cap,
   owner 2026-12-07); a style that crashes sets `VF_MAX_ENCODERS` itself (fathom: 16), and runs a whole-video `render.js qa` in 60 s ranges (`H.qaRanges`,
   `VF_QA_RANGE_S`), one process each.

Pod image needs for a skill: ffmpeg (BtbN static, x264 + NVENC), python3 with numpy/scipy, node 22, Chromium
(Playwright headless shell, also on PATH as `chromium`), Noto/DejaVu fonts. A skill needing more (pip/npm packages) must install them in its command or the image.
Bundles are not garbage-collected by `vf gc` (prefix `footage/`, separate from synced files); delete old ones in R2 by
hand if storage grows (ponytail: add an R2 lifecycle rule on `footage/` if that happens).

## Pod stages: every compute stage of a skill style on RunPod (`vf stage`)

Owner goal (2026-12-01): the Mac only orchestrates (Claude writes scripts, plans and edits, looks at previews); every
compute stage of every skill style runs on a pod, so one machine can drive dozens of videos at once. Registry style
`stage` is a pod job that runs one command over an uploaded bundle and **returns files** into the job folder (no
previews, no approve, no Drive). The final render stays the `footage` job above (preview, approve, Drive).

```
node scripts/vf.mjs stage voice <audio> --job <job> --skill <id> [-- <prepare_voice args>]   # word timings
node scripts/vf.mjs stage sound --job <job> --skill <id> [--env NAME=value]                   # engine/sound.js mix
node scripts/vf.mjs stage --job <job> --skill <id> [--only a,b] [--with path[=name]]... [--npm] \
     --cmd '<argv json>' --get <paths> [--compute gpu] [--minutes 30] [--title t] [--no-wait] [--cold]
node scripts/vf.mjs stage --resume <job_id> --job <job>                                      # wait/download again
```

- **Warm workbench** (default since 2026-12-07; `--cold` opts out): the stage's pod stays after it for the next
  `vf stage` of the same `--job` folder (same person, same compute) and ends after 10 min without one. A stage that
  finds the folder's pod idle runs on it at once (`warm workbench j_...: no new pod`) instead of renting and booting
  another (~2-4 min each). A busy pod is never queued behind: that call rents its own. The ids printed are task ids
  (`t_...`, resume/cancel work as before); cancelling a running task deletes the pod. An older pod image ends after the
  first task, as before. The final video is never a stage: one GPU job per video (pref #3).

- Bundle: `job/` = the job folder (or only the `--only` paths in it; none for `voice`), `skill/` = the skill folder
  without node_modules (so `kie.mjs` finds `secrets/kie.key` and scripts find `../engine`), `with/<name>` = any other
  file or folder (`$VF_BUNDLE` on the pod is the bundle root). The command runs in `job/` with `VF_THREADS` = the pod's
  vCPUs; `--npm` first runs `npm install` in `skill/engine` and links `skill/scripts/node_modules` (for
  `@napi-rs/canvas`: key.mjs, fgmask.mjs, thicken.mjs, sheet.mjs, sound.js, render.js).
- `--get`: job-relative files or folders that come back (sha256-checked; unchanged files are not downloaded again).
  A failed command still returns what it wrote (a paid Kie batch that stopped halfway keeps its pictures), prints the
  log tail and exits 1. Ctrl-C cancels the pod. `--no-wait` prints the job id; `--resume` picks it up later, so many
  stages for many videos can run at once (MAX_PODS_AT_ONCE pods; the rest queue).
- Time limit: `--minutes` (default 30) is the command's limit; the pod gets 20 more minutes for boot and transfers.
  Budget cap per job: $1 + $0.15 per minute of that limit (the watchdog fails a job above it).
- Files travel through R2 `footage/<sha256>`: the whisper model (1.6 GB) and the sound library (1.3 GB) are uploaded
  once and reused by every later stage.
- Worker API (owner GitHub token or access key): `POST /sync/stage {bundle, skill, title, minutes, compute?, warm?,
  project}`, `GET /sync/stage/<job|task>`, `POST /sync/stage/<job|task>/cancel`; pod: `POST /agent/<job>/output`
  (signed PUT links), `POST /agent/<job>/result {.., task?, warm?}`, warm: `GET /agent/<job>/next-task` (200 task |
  204 | 410 closed).

Pod image tools for stages (renderer/Dockerfile): whisper-cli 1.8.4 (same release as the Macs, portable AVX2 build,
`--dtw` for gta-family word timing), yt-dlp (node as its JavaScript runtime), uv (`prepare_voice.mjs --separate` makes its
demucs venv on first use; `UV_TORCH_BACKEND=auto`), python3 numpy/scipy/soundfile, node 22, ffmpeg, `chromium`
(also `$CHROME` for puppeteer-core), Blender is fetched by atrium's `engine/blender/get.sh` on GPU pods.

### Which stage runs where, per style family

| Stage | Canvas skills (fathom, atrium, oversimplified, tactical-genius, agent-flappy, toyautopsy, born-in-lore) | gta, aviation, paper-style, doomsday |
|---|---|---|
| Voice timing (+ demucs) | `vf stage voice <audio> --job <job> --skill <id> [-- --separate]` | `vf stage voice <audio> --job <job> --skill <id> -- --script <script.txt>` (doomsday uses gta's) |
| Kie stills/clips | `vf stage --job <job> --skill <id> --only assets --cmd '["node","../skill/scripts/kie.mjs","batch","assets/img.json","--conc","8"]' --get assets --minutes 60` | (no Kie) |
| Keying / thicken / fgmask | `vf stage --job <job> --skill <id> --npm --only assets/<in> --cmd '["node","../skill/scripts/key.mjs","assets/<in>","--out","assets/cut"]' --get assets/cut` | |
| Suno music | `vf stage --job <job> --skill <id> --only audio/music.json --cmd '["node","../skill/scripts/music.mjs","audio/music.json","audio/music"]' --get audio --minutes 20` | |
| Map/geo pre-build | `vf stage --job <job> --skill <id> --npm --cmd '["node","-e","require(\"./edit.js\").build()"]' --get geo` (+ the skill's engine env var) | |
| Footage download / catalog / cut | | `vf stage --job <job> --skill <id> --only footage --cmd '["python3","../skill/scripts/footage/<script>.py",...]' --get footage` |
| Sound mix | `vf stage sound --job <job> --skill <id>` | (inside the part render / join) |
| Blender | inside atrium's footage render, `compute:"gpu"` | |
| Part render (`broll.mp4`) | | automatic: the sealed run writes `render.sh` and calls `render_on_pod.py` (in each run folder): pod render + `contact-sheet.jpg` back; a failing `render.sh` returns the pod's log (no local re-render); if RunPod is unavailable, retry on another GPU/pod (never local, owner pref #124) |
| Part finish | | `finish_part.py` (paper-style: mix + PREVIEW + PREVIEW-small on a pod; gta/aviation only remux, no encode) |
| Final render | `vf footage` + MCP (above) | `vf footage --dir <job> --cmd '["python3","join_parts.py",...]'` + MCP, or a stage returning the mp4 |

Stays on the Mac (owner pref #124): Claude writing (shot lists, edits, sealed `claude` runs that write a part's code), API calls that return at once (`kie.mjs credits`), looking at previews.
Never run compute locally: when a pod job fails, fix the cause and retry on RunPod (bigger timeout, another GPU/pod).
