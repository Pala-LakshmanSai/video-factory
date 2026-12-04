# Style: `tactical-genius` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

Military-history videos ("<General>'s Top 3 Legendary Tactical Moves") told on animated campaign maps, cloned from
the Tactical Genius channel and refined over 5 rounds against its most-viewed video (2026-11-29: loudness, bed level,
brightness and cut rate within about a point of the reference; contrast still ~15 lower).

**Where it is made:** in Claude Code with the synced `tactical-genius` skill (`~/.claude/skills/tactical-genius`,
SKILL.md has the steps). It renders on RunPod through the `footage` job kind (`style: "footage"`,
`props.skill: "tactical-genius"`); a claude.ai chat cannot build the bundle itself. In a chat: write or check the
script, story sheet (the three moves, every place with lat/lon, units and commanders per side) and beat map in this
style, then tell the user to run it in Claude Code ("make a tactical-genius video from this voiceover"). If they paste
a footage job_id, follow it with wait_job as usual.

## Look
- **Satellite overview** (first ~60 s): Blue Marble-style theatre map, countries washed in strong flat colour
  (crimson enemy, dark teal friend, orange neighbours), counters pop in and the crisis sweeps by in white arrows.
- **One continuous relief map per campaign** (75-87 % of the video): seasonal palette (winter grey-blue, summer
  green, desert sand, jungle), flat cyan sea, cyan rivers, thin orange roads, tall white Victorian small-caps place
  names pinned to the map; slow drift and zooms.
- **Glossy square NATO counters** in side colours (blue/red/grey/maroon...: X = infantry, split + gold star = HQ,
  white disc + tank/gun = armour/artillery) in zig-zag lines that pop in, march, retreat and leave gaps.
- **Commander standees**: flag on a wooden pole over a colourised portrait card with a brown name plate, standing
  with their armies all act; one portrait per person all video.
- **Bio card** once at ~0:31 (red plate name, white serif paragraph, colourised cut-out on the right); **parchment
  date scrolls** top-left at each new date; a centred title scroll for a named concept.
- **Archive bursts** of public-domain B/W newsreel (cut every 1.5-3 s) between campaigns and as the ending, entered
  through a warm light leak. No captions, no lower thirds, no numbered "move" cards.
- Owner layout rule enforced by the engine (`render.js qa` must print layout OK): names never under counters, nothing
  outside the safe area, a dark halo on every map name for 4.5:1 contrast.

## Pacing and sound
- ~160 words per minute; long map acts with no cuts, archive bursts carry the cuts (~4 cuts/min over the hook).
- One steady dark orchestral bed 18 LU under the voice (bed ≈ -37.6 LUFS, mix ≈ -19.4 LUFS, LRA ≈ 6), no hits;
  quiet whooshes on light leaks, paper on scrolls, distant explosions under clash marks.
- Never copy the reference channel's logo, scripts or music.

## Costs
About 50-80 Kie.ai credits (~$0.4) per 3 minutes (colourised portraits + 2 Suno cues); the RunPod render is
about $0.02-0.08 per 3:15.
