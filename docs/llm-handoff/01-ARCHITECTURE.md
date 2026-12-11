# 01 — Video Factory architecture (LLM handoff)

Audience: another LLM agent (e.g. Claude Code) taking over this repo. Facts are from the code and docs as of
2026-12-10 (HEAD `844c604`). Paths are repo-relative unless they start with `~`. Secrets are named, never shown.

Read next: `CLAUDE.md` (project rules, binding), `docs/SYNC.md`, `docs/OPS_STATE.md` (live ops log, newest at bottom),
`docs/KIT_WORKFLOW.md`, `docs/SPEC.md` + `docs/CONTRACT.md` (original render-system spec), `~/.claude/skills/vf-workflow/SKILL.md`.

---

## 1. One-paragraph summary

A Mac/Windows machine running **Claude Code** (with style **skills** and **hooks**) is only an *orchestrator*: Claude
writes plans/edits and looks at previews. Every compute step (voice timing, take cleaning, footage download, AI
pictures, keying, sound mix, renders) runs on short-lived **RunPod** pods. Pods are rented, tracked and killed by a
**Cloudflare Worker control plane** (`video-factory.lakshmansai121.workers.dev`), which also serves an **MCP server**
(the claude.ai / Claude Code "Video Factory" connector), a **sync API** (owner preferences, skills, kits, docs), the
installers, and usage/timer dashboards. Finished videos go to **Google Drive** (uploaded by the pod through a
Worker-brokered resumable session) and, by owner pref #12, are saved locally as `~/Downloads/<title>.mp4`.

---

## 2. Components

| # | Component | Where | Role |
|---|---|---|---|
| 1 | Orchestrator machine | owner Mac (repo on external drive `/Volumes/KIOXIA/...`), team Macs/Windows (`~/video-factory`) | Claude Code + skills + hooks; never renders (owner pref #124, CLAUDE.md "Rendering") |
| 2 | `scripts/vf.mjs` (`scripts/vf` wrapper, 2273 lines) | repo | CLI: sync, prefs, access keys, `stage`, `footage`, `ingest`, timers, usage, setup, hooks |
| 3 | Claude Code hooks | `.claude/settings.json` | SessionStart → `vf hook session-start` (git ff + pull + print prefs); UserPromptSubmit → `hook prompt` (announce pref changes, bg file pull ≤1/min); PostToolUse → `hook beat` (video activity beat for timers); Stop → `hook stop` (bg push). User-level copies for job folders outside the repo: `~/.video-factory/hook.mjs` (installed by `vf setup` / `vf hooks`) |
| 4 | Skills | `~/.claude/skills/<id>/` (synced, not git) | Style skills (fathom, gta, doomsday, good-steward, ...), plus `vf-workflow` (the 4-stage driver) and `vf-source` (shared footage sourcing) |
| 5 | Control plane (Worker `video-factory`) | `control-plane/` (Hono + `@cloudflare/workers-oauth-provider` + `agents` MCP handler) | MCP tools, agent API for pods, `/sync/*`, `/admin/*`, `/install`, `/team`, `/styles`, `/upload/*`, crons |
| 6 | D1 database `video-factory` | `control-plane/migrations/0001..0017` | jobs, pods, events, previews, config, catalog_cache, sync_meta, sync_roots, sync_files, prefs, docs, access_keys, kie_calls, stage_tasks, balances, kept_footage, video_starts |
| 7 | KV `OAUTH_KV` | `control-plane/wrangler.jsonc` | OAuth provider state; Drive access-token cache (`control-plane/src/drive.ts:2`) |
| 8 | Object storage | `control-plane/src/blobs.ts:1-27` | Cloudflare **R2** bucket `video-factory-files` on a *separate* Cloudflare account (S3 API via `aws4fetch`, secrets `R2_ENDPOINT/R2_KEY_ID/R2_SECRET`); Backblaze B2 is the legacy fallback (`B2_*` vars/secrets). Prefixes: `blobs` (synced files, content-addressed `b2:<sha256>`), `footage/<sha256>` (bundles, models, takes), `footage/chunks/<key>.mp4` (chunk cache). Bytes never pass through the Worker: it issues 1 h signed links. |
| 9 | Renderer image | `renderer/Dockerfile` → Docker Hub `lakshmansai121/video-renderer@sha256:...` pinned in `wrangler.jsonc` `RENDERER_IMAGE` | Pod entrypoint `renderer/agent/main.ts` (under tini). Chromium render engine, ffmpeg (NVENC+x264), whisper.cpp CUDA, Kokoro TTS, yt-dlp, uv, python numpy/scipy |
| 10 | RunPod | `control-plane/src/runpod.ts`, `selector.ts` | GPU/CPU pods, one per video (final) or per stage (warm workbench) |
| 11 | Google Drive | `control-plane/src/drive.ts` | Final upload target; Worker holds the refresh token, pod gets only a `session_uri` |
| 12 | claude.ai Projects | connector `<worker>/mcp` | One-line bootstrap → `project_brief`; registry styles render fully in the cloud from a phone |
| 13 | Telegram | `control-plane/src/alerts.ts` | Failure alerts (job id + last 5 events) |
| 14 | GitHub | repo `Pala-LakshmanSai/video-factory` (private) + Actions | Code source of truth; CI builds image, tests Worker, publishes docs, tests Windows install |

---

## 3. System diagram

```
                       ┌──────────────────────────── Orchestrator machine (Mac / Windows) ───────────────────────────┐
  owner / team member  │ Claude Code ── skills (~/.claude/skills/*) ── hooks (.claude/settings.json → vf.mjs hook *)  │
  (voiceover, take,    │      │  Bash: node scripts/vf.mjs stage|footage|ingest|timer|pref ...                        │
   style, title)       │      │  MCP: video-factory connector (acquire_gpu, submit_job, wait_job, approve, ...)       │
                       └──────┼───────────────────────────────────────────────────────────────────────────────────────┘
                              │ HTTPS (GitHub token or vfk_ access key)                 ▲ signed R2 GET/PUT (direct)
                              ▼                                                         │
   claude.ai Project ──MCP──► ┌──────────── Cloudflare Worker "video-factory" (control-plane/src) ─────────────┐
   (any device)               │ /mcp        MCP tools (mcp.ts) behind OAuth (GitHub login or access key)        │
                              │ /sync/*     prefs, file index, docs, stage, footage, kie proxy, usage (sync.ts)  │
                              │ /agent/{job}/*  pod API, per-job Bearer token (agent.ts)                        │
                              │ /admin/*    status, usage + timers dashboards (admin.ts, usage-page.ts)          │
                              │ /install /install.ps1 /team /styles /upload/*  (index.ts)                       │
                              │ crons: watchdog 1 min · reaper 5 min · GPU benchmark Sun 03:00 UTC               │
                              │ D1 (DB) · KV (OAUTH_KV) · secrets (RunPod, Google, Kie, Telegram, GitHub OAuth)  │
                              └────┬───────────────┬────────────────────┬───────────────────┬───────────────────┘
                     REST/GraphQL  │               │ signed links       │ OAuth refresh     │ Bot API
                                   ▼               ▼                    ▼                   ▼
                              RunPod API      Cloudflare R2        Google Drive API      Telegram
                                   │          (video-factory-files)     ▲
                       create pod  ▼               ▲                    │ resumable PUT (session_uri only)
                              ┌──────── RunPod pod (Docker Hub image, renderer/agent/main.ts) ────────┐
                              │ /hello → /spec (long-poll) → heartbeat 15 s → previews/preview-video → │
                              │ upload-session → PUT to Drive → /done ; stage tasks: /output /result   │
                              │ /next-task (warm) ; /chunks (chunk cache) ; /kie/* (proxy)             │
                              │ self-destruct at TTL with pod-scoped RUNPOD_API_KEY                    │
                              └────────────────────────────────────────────────────────────────────────┘
```

---

## 4. Data flow for one video (skill style, e.g. good-steward / doomsday / fathom)

Driver: `~/.claude/skills/vf-workflow/SKILL.md` (owner pref #194: one chat, no stops; each stage in a fresh
subagent; stages hand off via `jobs/<job>/HANDOFF.md`).

```
 owner: voiceover / talking-head take (file or Drive link) + style
   │
   ▼  orchestrator: mkdir jobs/<job>;  vf timer start <job> --title "..."   (POST /sync/video-start)
 ┌─ STAGE 1 plan ────────────────────────────────────────────────────────────────────────────────────────┐
 │ vf ingest <drive link> --job <job>     pod curls the take straight into R2 (scripts/vf.mjs:408 ingest)  │
 │   (local file instead: vf upload-take; >1 GiB split into 512 MiB content-addressed parts)               │
 │ vf stage clean <take> --job <job> [--pacing] [--plan-only | --edl]   GPU pod: whisper-cli CUDA,         │
 │   scripts/host.py plan/cut → host.mp4 + edl.json (pauses trimmed, retakes cut)                          │
 │ vf stage voice <audio> --job <job> --skill <id>   GPU pod: word timings (+ demucs with --separate)      │
 │ Claude (Mac): transcript → beat list / shot spec                                                       │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────┘
   ▼
 ┌─ STAGE 2 source (≤4 parallel range subagents) ────────────────────────────────────────────────────────┐
 │ vf-source: source.py batch --no-fetch → gets.tsv (GrowFaceless first; PD archives; stock fallback)     │
 │ ranges.py claim → ranges.py stage (ONE RunPod CPU stage/range: downloads, blind+evidence sheets, scan)  │
 │ blind-check subagent → verdicts.json → ranges.py check → orchestrator: ranges.py merge                  │
 │ AI stills/clips (Kie.ai) + Suno music via `vf stage --cmd [... kie.mjs batch ...]` on pods             │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────┘
   ▼
 ┌─ STAGE 3 build ───────────────────────────────────────────────────────────────────────────────────────┐
 │ Claude writes edit.js / edit.json / plan.json for the skill engine                                    │
 │ node scripts/preflight.mjs (also run inside vf footage/stage)                                         │
 │ vf footage <job>/edit.json  |  vf footage --dir <dir> --cmd '[...]' --out x.mp4 --skill <id>           │
 │   → bundle files to R2 footage/<sha>, writes scene_plan.json {style:"footage", scenes[0].props.bundle} │
 │ MCP acquire_gpu {style:"footage", title, brief, ...} → submit_job {job_id, scene_plan}                 │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────┘
   ▼
 ┌─ RunPod final job (one pod per video, any length; CONSTANTS.MAX_VIDEO_MIN 180 sanity cap) ─────────────┐
 │ selector: COMPUTE_TIERS CPU → GPU/SECURE → GPU/COMMUNITY, region tiers (AP-IN-1 first), GPU_RANK        │
 │ pod boots image → /hello → /spec → /input/bundle → skill run.sh/render.js (chunk cache via VF_CHUNKS)   │
 │ renderer/agent/checks.ts: 960x540 preview mp4 + flash/black/host-shake/A-V-offset scan                  │
 │ state preview_ready                                                                                    │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────┘
   ▼
 ┌─ STAGE 4 QA / deliver ────────────────────────────────────────────────────────────────────────────────┐
 │ wait_job {until:"preview"} → preview_video link (1 h) → qa/preview.mp4                                 │
 │ 4 parallel audit subagents (stills per shot; pass mark ≥3, good-steward ≥4; layout/contrast prefs)    │
 │ fix: skill styles edit + resubmit (chunk cache re-renders touched chunks); registry: revise_scene      │
 │ approve (once) → pod renders/encodes final → /upload-session → resumable PUT to Drive → /done          │
 │ Worker verifies md5 + size via Drive API, sets reader:anyone, DELETEs pod                              │
 │ wait_job {until:"done"} → drive_link, gpu_minutes, cost_usd                                            │
 │ save ~/Downloads/<title>.mp4 (pref #12); timer finishes when the last final render is done             │
 └────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Registry-style path (claude.ai, no skills): `project_brief` → `style_guide {style}` → `acquire_gpu` (pod boots
while Claude plans) → `submit_job {scene_plan}` → pod renders scenes with Chromium (`renderer/engine/render.ts`),
TTS with Kokoro if the voiceover is text → `wait_job preview` (JPEG key frames) → `revise_scene` / `approve` →
`wait_job done` → Drive link. Custom kit packages: `scripts/pack-style.mjs` → `upload_package` → `scene_plan.package`.

### Pod job state machine (`control-plane/src/state.ts`, `docs/SPEC.md` §10)
```
provisioning → booting → waiting_for_plan → rendering → preview_ready → final_render → uploading → verifying → done
any → retrying (pod replaced, MAX_REPLACEMENTS 2) → booting ;  any → failed (no capacity / 3 render errors / budget)
also: rerendering (revise_scene), cancelled
```

---

## 5. Control plane (Cloudflare Worker) in detail

Entry `control-plane/src/index.ts` (route table in its header comment, lines 1-6, and `index.ts:120-128`).

| Area | File(s) | Notes |
|---|---|---|
| MCP server | `mcp.ts` (12 `registerTool` calls, lines 346-529) | Built with `@modelcontextprotocol/server` + `agents/mcp/server` `createMcpHandler`; OAuth via `OAuthProvider` (`index.ts:31`), sign-in by GitHub (`github-handler.ts`, locked to `ALLOWED_GITHUB_LOGIN` + `MCP_USERS`) or pasted `vfk_` access key (`github-handler.ts:84`). Revoked keys end sessions at once (`index.ts:35-46`). |
| Agent API (pods) | `agent.ts` | `/hello /spec /heartbeat /previews /preview-video /upload-session /done /error /input/{voiceover,package,bundle} /output /result /next-task /chunks /style-cache /bench /kie/*`; auth = per-job token (sha256 stored). |
| GPU selection | `selector.ts`, `config.ts`, `runpod.ts` | Live catalog (`api.runpod.io/v2/catalog`, cache 60 s), create via `rest.runpod.io/v1/pods` with v2 fallback (`runpod.ts:4,18-19,131`), GraphQL for some calls (`runpod.ts:322`). `COMPUTE_TIERS = CPU, GPU/SECURE, GPU/COMMUNITY` (CPU first, owner 2026-11-16; `config.ts`), `CPU_FLAVORS cpu5c, cpu3c`, `GPU_RANK` (RTX 4090 first; A100/H100/etc. excluded), `REGION_TIERS` (AP-IN-1 → EU-RO-1 → EU → JP → AU → US/CA). Stages ask `compute:"gpu"` for whisper/demucs (pref #196). |
| Limits | `packages/contract/src/index.ts:241-266` | `MAX_PODS_AT_ONCE 15`, heartbeat 15 s / dead 60 s, POD_TTL 30 min (scaled per length), cost cap = `MAX_COST_PER_JOB_USD + 0.15 × minutes`. |
| Stages + warm workbench | `stage.ts` | `POST /sync/stage`, `GET/POST /sync/stage/<job|task>[/cancel]`; idle pod per job folder/person/compute is reused (`WARM_IDLE_MIN = 10`); tasks `t_<hex>` in D1 `stage_tasks`; concurrent calls try every idle bench (`idleBenches`). |
| Watchdog / reaper / bench | `watchdog.ts` (1 min: queue, boot timeout, heartbeat loss, budget), `reaper.ts` (5 min: orphan pods, balance check), `bench.ts` (Sunday GPU re-rank with `bench/plan-60s.json`; needs `BENCH_ENABLED`) | Kill switches in `wrangler.jsonc` vars: `ADMISSION_ENABLED`, `ACQUIRE_ENABLED`, `BENCH_ENABLED`, `FAULTS_ENABLED`, `DEV_ROUTES`. |
| Drive broker | `drive.ts` | Refresh-token → access token (cached in KV), resumable session, md5 verify, share link. `/upload/input` + `/upload/plan` operator routes need `UPLOAD_TOKEN`. |
| Sync API | `sync.ts`, `blobs.ts`, `multipart.ts`, `access.ts` | `/sync/files /commit /roots /prefs /prefs/retire /docs /access /blob/ /blobs/gc /footage/ /footage-batch /footage-keep /style-cache/ /kie/ /usage /timers /video-start /video-beat /info`. Auth: `vfk_` key (SHA-256 in `access_keys`, roles owner/member/read-only) or GitHub token with Write on the repo. |
| Kie proxy | `usage.ts:24-58` | `/sync/kie/api/v1/...` → `https://api.kie.ai/...` with Worker secret `KIE_API_KEY`; paid POSTs logged to `kie_calls` (VA keys never see the key). |
| Dashboards | `admin.ts`, `usage-page.ts`, `timers-page.ts`, `styles-page.ts` | `/admin/status` (GitHub owner cookie), `/admin/usage` + `/admin/usage/timers` (separate password, PBKDF2 hash in `USAGE_PASSWORD_HASH`), `/styles` public sample page. |
| Packages | `packages.ts`, `plan.ts` | Custom kit packages kept 7 days; scene_plan validation. |

### MCP tools (live names; there is no tool literally named `preferences`)

| Tool | Purpose |
|---|---|
| `project_brief` | Live runbook (`docs/PROJECT_INSTRUCTIONS.md` from D1 `docs`) + all owner prefs. Call first in every chat. |
| `style_guide {style}` | Style doc (`docs/styles/<id>.md`, or a skill's live `SKILL.md`) + that style's prefs. |
| `list_styles` | Registry styles (ready/pending) + skill styles + signed sample links. |
| `add_preference` / `retire_preference` | Write D1 `prefs` (retire = owner only; read-only keys cannot add). |
| `acquire_gpu {style, title, brief, voiceover?}` | Create job + rent pod (requires `brief`; budget cap). |
| `upload_package {name, data_b64}` | Custom kit package (≤ 8 MiB) → `package_id`. |
| `submit_job {job_id, scene_plan}` | Plan to the pod (big plans: `/upload/plan`). |
| `wait_job {job_id, until: preview|done, timeout_s≤50}` | Long-poll; preview → frames / `preview_video` + `checks`; done → `drive_link`, GPU min, cost. |
| `approve {job_id}` | Final render + Drive upload. |
| `revise_scene {job_id, scene, patch}` | Re-render one scene (registry styles; max 3 per scene). |
| `release {job_id}` | Abort and delete the pod (only on explicit request). |

---

## 6. RunPod pods

| Topic | Fact | Source |
|---|---|---|
| Image | One image for everything (final renders, stages, bench); nothing installed at boot | `renderer/Dockerfile` |
| Entrypoint | `node /app/renderer/agent/main.ts` (env `JOB_ID, JOB_TOKEN, CP_URL, TTL_MIN` + RunPod's `RUNPOD_POD_ID`, pod-scoped `RUNPOD_API_KEY`); `--selftest`, `--bench` | `renderer/agent/main.ts:1-5` |
| Job kinds | registry style (Chromium templates), `custom` (kit package), `footage` (skill's own render script over a bundle; preview + approve + Drive), `stage` (one command over a bundle, returns files, no Drive) | `packages/contract/src/styles.ts:24-39` |
| Parallelism | Footage jobs read cgroup `cpu.max` → `VF_THREADS`, pinned with taskset; registry renders size capture workers from vCPU | `docs/KIT_WORKFLOW.md`, `renderer/engine/render.ts` |
| Chunk cache | `renderer/agent/vf-chunks.cjs` (`VF_CHUNKS`): chunk key = sha256 of frame range + what draws in it; stored on pod and in R2 `footage/chunks/` via `POST /agent/<job>/chunks` → a fix re-renders only touched chunks | `vf-chunks.cjs:1-20` |
| Preview + checks | One decode pass: 960x540 mp4 + luma/change scan (flashes, black runs, host jitter) + A/V offset by envelope xcorr | `renderer/agent/checks.ts` |
| Upload | Resumable Drive PUT in 32 MB chunks, md5 verified by the Worker; retry/resume on drop | `renderer/agent/upload.ts`, `docs/SPEC.md` §7 |
| Teardown | Worker DELETEs after verified upload; pod self-destructs at TTL; reaper deletes `vf-` orphans every 5 min | `main.ts` `selfDestruct`, `reaper.ts` |

---

## 7. Sync: preferences, skills, kits, docs, samples

| What | Truth | Transport |
|---|---|---|
| Code, registry styles, engines, docs, CLAUDE.md | git `main` | SessionStart hook fast-forwards; team machines without push rights rebase local commits or park them on `vf-local-<time>` |
| Owner preferences | D1 `prefs` | `vf prefs`, `vf pref add/retire`; printed by SessionStart; MCP `project_brief`/`style_guide`/`add_preference` |
| Skills (`~/.claude/skills/<id>`), `style-kits/`, `samples/`, `vf-secrets` | D1 `sync_files` index + R2 bytes | `vf pull` (session start, ≤1/min on prompt), `vf push` (after each turn); compare-and-set commits, sha256-verified downloads, conflicts → `.vf/local/conflicts/`, `vf resolve` |
| Live claude.ai docs | git → D1 `docs` | `.github/workflows/docs-sync.yml` runs `node scripts/vf.mjs docs publish` with `VF_DOCS_TOKEN` |
| Big shared assets | R2, manifest `.vf/assets.json` | `vf assets get|publish whisper-model|voice-models|sound-library` (1.6 GB / 0.35 GB / 1.2 GB) |
| Per-machine state | `.vf/local/state-<machine-id>.json`, `~/.video-factory/machine-id` | — |

Synced on purpose although secret-ish: skills' `secrets/kie.key` and repo `secrets/runpod.key` (root `vf-secrets`,
git-ignored) — but read-only (VA) keys never receive `secrets/*.key` (`docs/SYNC.md` "VAs").

---

## 8. Installers, team access, dashboards

| Item | Detail |
|---|---|
| Installers | `scripts/install.sh` (Mac, Homebrew: git node ffmpeg yt-dlp python@3.12 uv whisper-cpp, Chrome, Claude app) and `scripts/install.ps1` (Windows, CI-tested by `windows-setup.yml`); served by the Worker at `/install` and `/install.ps1?key=vfk_...`; both end by running `vf setup` |
| `vf setup` | deps check, pull, npm installs (repo + skill engines), Playwright headless shell, whisper `ggml-large-v3-turbo.bin`, voice models, paper-style uv venv (kokoro-onnx), connector registration, RunPod key install to `~/.runpod/config.toml`, user hooks |
| Access | `vf access add "<name>" [--read-only]` / `list` / `remove`; roles in D1 `access_keys` (migration 0010); team guide `GET /team` (`docs/team-setup.html`) |
| Usage | `vf usage [--days] [--by key:<name>]`; `/admin/usage` (per person: videos, pod steps, GPU cost, Kie generations; Kie credit = $0.005) |
| Timers | `vf timer start <job> --title`, `vf timers`; D1 `video_starts` + beats (migrations 0016-0017); `/admin/usage/timers` |
| Samples | `vf samples` opens a page of every style's ~90 s sample (`samples/<id>.mp4`); public `/styles` |

---

## 9. Two style families (brief; styles are covered in depth elsewhere)

| Family | Where defined | Renders with | Driven from |
|---|---|---|---|
| **Registry styles** (explainer, bold-shorts, documentary, stickman, flatglow, pov, blockworld, discovery, custom) | `packages/contract/src/styles.ts`, code in `renderer/styles/<id>/` (HTML templates with `window.__seek(t)`, contract in `renderer/styles/README.md`), docs `docs/styles/*.md` | `renderer/engine/render.ts` (Playwright Chromium frames → ffmpeg) on the pod | claude.ai or Claude Code via MCP only |
| **Skill styles** (~28: fathom, gta, doomsday, good-steward, aviation, paper-style, atrium, oversimplified, neo, wonny, washington-minutes, ...) | `~/.claude/skills/<id>/SKILL.md` + `engine/` + `scripts/` (synced, not git) | Each skill's own engine (mostly Node + `@napi-rs/canvas` + ffmpeg; paper-style uses puppeteer-core; gta/doomsday family python+ffmpeg) run on pods as `stage`/`footage` jobs | Claude Code with skills + `vf stage`/`vf footage` + MCP |

Kit path in between: `style-kits/` + `engines/flat2d/` (shared flat 2D engine, QA `engines/flat2d/tools/qa.mjs`) →
per-video package → registry style `custom` (`docs/KIT_WORKFLOW.md`, `docs/ENGINE_FLAT2D.md`).

---

## 10. CI/CD and deploy

| Workflow | Trigger | Does |
|---|---|---|
| `renderer.yml` | push to main touching `renderer/** packages/** bench/**` | tests, golden frames, buildx image, smoke render, push to Docker Hub (digest then pinned by hand in `wrangler.jsonc`) |
| `qualify-image.yml` | manual (digest input) | qualify an existing image digest without rebuilding |
| `control-plane.yml` | control-plane paths | `tsc --noEmit` + `vitest run` |
| `docs-sync.yml` | push to main touching docs / vf.mjs / installers | `vf docs publish` |
| `windows-setup.yml` | install.ps1 / vf.mjs / renderer changes | runs the Windows installer on `windows-latest` |
| `runpod-registry.yml` | manual | registers Docker Hub credentials in RunPod (GraphQL) → `RUNPOD_REGISTRY_AUTH_ID` |

Deploy order (OPS_STATE): `wrangler d1 migrations apply --remote` then `wrangler deploy`. Rollback: `docs/ROLLBACK.md`.

---

## 11. Gotchas / discrepancies found

- `docs/Video_Factory_Architecture_v2.md` and `docs/SPEC.md` §9 say GPU tiers first; the code (`config.ts` `COMPUTE_TIERS`) tries **CPU first** for registry renders; stages request GPU explicitly.
- `wrangler.jsonc` still has `B2_BUCKET`/`B2_ENDPOINT` vars and a comment saying sync uses GitHub release assets; live storage is R2 when `R2_*` secrets exist (`blobs.ts:19-27`).
- CLAUDE.md's copyright section says CC BY/BY-SA allowed with credit; newer owner pref #203 (OPS_STATE 2026-12-09, `vf-source` SKILL.md) says **no credits anywhere and no CC BY/BY-SA sources**. Live prefs (`vf prefs`) win.
- `wait_job` caps at 50 s per call; poll repeatedly. Concurrent `revise_scene` on one job: only the last re-renders.
- Never render locally (pref #124); never enable paid switches or rent pods for tests without owner approval (OPS_STATE).
- A team machine signed in with an access key cannot push git: never commit there.
