# Reusable prompt: clone a YouTube channel's look as a new style (one input: the channel link)

Paste into Claude Code opened in the Video Factory repo and replace the link. Claude studies the channel's most
popular videos and builds a style named after the channel. It makes 3-minute samples over the channel's own voice,
compares them with the real video frame by frame and number by number, and keeps improving until a viewer could
take the output for the channel's own production. This is the process that built `fathom` (7 rounds, 2026-11-29).

```
Clone this YouTube channel's production style as a new Video Factory style:

CHANNEL: <https://www.youtube.com/@...>

Goal: videos in this style must feel made by the channel's own production team. Match their most popular videos
closely in visuals, continuity, pacing, storytelling, typography, graphics, sound design and overall quality. Work on
your own through every step and round. Ask me only once, at the start, to approve the money: Kie.ai credits and
RunPod renders, with your estimate, kept as low as still looks good (owner pref #70). Ask again only to go past that estimate or for a sign-in.

0. GROUND YOURSELF
   - Run `node scripts/vf.mjs pull`. Read CLAUDE.md, docs/SYNC.md and the live preferences (`node scripts/vf.mjs prefs`).
     The global ones are hard rules for this style too: layout and contrast, uniqueness, RunPod for heavy work,
     ~/Downloads delivery, everything synced.
   - Read the reference build end to end: ~/.claude/skills/fathom/ (SKILL.md, style/BRAND.md, style/PROMPTS.md,
     style/example/, engine/, scripts/) and docs/styles/fathom.md. Also read
     style-kits/_refine/fathom/*/SUMMARY.md for how the rounds went.
   - Read docs/KIT_WORKFLOW.md "Footage styles on RunPod" and docs/styles/footage.md.
   - STYLE ID: the channel's display name in lowercase with dashes, without "official", "channel", "tv" or
     "youtube" (e.g. "Fathom Explores" -> fathom-explores). Use it for the skill folder, the preferences scope, the
     docs and the log folder. If the id already exists, stop and tell me.

1. STUDY THE CHANNEL (watch, don't skim)
   - Pick its 6 most-viewed long videos, plus 2 of its most recent if the look has changed. Download them in full at
     up to 720p: `node renderer/tools/lab.ts refs <CHANNEL> --top 6 --first 100000`, or yt-dlp. Keep them in a work
     folder outside git, and never publish or reupload them.
   - For each video, build frame sheets: one frame every 3 s across the whole video, plus full-size frames at every
     scene change in the first 60 s and at each new graphic. Look at all of them. Read the captions for the script
     voice.
   - Measure each video with ffmpeg:
     - picture: mean luma, contrast (YHIGH-YLOW) and saturation from keyframes (`-skip_frame nokey`, signalstats);
     - pacing: cuts per minute (`select=gt(scene,0.2)`), seconds per shot, shot-length spread;
     - sound: integrated loudness and LRA (ebur128);
     - mix: separate voice from bed (demucs; `uv venv` + `uv pip install demucs soundfile` if missing), then measure
       the bed level under the voice and its low/mid/high balance (lowpass 150 / bandpass 600 / highpass 3000 +
       volumedetect);
     - words per minute from the captions.
   - Write the style bible in ~/.claude/skills/<id>/style/BRAND.md, with measured numbers and checkable rules
     (hex colours, sizes, positions, seconds):
     - every visual "family" (e.g. diorama, map, monitor, board, archive, card) with its share of screen time,
       look, camera grammar and text rules;
     - typography (identify the fonts; use free OFL lookalikes);
     - palette and grade;
     - continuity: how the same people, vehicles and objects recur and stay identical;
     - hub sets they cut back to; wide -> medium -> close ladders;
     - how they explain technical things (one explainer kind per video?);
     - transitions; hook and cold open; act structure, bookends and the channel's sting position;
     - music, effects, bed level, ducking and hits;
     - what makes one frame recognisable as theirs.
     - the picture-source mix (owner pref, global): % real footage, real photos, archive, documents/screenshots,
       drawn graphics, 3D, AI-looking art. Write it in BRAND.md and match it; never AI where they use real footage.
   - Learn the grammar only. Never copy their logo, sting, music, scripts, characters or exact frames; every video
     designs its own cast and sets.

2. CHOOSE HOW TO BUILD IT (say which in one line, and why)
   - Default for a channel clone: a SKILL style like fathom, in ~/.claude/skills/<id>/.
     - Contents: SKILL.md (steps), style/ (BRAND.md, PROMPTS.md, fonts, example/), engine/ (compositor + gfx families
       + sound mixer, copied from fathom and adapted), scripts/ (voice prep, Kie batch, bundle.sh, check_setup.py).
     - Imagery follows the measured source mix first (a real-footage channel gets real footage only, no Kie).
     - Imagery (owner pref #70: lowest cost that still looks good): code-drawn graphics, maps, Blender for simple
       geometry, crops and re-framings of stills already made, real footage and archive first. Paid Kie.ai stills only
       for what those can't reach (`nano-banana-2-1` at 1K, prefs #65/#66); stills move with free code camera moves
       (push/pan, optional depth-map parallax on a pod). Clips (`bytedance/v1-pro-fast-image-to-video`) only for the
       few hero shots where live motion is essential and nothing free looks good, listed in the shot plan with the
       reason. The key is ~/.claude/skills/fathom/secrets/kie.key.
     - SKILL.md opens (right under its title) with the "Live owner preferences come first" paragraph copied from
       ~/.claude/skills/fathom/SKILL.md with the id changed: job sessions run outside this repo and only see the live
       preferences through it.
     - That step also registers it: the next push syncs it to every machine and account (no `vf track` needed).
   - A registry style (renderer/styles/<id>/, docs/prompts/STYLE_CREATION.md) only if the channel is pure fixed
     templates (text, charts, stock cards).

3. BUILD
   - Prompt recipes per family in style/PROMPTS.md: medium, material, light, lens, depth of field, framing, what is
     never in the picture. Test 2-3 stills per family and compare them side by side with their frames before
     writing more.
   - Continuity first: make hero models (one still per recurring person, vehicle or object, on a plain background,
     2 variants each, pick one), then pass the hero as `refs` to every scene still and say "the same ...". Check the
     first and last frame of every AI clip. A clip that morphs a face, loses a part, adds scenery or people uses its
     clean first seconds slowed, or falls back to the still with a camera push (free); re-roll only when neither works.
   - Code-drawn graphics (maps, monitors, boards, cards, labels) are matched to their frames by pixel and checked
     against the owner's layout rule: nothing overlaps, everything inside the safe area, contrast 4.5:1 or plates,
     labels only while fully in frame (also during camera moves).
   - Sound: their bed level and band balance, their kind of hits and stings (from the free sound library), and
     their loudness.
   - Renders run on RunPod through the footage job kind. Follow fathom SKILL.md step 8: bundle.sh -> `vf footage`
     -> acquire_gpu {style:"footage"} -> submit_job -> check the 12 preview frames -> approve -> wait.
   - Every other compute step (voice timing and demucs, Kie/Suno batches, keying, maps, test stills, sound mix) runs
     on a pod too (owner pref #124): `vf stage` (docs/KIT_WORKFLOW.md "Pod stages"). Give the new SKILL.md a
     "Where each step runs" section like fathom's, with this style's exact `vf stage` commands, and use them yourself.

4. SAMPLE OVER THEIR OWN VOICE (an apples-to-apples test)
   - Take the first ~3:15 of their most-viewed video. Separate the voice (`prepare_voice.mjs --separate` or
     demucs) and build our sample over that exact voice, beat for beat, as they would cut it, but with our own
     original images. This is for internal testing only; never publish it.
   - Work folder: <work drive>/<id>-work/s1/ (edit.js, cues.js, assets/, audio/). The log folder
     style-kits/_refine/<id>/<YYYY-MM-DD>/ syncs.

5. ROUNDS: compare -> find gaps -> fix -> render -> compare (at least 4 rounds; keep going while rounds gain)
   a. Run the same measurements on our render and on the same 3:15 of the reference. Make a side-by-side sheet
      (reference left, ours right, a frame every 3 s) and Read all of it, plus full frames at every map, text
      and graphic moment and across every camera move.
   b. Score 1-10 per dimension with one line of evidence each. The reference counts as 10.
      Dimensions: palette and grade, typography, layout, figures and props, continuity and consistency, motion and
      camera, pacing, storytelling and structure, sound design, hook (first 15 s), overall "same production team?".
      Any overlap, clipped text or graphic caps layout at 4.
   c. Fix the biggest gaps a viewer would notice, at the right layer: engine or grade code, prompts (re-roll only
      the shots that miss), the edit, the cues, the mix. Write each lesson into BRAND.md / SKILL.md so the next
      video gets it.
   d. Render on RunPod, download the result, and write the round into the log (scores before -> after, metric table,
      changes).
   e. Stop when every dimension is 9+ and every metric is within about a point of the reference (luma, contrast,
      cuts, LUFS, LRA, bed level), or after two rounds in a row with no gain. Note what blocks progress.
   After each round, put the sample in ~/Downloads as "<Channel Name> style sample - final (round N).mp4", next to
   a "reference vs round N" comparison jpg. Send me both, then continue on your own.

6. FINISH (so a new account or machine needs nothing)
   - Example: copy the final edit.js / cues.js and the Kie job files to style/example/ with a README.
   - Setup check: write scripts/check_setup.py (OK/MISSING per tool, model, key, library, file) and run it until
     ALL GOOD. If the style needs a tool or model that `vf setup` does not install, add it there
     (scripts/vf.mjs setup) and to the Windows CI skill list (.github/workflows/windows-setup.yml).
   - claude.ai:
     - write docs/styles/<id>.md (what it is, where it is made, look, pacing, sound, costs), so
       `style_guide {style:"<id>"}` serves it;
     - add the id to the footage summary in packages/contract/src/styles.ts and to the acquire_gpu description in
       control-plane/src/mcp.ts;
     - run the control-plane tests;
     - deploy the Worker with `npx wrangler deploy`, only if the deployed version equals main;
     - check with list_styles and style_guide.
   - Preferences: save the style's 2-3 defining rules with `node scripts/vf.mjs pref add <id> "<rule>"`, and any new
     lasting rule I state.
   - Sync: `node scripts/vf.mjs push` (skill, kits, log). Commit and push code and docs to main (CI publishes docs).
     Add a short entry to docs/OPS_STATE.md with job ids and costs.
   - Final report, in plain words: the sample video, the comparison image, the scores and metrics (first -> last
     round), what still differs and why, total Kie and RunPod spend, and how to order a video in this style.
```
