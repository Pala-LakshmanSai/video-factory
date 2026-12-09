# Handover: pipeline speed fixes (2026-12-09)

Goal from the owner: every video done in about 2 h max (pref #201), no stops, GPU used for GPU work. This file is everything the next
chat needs; don't re-read the old conversation.

## Why videos took 19 h (measured from 4 session logs)
- 10-14 h per video: the session ended a stage and waited overnight for "continue <job>" (old pref #172).
- 1.1 h: Mac internet outage (ENOTFOUND) in every session.
- Active time lost to: 4.8 GB take uploads failing (ECONNRESET), Google Drive refusing repeat downloads, host video
  re-cut 5-7 times (missed retakes + a reused pod running a stale edl.json), whisper running CPU-only on GPU pods
  (doom-face-theory: 27-min voiceover hit the 30-min cap on an RTX 4090), beat-by-beat clip picking.
Details: docs/OPS_STATE.md "2026-12-09 Speed audit".

## Done and live (synced skills / prefs / git main)
- Prefs: #194 full autonomy (retired #172), #196 GPU for GPU work, #197 GrowFaceless first + stock only as capped
  fallback for generic b-roll (retired #161, #195), #198/#199 DVIDS/NASA allowed for inside-the-ranks-usa and
  wendover-productions, #200 good-steward footage order (retired #87).
- `vf-workflow` skill rewritten: one main chat, each stage (plan, source, build, QA) in a fresh subagent joined by
  jobs/<job>/HANDOFF.md, never stops. All 28 style skills point to it. CLAUDE.md "Starting a video" updated.
- `vf-source`: `source.py batch <chapter.tsv> <dir>` (TSV: beat, query, words, seconds, generic=y): transcript-first
  picks fetched in parallel, the rest on look_NN.jpg sheets (6 beats x 4 thumbs); stock capped at `stock_share`
  (15 %). GrowFaceless job limit in `~/.claude/skills/vf-source/limits.json` (`growfaceless_jobs`, now 20; owner may
  raise it). Stock removed from all style source.json defaults. Tested live (3 and 7 beats).
- host.py: word-level retake scan (found 11 of 19 retakes wv-skincare's clean missed); selftest passes.

## Committed, NOT live until the new renderer image is pinned
- d635b3c: renderer/Dockerfile builds whisper.cpp with CUDA + runtime CPU backends; `vf stage voice|clean|sound|check`
  default to GPU pods; `vf stage check` prints the GPU and whisper backend. (CI run 48253239176 passed.)
- 28739a2: files > 1 GiB upload as 512 MiB parts (scripts/vf.mjs splitBig), joined by the pod agent
  (renderer/agent/footage.ts joinParts, test in renderer/test/footage.test.ts); warm pods forget returned files
  (renderer/agent/main.ts, the stale-edl bug); `vf stage clean --plan-only` then `--edl <edl.json>` (cut once,
  content-named); Drive link serving HTML fails fast. docs/host/README.md step 0 rewritten.
- Until pinned: do NOT clean a raw take over 1 GB (the old agent can't join parts).

## Next steps, in order
1. Wait for renderer CI run 48263165867 (image for 6f59669) to pass; take the pushed digest from its log/summary.
2. `gh workflow run qualify-image.yml -f digest=sha256:...` and wait for it to pass.
3. Pin: set PINNED in .github/workflows/renderer.yml and RENDERER_IMAGE in control-plane/wrangler.jsonc to that
   digest (same as commit 2319f4b), commit "Pin renderer image ... [skip ci]", push, then
   `cd control-plane && npx wrangler deploy`. Jobs already running keep their own pinned image.
4. Pod tests:
   - `node scripts/vf.mjs stage check` -> must print a GPU name and "whisper backend: ... CUDA".
   - Voice timing speed: `vf stage voice` on a ~25-min voiceover (e.g. jobs/doom-face-theory/vo.mp3 copied to a
     scratch job folder, skill doomsday) -> expect a few minutes, was > 30 min.
   - Part upload: `vf stage clean <a >1 GB take> --job <scratch>/host --plan-only` -> log shows "joined ... from N parts".
5. Full-video test in a NEW chat (owner's request): owner sends a voiceover or take + style; follow vf-workflow with
   no stops; `vf timer start` at the start; report the total time against the 3 h target and which stage took longest.
6. Add the results to docs/OPS_STATE.md.

## Still running from before (not touched here)
Videos wv-skincare, wendover-host-1, doomsday-everything, doom-face-theory each have their own open session; don't
reuse their job folders (one folder per video).
