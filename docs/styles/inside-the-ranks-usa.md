# Style: `inside-the-ranks-usa` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or a board; never lower quality to comply (pref #95).

Calm US-military documentaries (military prison, court-martial, Article 15, discharge, basic training, drill sergeants,
the UCMJ, "what happens when a soldier...") cloned from the Inside the Ranks USA channel and refined round by round
against its most-viewed video (log: `style-kits/_refine/inside-the-ranks-usa/`).

**Where it is made:** in Claude Code with the synced `inside-the-ranks-usa` skill (`~/.claude/skills/inside-the-ranks-usa`,
SKILL.md has the steps, `style/BRAND.md` the measured rules). It renders on RunPod through the `footage` job kind
(`style: "footage"`, `props.skill: "inside-the-ranks-usa"`); the render pod downloads each beat's footage window from
DVIDS itself, so nothing big leaves the Mac. A claude.ai chat cannot build the bundle: write or check the script and
shot list there, then run it in Claude Code ("make an inside-the-ranks-usa video from this voiceover").

## Look
- **Real footage only (pref #114):** public-domain DVIDS / U.S. Army clips and photos, archive film from the Library
  of Congress / National Archives; no AI pictures. Every shot carries a small mono source tag bottom-left
  ("● REAL FOOTAGE · DVIDS", "○ PHOTO · DVIDS", "○ ARCHIVE · LIBRARY OF CONGRESS").
- **Grade:** muted olive-cool colour with low mids (luma ~74-80 in the cold open), heavy oval vignette, fine grain;
  B&W beats in the cold open; archive kept as found.
- **Graphics (drawn in code, sized from measured text):** off-white keyword plates top-centre (one big size for every
  hook word, a small red plate for the question), red-bar lower thirds joined with " · ", numbered preview tags
  top-left, chapter titles bottom-left with a red mono kicker, navy boards with drifting contour lines built one
  element per spoken beat (rows, big counters, two-bar charts, the series ladder, Kansas-style state maps), photo cards
  in the photo's own aspect on a grey haze.
- **Edit:** a cut every ~3.6 s (16-17 a minute), each beat inside one source shot, quick punch-ins for second angles.

## Sound
Voice at -14 LUFS (pref #72), one dark low-passed underscore ~21 LU under it (pref #110 asks ≥ 15), soft sub hits on
the hook plate and chapter turns, own music only (pref #84).

## Costs
A 3-minute render is about $0.09 on RunPod (footage fetched on the pod); a full 15-20 minute video about $0.5-0.8 plus
the sound stage (~$0.02). No paid pictures.
