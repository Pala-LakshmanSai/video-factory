# Recent improvements, measured results and open issues (2026-12-07 → 2026-12-11)

Read this after 00-09. It is the current state of the speed work: what was built and pushed, what tests showed,
and what is still open. Newest facts first; `docs/OPS_STATE.md` has the full log.

## Goal
One video, voiceover or talking-head take in → final render in ~/Downloads, in **2 hours or less** (pref #201),
all compute on RunPod (pref #124). Baseline full-video timing test (gs-amazon-1209, 2026-12-09): **3 h 36 min**.
The fixes below were built from that test. A new full timed video against the 2 h target has **not** been run yet:
that is the next thing to do.

## Built and pushed (all on `main`, Worker and renderer image live)

### Stage 1: take in, clean, voice
- **Drive takes ingested pod-side** (`vf ingest <drive link> --job <dir>`, `vf stage clean <link>`): the pod pulls the
  file into factory storage; 2.58 GB in 3.5 min (was ~10.5 min through the Mac). `<job>/ingest.json` records the stored
  copy so later stages do not fetch again (8489437).
- **Clean plan first, cut once:** `vf stage clean --plan-only` plans from a stream-copied audio track while the video
  uploads: 95 s (was ~7.5 min). Then `--edl <reviewed edl.json>` cuts once (28739a2, 8489437).
- **Takes upload as resumable 512 MiB parts** joined on the pod (28739a2).
- **Whisper on the GPU** (pref #196, d635b3c): CUDA whisper, a 26.8-min voiceover transcribes in ~35 s. Voice, clean,
  sound and check stages run on GPU pods; renders run on CPU pods.
- **Retake review lists only flagged spans** (look-alikes, cut-offs, self-corrections, number slips, whisper p<0.3, every
  auto-cut): 147 of 418 chunks to read instead of all, and all known slips were flagged (7913e47).
- Cut at 1440p by default (`HOST_HEIGHT`), no upscaling of small takes; audio-only voiceovers accepted (64d4ad2, 314316d).
- NVENC for the host cut tested and left **off** (opt-in `HOST_ENC=nvenc`): only 11-41 % faster, many RTX 4090 pods lack
  NVENC, and joins can land one frame off (0a71212).

### Stage 2: footage sourcing
- **Per-range protocol** (vf-source skill `ranges.py claim/stage/check/merge`): sourcing is split into ranges that run as
  parallel RunPod CPU stages, each with its own gate (shot pass mark ≥3, good-steward ≥4; caps per range; blur_max 10;
  repeat ledger max 3 beats per source; one retry then fallback). The merge is a script, not an agent (de2e3a8).
  Pod test: 6 beats in 111 s / $0.03, warm retry 6 s.
- **4 ranges at once reuse 4 warm pods** instead of renting new ones (df01b60, Worker ef2365c4).
- `source.py`: 60 s timeout per provider (a hung provider no longer blocks the rest); GrowFaceless errors are shown.
- `VF_YT_NO_COOKIES=1` (vf-source `source.py`): skip the YouTube cookie session when it returns HTTP 403.

### Stage 3-4: build, render, QA
- **Chunk cache** in all engines: unchanged chunks are not rendered again on a re-render (7f34aca, 85d4442).
- **Warm `vf stage` workbench:** a pod stays open between stage calls of one video, so later stages skip boot (85d4442).
- Moving 540p preview + checks with an ETA (`VF_PROGRESS`); render audit on the preview by 4 parallel agents before one
  1080p final (vf-workflow "Stage 4").
- npm cache in the renderer image; single-thread preview stills; 16-vCPU GPU pods tried first where a GPU is needed
  (b62c18f, 7f34aca).
- FrameReader end-of-clip retry in all 25 skill engines + test; compositor float shot-end fix (505567e, e540f8a).
- **Preflight before upload:** `vf stage` fails at once when the command runs a script the bundle lacks; failure messages
  lead with the cause line (d79324b). Failure audit of 177 failed jobs drove this.
- No on-screen credits anywhere and no CC BY / BY-SA sources (pref #203); map bases moved to public-domain NASA SRTM +
  NOAA ETOPO 2022.
- Video timers: `vf timer start <job> --title "<title>"`, `vf timers`; live dashboard /admin/usage/timers.

## Tests and what they decided
| Test | Result | Decision |
|---|---|---|
| Same-bundle render, CPU pod vs RTX 4090 pod (johnson-boo, 19.5-min video, 2026-12-10) | Preview at +9.0 vs +10.1 min, 10.6 pod-min each, $0.169 vs $0.157, identical output | Keep CPU-first renders. Frames are drawn on the CPU (Chromium `--disable-gpu`, `@napi-rs/canvas`) and encoded with x264, so a GPU sits idle |
| Render profile (x264 medium) | ~37 % drawing, ~60 % encoding, ~3 % decoding of CPU time | Render speed depends on CPU cores and CPU generation, not the GPU |
| RIFE GPU slow-motion (2026-12-10) | ~7× faster than minterpolate, but blended shots on fast montages | Declined: keep CPU minterpolate |
| Pod-step benchmark on one 27:50 talking-head video (wv-1210 take, 2026-12-10, production RunPod) | Ingest 402 s, clean plan 210 s, clean cut + voice 1,489 s, sound 385 s, final render 1,587 s (pure render 671 s on EPYC 9655P, 32 vCPU): **67.9 min of pod steps, ~$0.77** (~$1.63 with failed tries) | See open issues 1-6 below |

## Open issues (found 2026-12-10, not fixed yet)
1. **Slow uploads from a reused warm pod (biggest).** A warm RTX 4090 workbench in EU-RO-1 twice failed to upload two
   459 MB sound files (14.8 min and 9 min, "could not be uploaded"); a fresh pod in EUR-IS-2 uploaded both in 31 s.
   Fix idea: when a warm bench's upload rate falls under a floor, abandon it and rerun on a fresh pod.
2. **Clean cut moves too much data.** The cut itself took 519 s, then ~8 min pod upload + ~8 min Mac download of the
   2.45 GB `host.mp4`. Fix idea: keep `host.mp4` in storage and hand later stages its link instead of round-tripping
   through the Mac.
3. `vf stage clean --edl <relative path>` resolves the path against the repo, not the job folder (absolute path works).
4. `vf stage sound` needs `voice.wav` in the job root, but the clean cut with `--voice` writes it to `<job>/voice/`.
5. `ingest.json` keys by the exact link text: the same Drive link with and without `?usp=drive_link` fetches again.
6. A returned file named `render.log` overwrites the step's own log, losing the printed done/cost line.
- **GrowFaceless balance is $0** (402 quota_exceeded): sourcing falls back to yt-dlp + Pexels and stock share goes over the
  cap. Top up before sourcing a video for publishing.
- Uncommitted local change (not on `main`): `scripts/footage-bundle.mjs` makes `vf stage clean --plan-only` on a stored
  take also return `take.flac`, so an audio-only clean needs no video. Untested on `main`.

## Next steps, in order
1. Fix open issues 1-6 (1 and 2 save the most time), pod-test each on RunPod.
2. Run one full timed video (`vf timer start`) end to end against the 2 h target and record it in OPS_STATE.md.
