# Style: `agent-flappy` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

Comedic, fast US-history and US-president explainers ("every US president's X explained", "X explained in N
minutes", wars and events) in a Flash-style puppet cartoon, cloned from the Agent Flappy channel and refined over 6
rounds against its most-viewed video (2026-11-30: brightness, contrast, saturation, loudness, loudness range and mix
band balance within about a point of the reference; 15.7 vs 16.9 cuts per minute).

**Where it is made:** in Claude Code with the synced `agent-flappy` skill (`~/.claude/skills/agent-flappy`, SKILL.md has
the steps). It renders on RunPod through the `footage` job kind (`style: "footage"`, `props.skill: "agent-flappy"`); a
claude.ai chat cannot build the bundle itself. In a chat: write or check the script and beat sheet in this style, then
tell the user to run it in Claude Code ("make an agent-flappy video from this voiceover"). If they paste a footage
job_id, follow it with wait_job as usual.

## Look
- **People:** big-headed caricatures (head as big as the torso), heavy uniform black outline, flat colours; arms and
  legs are single black stick lines with three-finger fork hands, drawn by the engine (walks, gestures, sitting,
  lying). Simple faces: dot eyes, one hooked nose stroke; variants talk / dead (X eyes) / happy / angry. Real people are
  recognisable by hair, wig, hat and coat only. One hero sprite per person, every pose an edit of it.
- **Host:** our own suited animal mascot (the sample's is a deadpan raccoon) beside the president in ~25-30 % of
  shots; never the reference's bald eagle.
- **Sets:** loose hand-drawn webcomic sets with soft airbrush shading (sickroom, study, lawn, street), a code-drawn
  plain sky/grass "void", heaven sky; tight two-shots and close-ups (figures fill 60-75 % of the frame).
- **Text:** one font, white Montserrat Bold with a thin black outline and soft shadow: name cards centred on the
  SAME next shot dimmed ~50 %, titles and keyword lists typed word by word, name tags above heads, dates on drifting
  black smoke. **Speech ovals:** white, airbrushed soft rim, no outline, short tail, black Montserrat Bold, for real
  quotes and last words.
- **Devices:** translucent blue ghosts with halos for the dead, flat yellow state maps with a big white abbreviation,
  white-divider split screens, comic burst rays, a cartoon diagram per topic (throat, lungs, heart).

## Pacing and sound
- Hook 15-25 s of flash-forwards ("From X, to Y, to Z") and the title typed word by word; then per section: bridge
  line → name card → host + subject → 3-6 gag shots → keyword/number card → quote oval → punchline. A cut every ~3.5 s.
- Presidents lists (their top videos): no music, sparse literal effects, voice -21 LUFS, mix -21.2 LUFS, LRA 4.4.
  War/event explainers (their newer videos): a quiet music bed ~22 dB under the voice, mix -15 to -17 LUFS.
- Never copy the reference channel's mascot, logo, scripts, characters or music.

## Costs
About 340 Kie.ai credits (~$1.7) of stills per 3 minutes (no image-to-video); the RunPod render is about $0.01-0.03 per
3 minutes.
