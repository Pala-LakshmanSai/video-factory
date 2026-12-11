# 02 — Video Factory tech stack (LLM handoff)

Versions are what the manifests pin (ranges shown as written). "Not found" = not located in the repo/skills.
Secrets are named only. Companion: `01-ARCHITECTURE.md`.

---

## 1. Languages and runtimes

| Runtime | Version | Where | Notes |
|---|---|---|---|
| Node.js | 22.20.0 in image + CI (`renderer/Dockerfile` `NODE_VERSION`, all workflows); `>=22.18` required (`renderer/package.json` engines, `scripts/install.sh:105`) | renderer, `scripts/*.mjs`, skill engines | Renderer runs `.ts` files directly with Node's type stripping (`node agent/main.ts`, no build step) |
| TypeScript | 6.0.3 (control-plane), 5.9.2 (renderer) | `control-plane/`, `renderer/`, `packages/contract/` | Type-check only (`tsc --noEmit`) |
| Cloudflare Workers runtime | `compatibility_date 2025-09-01`, `nodejs_compat` | `control-plane/wrangler.jsonc` | Workers **Paid** plan since 2026-12-05 (OPS_STATE) |
| Python | 3.12 on Macs (`brew python@3.12`, `scripts/install.sh:98`); Ubuntu 22.04 system python3 in image | `scripts/host.py`, `slipcut.py`, `google_oauth.py`, skill `scripts/*.py` (vf-source, gta/doomsday family, blockworld audio) | No repo-level `requirements.txt` found; deps installed ad hoc (see §4) |
| Bash / PowerShell | — | `scripts/install.sh`, `scripts/install.ps1`, `scripts/vf`, `scripts/win-bin/*`, skill `run.sh`/`bundle.sh` | |
| HTML/JS (browser) | — | `renderer/styles/*/*.html` + `_shared/runtime.js`, `engines/flat2d/*.js` + `scene.html` | Deterministic `window.__seek(t)` contract (`renderer/styles/README.md`) |
| SQL (SQLite dialect) | — | `control-plane/migrations/0001..0017_*.sql` | Cloudflare D1 |

---

## 2. Packages (from package.json files)

### Control plane (`control-plane/package.json`)
| Package | Version | Used for |
|---|---|---|
| `hono` | ^4.12.27 | HTTP routing (`agent.ts`, `admin.ts`, `github-handler.ts`) |
| `@cloudflare/workers-oauth-provider` | ^1.2.4 | OAuth 2.1 provider in front of `/mcp` (`index.ts:31`) |
| `agents` | ^0.29.0 | `createMcpHandler` (`agents/mcp/server`, `index.ts:10`) |
| `@modelcontextprotocol/server` | 2.3.1 | MCP server + `registerTool` (`mcp.ts`) |
| `zod` | ^4.4.3 | MCP tool input schemas |
| `aws4fetch` | 1.0.20 | SigV4 signing for R2/B2 S3 API, signed links (`blobs.ts`) |
| `octokit` | ^5.0.5 | GitHub API (OAuth user lookup, repo-permission check for sync tokens) |
| `just-pick` | ^4.2.0 | small util |
| dev: `wrangler` ^4.105.0, `vitest` ^3.2.7, `@cloudflare/workers-types` ^4.20260628.1 | | deploy/dev, 25 test files in `control-plane/test/` |

### Renderer (`renderer/package.json`)
| Package | Version | Used for |
|---|---|---|
| `playwright` | 1.65.1 | Headless Chromium (headless shell) frame capture (`renderer/engine/render.ts`) |
| `kokoro-js` | 1.2.1 | Kokoro-82M ONNX TTS (`onnx-community/Kokoro-82M-v1.0-ONNX`, voice `af_heart`; `renderer/engine/voice.ts:10-11`); pulls `onnxruntime-node` (CPU; CUDA EP skipped in Dockerfile) |
| dev: `typescript` 5.9.2, `@types/node` 22.15.3 | | `node --test test/*.test.ts` (25 tests) |

### Others
| Package | Version | Where |
|---|---|---|
| `@video-factory/contract` | 0.0.0 (TS source only) | `packages/contract/src/index.ts` (types generated from `docs/CONTRACT.md`, `CONSTANTS`), `styles.ts` (registry) |
| `@napi-rs/canvas` | ^1.1.1 | Skill engines (`~/.claude/skills/<id>/engine/package.json`, e.g. fathom, good-steward); pre-cached in image `/opt/npm-cache` |
| `puppeteer-core` | ^25.17.0 | paper-style engine; pre-cached in image |
| Python (image) | numpy 2.2.6, scipy 1.15.3, soundfile 0.13.1 | `renderer/Dockerfile` (blockworld score, skill audio scripts) |
| Python (Mac, paper-style) | `kokoro-onnx`, `soundfile` in uv venv | `scripts/vf.mjs:1718-1723` |
| Python (demucs) | `demucs`, `soundfile` via `uv pip install` into `~/.vf-tools/demucs-venv`; model `htdemucs`, `--two-stems vocals` | skill `scripts/prepare_voice.mjs:20-30` (`--separate`) |
| Python (Google) | `google-auth-oauthlib`, `requests` | `scripts/google_oauth.py` (one-time refresh-token setup) |

---

## 3. Renderer image (`renderer/Dockerfile`)

| Layer | Version / source | Purpose |
|---|---|---|
| Base | `nvidia/cuda:12.6.3-base-ubuntu22.04` | NVENC via host driver; no CUDA libs except whisper's |
| ffmpeg/ffprobe | BtbN static GPL `n8.1.3` (autobuild-2026-10-31), checked for `h264_nvenc` + `libx264` | All encoding/muxing; NVENC with x264 fallback (`renderer/engine/ffmpeg.ts` `pickEncoder`) |
| whisper.cpp `whisper-cli` | v1.8.4, CUDA archs 75-90 + runtime-loaded CPU backends (`GGML_BACKEND_DL`) | Word timing / take cleaning on pods (`vf stage voice|clean`); same release as Mac Homebrew `whisper-cpp` |
| Whisper model | `ggml-large-v3-turbo.bin` (HF `ggerganov/whisper.cpp`), shipped in stage bundles via R2 | `scripts/vf.mjs:1690-1700`, `.vf/assets.json` |
| yt-dlp | 2026.11.23 standalone, `--js-runtimes node` | Footage download in stages |
| uv | 0.13.10, `UV_TORCH_BACKEND=auto` | demucs venv on first `--separate` |
| Fonts | fonts-inter, noto-core/cjk/color-emoji, dejavu, Bebas Neue (Google Fonts) | Text rendering |
| Chromium | Playwright `--only-shell` headless shell; `/usr/local/bin/chromium` wrapper (`--no-sandbox`), `$CHROME` | Registry render engine; skill text overlays |
| Kokoro weights | downloaded at build (`TTS_ALLOW_DOWNLOAD=1`), offline at run | TTS for text voiceovers |
| Blockworld samples | private release asset `blockworld-samples-v1` (CC BY 3.0 / CC0 instruments), sha256-checked | Blockworld episode score |
| PID 1 | `tini`; non-root user `vf` (uid 10001) | |
| Registry | Docker Hub `lakshmansai121/video-renderer`, pinned by digest in `wrangler.jsonc` `RENDERER_IMAGE` (owner: keep Docker Hub, not GHCR) | |

Blender: fetched at run time by atrium's `engine/blender/get.sh` on GPU pods (`docs/KIT_WORKFLOW.md`); not in image.

---

## 4. Orchestrator machine tools (installed by `scripts/install.sh` / `install.ps1` + `vf setup`)

| Tool | How installed | Used for |
|---|---|---|
| Homebrew (Mac) | install.sh | git, node, ffmpeg, yt-dlp, python@3.12, uv, whisper-cpp (`install.sh:98`) |
| Google Chrome, Claude app | `brew install --cask` | Browser, Claude Code UI |
| Playwright headless shell | `vf setup` (`vf.mjs:1681`) | Local render engine/lab (`renderer/tools/lab.ts`) |
| whisper model + voice models + sound library | `vf assets get` (R2, sha256-checked) | Local timing/preview; mostly shipped to pods |
| Claude Code connector | `vf setup` → `claude mcp add --transport http video-factory <worker>/mcp` | MCP tools |
| RunPod CLI config | `vf setup` writes `~/.runpod/config.toml` from synced `secrets/runpod.key` | Direct RunPod use (renders use the Worker's own key) |

---

## 5. Cloudflare resources (`control-plane/wrangler.jsonc`)

| Resource | Binding / name | Used for |
|---|---|---|
| Worker | `video-factory` → `https://video-factory.lakshmansai121.workers.dev` | Everything server-side |
| D1 | `DB` / `video-factory` | 17 tables: jobs, pods, events, previews, config, catalog_cache, sync_meta, sync_roots, sync_files, prefs, docs, access_keys, kie_calls, stage_tasks, balances, kept_footage, video_starts |
| KV | `OAUTH_KV` | OAuth grants/tokens, Drive access-token cache |
| R2 | bucket `video-factory-files` on a **second** Cloudflare account, accessed over S3 API (not a Worker binding) | Synced files, footage bundles, chunk cache, takes, models (`blobs.ts`) |
| Cron triggers | `* * * * *`, `*/5 * * * *`, `0 3 * * SUN` | watchdog; reaper + bench finish + balance; weekly GPU benchmark |
| Observability | enabled | Worker logs |
| Queues / Durable Objects | **not found** (no queue or DO bindings; queuing is D1 state + crons; `MAX_PODS_AT_ONCE` 15) | |

Worker secrets (names only, `wrangler.jsonc` `secrets.required` + docs): `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`,
`COOKIE_ENCRYPTION_KEY`, `RUNPOD_API_KEY`, `RUNPOD_REGISTRY_AUTH_ID`, `KIE_API_KEY`, `USAGE_PASSWORD_HASH`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `DRIVE_FOLDER_ID`, `TELEGRAM_BOT_TOKEN`,
`TELEGRAM_CHAT_ID`; plus `R2_ENDPOINT`, `R2_KEY_ID`, `R2_SECRET`, `B2_KEY_ID`, `B2_APP_KEY` (legacy), `MCP_USERS`,
`UPLOAD_TOKEN`, `DOCS_PUBLISH_TOKEN`. Vars: `CP_URL`, `MCP_RESOURCE`, `RENDERER_IMAGE`, `ALLOWED_GITHUB_LOGIN`,
`OWNER_NAME`, `SYNC_REPO`, `B2_BUCKET`, `B2_ENDPOINT`, and switches `ADMISSION_ENABLED`, `ACQUIRE_ENABLED`,
`BENCH_ENABLED`, `FAULTS_ENABLED`, `DEV_ROUTES`.

GitHub Actions secrets: `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, `RUNPOD_API_KEY`, `VF_DOCS_TOKEN`, `VF_TEST_KEY`.

---

## 6. External services and APIs

| Service | Used for | Where in code | Credential (name only) |
|---|---|---|---|
| **RunPod** | GPU/CPU pods for all compute; catalog `api.runpod.io/v2/catalog`, create/delete `rest.runpod.io/v1/pods` (v2 fallback), GraphQL `api.runpod.io/graphql` | `control-plane/src/runpod.ts`, `selector.ts`, `reaper.ts`; pod self-destruct `renderer/agent/main.ts`; `.github/workflows/runpod-registry.yml` | `RUNPOD_API_KEY` (Worker), pod-scoped key injected by RunPod; `secrets/runpod.key` (synced, for CLI) |
| **Cloudflare** Workers / D1 / KV / R2 | Control plane, DB, OAuth store, object storage | `control-plane/` | wrangler login; `R2_*` |
| Backblaze B2 | Legacy object storage (downloads capped 1 GB/day; left 2026-11-25) | `blobs.ts:8,25-27` | `B2_KEY_ID`, `B2_APP_KEY` |
| **Google Drive API v3** | Final video upload (resumable, 32 MB chunks), md5 verify, public share; `/upload/input` voiceovers | `control-plane/src/drive.ts`, `renderer/agent/upload.ts`; setup `scripts/google_oauth.py` | `GOOGLE_CLIENT_ID/SECRET`, `GOOGLE_REFRESH_TOKEN`, `DRIVE_FOLDER_ID` (scope `drive.file`) |
| Google Drive (public links) | Ingest a take from a Drive link pod-side (`drive.usercontent.google.com/download`) | `scripts/vf.mjs:408-430` `ingest` | none |
| **GitHub** | Repo, OAuth sign-in for owner, sync auth (Write permission check), Actions CI, legacy release-asset storage | `control-plane/src/github-handler.ts`, `sync.ts`; `.github/workflows/*` | `GITHUB_CLIENT_ID/SECRET`; user's GitHub token |
| Docker Hub | Renderer image registry | `renderer.yml`, `qualify-image.yml` | `DOCKERHUB_USERNAME/TOKEN`, `RUNPOD_REGISTRY_AUTH_ID` |
| **Kie.ai** (`api.kie.ai`) | AI stills (`nano-banana-2-1`, `nano-banana`), image-to-video clips (`bytedance/v1-pro-fast-image-to-video`, "Seedance"), **Suno** music (model `V4_5`, via Kie), credit balance | skill `scripts/kie.mjs`, `scripts/music.mjs`; Worker proxy `control-plane/src/usage.ts:24-58` (`/sync/kie`, logged in `kie_calls`) | `KIE_API_KEY` (Worker), skill `secrets/kie.key` (synced to members) |
| **GrowFaceless** (`api.growfacelessapi.com/v1`) | Main footage source (YouTube search, transcripts, clip cutting; pref #197) | `~/.claude/skills/vf-source/scripts/gfd.mjs:20`, `source.py` | `$GFD_KEY` or `vf-source/secrets/growfaceless.key`; repo `secrets/growfaceless.key` |
| YouTube (via yt-dlp) | Excerpts, storyboards, reference downloads (`~/.cache/vf-refs`) | vf-source `fetch.py`/`source.py`, `youtube-video-style-analyze` skill, `renderer/tools/lab.ts` | `vf-source/secrets/youtube-cookies.txt` (throwaway account) |
| Public archives | DVIDS, Wikimedia Commons, Internet Archive, NASA images (`images-api.nasa.gov`), Library of Congress, Openverse, Bilibili | `vf-source/scripts/dvids.py`, `commons.py`, `source.py` | none / per-API keys in vf-source `secrets/` |
| Stock | Pexels, Pixabay, Unsplash (capped fallback) | `vf-source/scripts/source.py` | `pexels.key` etc. in vf-source `secrets/` |
| Map data | NASA GIBS (Blue Marble, SRTM colour-index), NOAA ETOPO 2022, Natural Earth, historical-basemaps | skill `gfx/geo.js` (atrium, neo, critical-latitude, fathom, tactical-genius) | none |
| Mixkit | SFX fetched into the shared sound library | atrium `scripts/fetch_sfx.py` | none |
| Hugging Face | whisper model and Kokoro weights download (fallback/source) | `vf.mjs:1700`, Dockerfile Kokoro warm-up | none |
| **Telegram Bot API** | Failure alerts | `control-plane/src/alerts.ts:15` | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` |
| Claude / claude.ai | Orchestrating LLM; claude.ai Projects use the MCP connector; sealed `claude` CLI runs write part code (gta/aviation/paper-style `run_sealed.py`) | connector `/mcp`; skills | Claude account |
| Adobe Premiere Pro (MCP) | Only the local helper skills `align-images`, `cut-silences` | `~/.claude/skills/align-images`, `cut-silences` | n/a |
| GPU slow-mo (RIFE) | Trialled 2026-12-10 and **declined**; ffmpeg `minterpolate` stays | OPS_STATE | — |

---

## 7. Media / ML tools and where they run

| Tool | Runs on | Purpose | Code |
|---|---|---|---|
| ffmpeg / ffprobe | pods (BtbN 8.1.3), Macs (Homebrew) | Encode (x264, h264_nvenc), concat, mux, loudness (`ebur128`, target -14 LUFS, pref #72), previews, checks | `renderer/engine/ffmpeg.ts`, `renderer/agent/checks.ts`, skills' `sound.js`/`render.js`, `scripts/host.py` |
| Headless Chromium (Playwright) | pods; Mac for lab only | Registry-style frame capture via `window.__seek(t)` | `renderer/engine/render.ts` |
| `@napi-rs/canvas` | pods | Canvas drawing in skill engines (most skill styles) | `~/.claude/skills/<id>/engine/` |
| whisper.cpp | GPU pods (CUDA), Mac (Metal) | Word timings, retake detection | `vf stage voice|clean`, `scripts/host.py plan` |
| demucs (`htdemucs`) | pods / Mac on `--separate` | Vocal/music separation of reference audio | skill `prepare_voice.mjs`; note it passes `-d cpu` on Linux (`prepare_voice.mjs:30`) although `vf.mjs:316` says sound stages run CUDA |
| Kokoro-82M | pods (kokoro-js, CPU ONNX); paper-style Mac venv (kokoro-onnx) | TTS when voiceover is text | `renderer/engine/voice.ts` |
| yt-dlp | pods + Macs | Footage/reference download | Dockerfile, vf-source |
| numpy/scipy/soundfile | pods + Macs | Blockworld score synth, `slipcut.py` quiet-point snapping, audio analysis | `renderer/audio/blockworld/`, `scripts/slipcut.py` |
| Blender | GPU pods (atrium only, fetched at run time) | 3D shots | atrium `engine/blender/get.sh` |
| flat2d engine | Chromium | Data-driven flat 2D kits (actors/shapes/sets as JSON) + QA (`qa.mjs`, `validate.mjs`, `repeat-check.mjs`) | `engines/flat2d/`, `docs/ENGINE_FLAT2D.md` |
| Fonts (OFL) | engine/kit | Inter, Montserrat, Poppins | `engines/flat2d/fonts/` |

---

## 8. Repo scripts quick map

| File | Lang | Role |
|---|---|---|
| `scripts/vf.mjs` (+ `scripts/vf`, `scripts/win-bin/`) | Node | The CLI (command dispatch `vf.mjs:2035-2240`: hook, hooks, samples, prefs, pref add/retire, usage, timer(s), access, docs publish, footage, assets, stage, upload-take, ingest, setup, pull, push, status, track/untrack, migrate-storage, repack, gc, resolve) |
| `scripts/footage-bundle.mjs` | Node | Bundle layouts for `footage`/`stage` jobs (`cleanStage`, `voiceStage`, `soundStage`, `doomsdayBundle`, `folderBundle`) |
| `scripts/preflight.mjs` | Node | Local checks before upload/rent (missing scripts, host flashes, etc.) |
| `scripts/pack-style.mjs` | Node | Pack a custom kit package (≤ 8 MiB tar.gz + b64) |
| `scripts/styles-page.mjs`, `prefs-text.mjs` | Node | Samples page, prefs text formatting |
| `scripts/host.py` (1060 lines) | Python | Talking-head plan/cut/check/compose/scan (`docs/host/`) |
| `scripts/slipcut.py` | Python | Drop slips from an EDL at quiet points |
| `scripts/google_oauth.py` | Python | One-time Drive refresh token + smoke test |
| `scripts/drill.ts`, `scripts/vf-selftest.sh` | TS / bash | Fault drills; CLI self-test |
| `renderer/tools/lab.ts` | TS | Local style lab: refs download, sample render, compare |
| `bench/plan-60s.json` | JSON | Weekly GPU benchmark plan |

---

## 9. Not found / uncertain

- No Cloudflare Queues, Durable Objects or Workers AI bindings in `wrangler.jsonc`.
- No repo-level Python `requirements.txt`/`pyproject.toml`; Python deps are installed inline (Dockerfile, `vf setup`, skill scripts).
- No Remotion (explicitly excluded by `docs/KIT_WORKFLOW.md`).
- Exact GrowFaceless API surface: only the base URL and key handling were checked (`gfd.mjs`, 47 KB, not read in full).
- Lockfile-resolved versions of control-plane deps were not read; table shows `package.json` ranges.
