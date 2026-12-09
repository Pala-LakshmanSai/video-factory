# Video Factory — project rules for Claude

## Sync: one source of truth for every Claude account and machine (docs/SYNC.md)
- **Owner preferences are live in the cloud**, not in local memory. The SessionStart hook prints them; read them
  and follow them. `node scripts/vf.mjs prefs` lists them again.
- When the owner states a lasting preference (always/never/from now on, or a correction to how a style should
  look or be made), save it at once: `node scripts/vf.mjs pref add <global|style-id> "<one clear rule>"`, and
  `node scripts/vf.mjs pref retire <id> "<why>"` for the one it replaces. Never save preferences only in auto-memory
  or CLAUDE.md; claude.ai Projects read the same store through the connector (`project_brief`, `style_guide`).
- Skills (every `~/.claude/skills/<name>` that `node scripts/vf.mjs status` lists under server roots) and
  `style-kits/` are synced files: edit them in place; the Stop hook pushes changes in the background
  (`node scripts/vf.mjs push` to do it now, `status` to see pending changes). A new skill or kit folder that should
  sync: `node scripts/vf.mjs track <name> ~/.claude/skills/<name>` (or `@repo/<dir>`).
- If the session-start context reports SYNC CONFLICTS, resolve them first (`vf resolve <root:path> --keep local|remote`).
- Code, registry styles, docs and these rules sync through git (the hook fast-forwards `main`); commit and push them as
  usual. CI publishes the claude.ai docs from main (PROJECT_INSTRUCTIONS, styles/, prompts/, the installers); skill
  styles reach claude.ai by themselves (`style_guide` serves each skill's live SKILL.md).
- A machine signed in with a team access key cannot push to git (the session-start line says so): never commit there.
  Share a new style as a skill (it syncs by itself) and preferences with `vf pref add`.
- Ops facts about the live factory: docs/OPS_STATE.md (keep it current instead of writing them to local memory).

## Layout rule for every style (owner, 2026-11-16)
Never overlap two or more infographics or texts (titles, labels, numbers/counters, charts, boards, cards, arrows,
props used as graphics, images). Give each its own clear space, fully inside the safe area and never under the
letterbox bars. Every text must stand out clearly from what is behind it: contrast at least 4.5:1, with a solid
plate behind text on light or busy backgrounds. This applies to registry styles, kit packages and the flat2d engine
alike; flat2d enforces it in `engines/flat2d/tools/qa.mjs` (0 errors before packing) and the engine draws contrast
plates automatically. Details: docs/ENGINE_FLAT2D.md "Layout and contrast".
Text boxes (owner pref #92, blocker): every plate/card/tag/bubble is sized from its measured text, the text centred on
both axes with equal padding (within 4 px), never touching or crossing the box edge, no offset/heavy shadow. Check each
text card on an extracted still before rendering and in the render audit.

## Copyright and YouTube policy (owner prefs #94, #95, blocker)
No copyrighted third-party content in any video: only verified public domain, CC BY / BY-SA / CC0 (uploader owns it,
credited), Pexels/Pixabay/Unsplash, NASA, our own graphics, own music and AI stills. Never standard-licence YouTube,
TV/news/film/trailer/game footage, company ads, copyrighted songs, or unlicensed archive.org items; fair use only when the
video comments on that exact item (seconds, credited, reason recorded). Videos must be original, transformative work
under YouTube's copyright and reused-content policies. Never lower quality to comply: use a drawn card or AI still.
Exception, good-steward only (pref #123): YouTube excerpts of any licence, 1-6 s, zoomed, brightness-shifted, overlaid and
channel-credited on screen (the skill's `G.youtubeLook`); CC/stock clips with a verified owner play clean.

## Starting a video (owner, 2026-12-01)
"Show me every style" (or any ask to see/compare styles): run `node scripts/vf.mjs samples` (opens a page with every
style's ~90 s sample, synced root `samples`). A new style is not finished until `samples/<id>.mp4` exists (cut a
~90 s 720p excerpt of its approved render on a pod) and is pushed.
Once the owner sends a voiceover or talking-head take, run the whole video to the final render with no stops,
approvals or "continue" (owner pref #194, `vf-workflow` skill: one chat, each stage in a fresh subagent).
When the owner says "start" or asks for a new video without saying these, ask only what is missing, in order (AskUserQuestion): 1) talking-head video or the
usual voiceover/script, 2) which style (every ready registry style + every skill style, critical-latitude included; first run
`node scripts/vf.mjs samples` so the owner can watch every style's sample in the browser),
3) talking head only: full screen or corner, and pacing (tight/medium/loose, medium by default). The raw take is
cleaned first (`vf stage clean`: pauses trimmed to the pacing, retakes cut keeping the last try); its audio is the voiceover; the host goes over
the style video by docs/host/README.md (full screen: docs/host/FULLSCREEN.md, corner: docs/host/CORNER.md,
`scripts/host.py check` before rendering, `vf footage --host`).
Video timers (owner, 2026-12-08): as soon as a new video's job folder exists, run
`node scripts/vf.mjs timer start <job folder> --title "<title>"` (it records when the owner asked, read from this session).
One job folder per video, named for that video: never reuse a folder another video or session uses; if timer start says
the folder is taken, make a new folder. The video counts as finished when its last final render is done. When the owner asks how long videos took / when they started: `node scripts/vf.mjs timers [--days N] [--by <name>]`
(every person and machine; live page https://video-factory.lakshmansai121.workers.dev/admin/usage/timers).

## Setup guide / new person (owner, 2026-12-05)
Before giving an install line or key, ask (AskUserQuestion) whether it is for a VA or for the owner/a team member.
VA: `node scripts/vf.mjs access add "<name>" --read-only` (every style, no changes to styles/kits/preferences, no API keys:
Kie runs through the factory and is logged). Member: the same without `--read-only`. What each person made:
`node scripts/vf.mjs usage`, or the live dashboard https://video-factory.lakshmansai121.workers.dev/admin/usage (docs/SYNC.md "VAs").

## Rendering
RunPod is the default and only place for renders and compute (owner pref #124): never fall back to the Mac; on a pod
failure fix the cause and retry on RunPod. Never reduce render parallelism to save effort: local renders go through `renderer/engine/render.ts` (`renderFinal`
sizes capture workers from the CPU count); cloud renders are one GPU job per video at any length.
Local samples: `node renderer/tools/lab.ts sample <plan.json>`; reference comparison: `lab.ts refs` / `lab.ts compare`.

## Pointers
- Reusable prompts: docs/prompts/ (new account setup, style creation, channel clone from a link, style refinement against a channel).
- Pipeline and kits: docs/KIT_WORKFLOW.md, docs/ENGINE_FLAT2D.md, renderer/styles/README.md.
- claude.ai Project: docs/PROJECT_INSTRUCTIONS.md is served live; Projects only need the bootstrap in
  docs/prompts/NEW_ACCOUNT_SETUP.md.
