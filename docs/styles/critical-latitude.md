# Style: `critical-latitude` (skill style, faceless)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

Calm geoscience and natural-disaster explainers ("Everything we know about X", earthquakes, faults, volcanoes,
tsunamis, floods, hurricanes, ocean currents, El Niño, tipping points), cloned from the Critical Latitude channel's
most-viewed videos (six most-viewed + two recent studied full length, 2026-12-01) and refined against its most-viewed
video. **Faceless:** the channel's presenter and interview beats are replaced with the style's own b-roll (drone
footage, paper boards, atlas maps, clippings); never a presenter or talking head.

**Where it is made:** in Claude Code with the synced `critical-latitude` skill (`~/.claude/skills/critical-latitude`,
SKILL.md has the steps). It renders on RunPod through the `footage` job kind (`style: "footage"`,
`props.skill: "critical-latitude"`); a claude.ai chat cannot build the bundle itself. In a chat: write or check the
script (first person, calm, careful about uncertainty, ~150 wpm; a cold open built on a surprising comparison or the
event at its most dramatic, a short channel intro, a "three things we'll cover" roadmap, the mechanism explained piece
by piece, then the evidence and the papers that disagree), the story sheet (places with coordinates, numbers, the
studies cited) and the shot list, then tell the user to run it in Claude Code ("make a critical-latitude video from
this voiceover"). If they paste a footage job_id, follow it with wait_job as usual.

## Look
- **Cream paper boards** (#f0e4d2, faint 72 px grid, linen fibre): near-black Montserrat 800 caps titles built word
  by word with a red underline on the word being explained, navy line icons, red/teal flow bands, charts on grid
  cards, timelines, dot counters, red stamps; one new element every 2–4 s.
- **Paper atlas maps:** beige shaded land, pale grey-blue sea with sea-floor relief (AWS Terrain Tiles), white tag
  plates with navy caps, the current as a thick red band with travelling white dots, red dotted links between places,
  pinned white-bordered photo cards, pink warm-water layer over the sea with dark-red eddy filaments, measuring lines
  (26.5° N) with white nodes, tiny source credit bottom-left.
- **Cross-sections:** paper sky, teal water gradient, brown strata sea floor, the camera slides along with the water.
- **Footage:** photoreal drone and nature shots (Kie.ai stills + image-to-video), natural light, slightly muted.
- **Documents:** journal-paper clippings (our own layout, real titles and authors as citations) with a yellow
  highlighter wipe; pairs of papers that disagree with a red ≠.
- **Globe:** NASA Blue Marble Earth on black with dashed current loops; glowing ocean-flow visualisations.
- Owner layout rule: nothing overlaps, everything ≥ 96 px inside the frame, contrast ≥ 4.5:1 (plates on everything).

## Pacing and sound
- Cuts between families, builds inside boards and maps; footage holds 3–7 s, boards/maps 6–30 s.
- Music only under the cold open (dark ambient, swelling at the big reveal, ~11 LU under the voice), out at the channel
  intro; then a dry voice with soft pops, paper turns and short swooshes on new graphics. Bed -32.2 LUFS with a wide
  loudness range (~21 LU), voice -20.9, mix about -20.8 LUFS.
- Never copy the reference channel's logo, subscribe card, presenter, scripts or music.

## Costs
About 330 Kie.ai credits (~$1.70) of stills and clips per 3 minutes (most frames are code-drawn); pod stages
(voice, Kie batch, sound) about $0.15 and the RunPod render $0.04–0.10 per 3 minutes.
