# 09 — REA reverse-engineering pass

Tool: REA (https://github.com/morluto/rea), run through its MCP server (`mcp__rea__*`) on 2026-12-10.

## What REA is good for here (and what not)
REA is built for **shipped artifacts** (binaries, ASAR/Electron apps, bundles, APKs, firmware). Video Factory is a
plain source repo, so REA adds a static, evidence-backed cross-check of the code paths, not a replacement for reading
the source. Docs 01-08 were written from the source itself; this file records what REA confirmed.

## Runs
| Run | Target | Result |
|-----|--------|--------|
| `analyze_javascript_application` (whole dir) | `control-plane/` | timed out at 300 s: the dir has ~10.4k files because `node_modules/` is inside it |
| `analyze_javascript_application` with `source_paths` | `control-plane/src/{index,mcp,agent,packages,drive,access}.ts` | OK, coverage partial (by design: 10,410 unselected files are dependencies) |

Stats of the scoped run: 6 TS sources parsed, 0 parse failures, 12,944 AST nodes, 270 findings,
387 call-flow relations, 5,946 data-flow relations, 261 promise-ownership relations, 13 outbound request sites,
2 timers, 0 child-process spawns (correct: a Cloudflare Worker cannot spawn processes).

Tip for the next run: point REA at the source files only (`source_paths`), or at a copy of `control-plane/src`
without `node_modules/`, and raise `analysis_timeout_ms`.

## External endpoint map (static, from tracked code + the main skills)
Every host the code talks to. This is the authoritative list of outside services (see 07 for accounts/keys).

| Host | Used by | Purpose |
|------|---------|---------|
| `api.runpod.io` (GraphQL), `rest.runpod.io` | `control-plane/src/runpod.ts`, `renderer/agent/main.ts`, `packages/contract/src/index.ts`, `scripts/vf.mjs` | create / list / terminate GPU and CPU pods |
| `video-factory.<account>.workers.dev` | `scripts/vf.mjs`, installers, MCP clients | the control plane itself (MCP, sync, jobs, admin dashboards) |
| `<acct>.r2.cloudflarestorage.com` | `control-plane/src/blobs.ts`, pods | R2 object storage (packages, takes, renders, sync packs) |
| `s3.us-west-004.backblazeb2.com` | `control-plane/wrangler.jsonc`, `blobs.ts` (legacy) | old Backblaze B2 storage, superseded by R2 |
| `oauth2.googleapis.com`, `www.googleapis.com` | `control-plane/src/drive.ts`, `scripts/google_oauth.py` | Google Drive upload of finished videos (refresh-token OAuth; the script mints the token) |
| `drive.usercontent.google.com` | `scripts/vf.mjs` `ingest` | pod-side fetch of owner Drive links |
| `api.github.com`, `uploads.github.com` | `control-plane/src/{github-handler,admin,sync}.ts`, `scripts/vf.mjs`, `scripts/install.ps1` | GitHub OAuth for the MCP connector, sync, releases/uploads |
| `claude.ai` | docs / connector | claude.ai Project connector |
| `api.kie.ai` | skills' `scripts/kie.mjs` + `scripts/music.mjs`, `control-plane/src/usage.ts` (usage/balance) | Kie.ai image/video/music generation |
| `api.growfacelessapi.com` | `vf-source` | GrowFaceless footage search + clip download (primary source, pref #197) |
| `www.dvidshub.net` | `vf-source`, `dvids.py` | US military public-domain footage |
| `images-api.nasa.gov`, `images.nasa.gov` | `vf-source` | NASA public-domain media |
| `commons.wikimedia.org`, `archive.org`, `www.loc.gov`, `api.openverse.org` | `vf-source` | PD / CC archives |
| `api.pexels.com`, `pixabay.com`, `api.unsplash.com` | `vf-source` | stock fallback (capped) |
| `www.youtube.com`, `i.ytimg.com`, `r.googlevideo.com` | `vf-source`, yt-dlp | YouTube excerpts / thumbnails |
| `api.bilibili.com`, `search.bilibili.com` | `vf-source` (wonny) | Chinese social posts |
| `fonts.googleapis.com`, `fonts.gstatic.com` | `control-plane/src/{index,usage-page}.ts`, `scripts/styles-page.mjs` | fonts for the dashboard / styles pages |
| `huggingface.co` | `renderer/engine/voice.ts`, `scripts/footage-bundle.mjs`, `scripts/vf.mjs`, CI | model weights (whisper etc.) |

`*.test` hosts (`cp.test`, `drive.test`, `upload.test`, `x.test`) appear only in tests.

## Confirmed by REA vs docs
- The Worker never spawns processes: all compute is delegated to RunPod pods (matches pref #124 and doc 01).
- Outbound requests from the Worker are fetch-only (13 sites in the 6 core files): RunPod, R2, Google OAuth/Drive,
  GitHub. No queue/Durable Object clients (matches doc 01's "D1 state + cron" note).
- Periodic work runs in the Worker's `scheduled()` cron handler (`control-plane/src/index.ts:132`): e.g. chunk GC, a daily 06:00 UTC task.
