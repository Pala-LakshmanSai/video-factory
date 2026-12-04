# Style: `born-in-lore` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

"Live this character's whole life" videos ("What if you were born as X", "X's whole life, but it's yours") told to the
viewer in second person over a 2D vector motion comic, cloned from the Born in Lore channel (six most-viewed + two
newest long videos studied full length) and refined over 10 rounds against its most-viewed video (2026-12-01:
brightness, contrast, saturation, loudness and cuts after the hook within about a point of the reference).

**Where it is made:** in Claude Code with the synced `born-in-lore` skill (`~/.claude/skills/born-in-lore`, SKILL.md has
the steps). It renders on RunPod through the `footage` job kind (`style: "footage"`, `props.skill: "born-in-lore"`); a
claude.ai chat cannot build the bundle itself. In a chat: write or check the script (second person, present tense,
short lines; a hook listing the most dramatic moments of the whole life, then "But right now, you're a baby"), the
cast list (each person: child and adult looks, one costume colour per era), the sets and the beat map in this style,
then tell the user to run it in Claude Code ("make a born-in-lore video from this voiceover"). If they paste a footage
job_id, follow it with wait_job as usual.

## Look
- **Puppets in sets:** Kie.ai cut-out puppets with smooth airbrushed gradient shading, one thick outer outline, few
  interior lines and small narrow realistic eyes; in the childhood act EVERY person is chibi (mum and dad too). Keyed
  from green, rigged (arms gesture from shoulder and elbow, legs swing on walks) and relit by each set (colour cast +
  rim light). Clean, flat sets with soft glow. Busts on a third carry most single-person beats; signs, posters and
  shop boards drawn into the sets with our own names.
- **Graphics in code:** white torn tape tags (places, years, ages, time skips), white name tags with a hand-drawn
  arrow, white speech boxes, a dark series plate top-right on establishing shots, red rubber stamps, red marker
  circles and X marks, Polaroids and typed files on a wooden desk, cork boards, parchment maps (Natural Earth) with red
  pins, dashed routes and flags, black chapter cards (gold label, blackletter title) of ~1.8 s, an own subscribe card.
- **Cold open:** the end of the life in quick flashes (0.2-1.4 s, white glitch frames), the hero's title card, a VHS
  rewind to the birth. One sepia callback later ("Remember the snake?").
- Grade: saturation x1.3, gamma 1.34 (darker mids), slight warm gain; keyframe luma ~74, contrast ~79, saturation ~13.

## Pacing and sound
- 2.2-2.5 s per shot (26-28 changes a minute; the hook faster). Narration ~130 wpm.
- Voice -14.8 LUFS loud and dry, a steady music bed ~18 LU under it, mix -14.1 LUFS, LRA ~4. One Kie (Suno)
  instrumental cue per chapter (melancholic piano/strings, driving percussion, a place-flavoured thriller cue), chapter
  booms, quiet literal foley, pops/whooshes on tags, stamp thuds, camera shutters on Polaroids, a tape rewind.
- Never copy the reference channel's logo, wax seal, watermark, title gag, comment-poll card, scripts, character designs
  or music; every video designs its own cast and sets.

## Costs
About 1,000 Kie.ai credits (~$5) per 3 minutes (~80 stills at 6 credits + ~4 music cues at ~120); the RunPod render
is about $0.02-0.03 per 3 minutes.
