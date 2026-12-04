# Style: `washington-minutes` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

Legal and political news explainers (court cases, lawsuits, judges, rulings, the Supreme Court, DOJ, Congress, "a judge
blocked X" stories) on a navy motion-graphics news desk, cloned from the Washington Minutes channel and refined over
5 rounds against its most-viewed video (2026-12-04: loudness, saturation and layout match; luma within 3, motion
6.7 vs 7.8 because the reference plays real court and press clips where we draw cards).

**Where it is made:** in Claude Code with the synced `washington-minutes` skill (`~/.claude/skills/washington-minutes`,
SKILL.md has the steps). It renders on RunPod through the `footage` job kind (`style: "footage"`,
`props.skill: "washington-minutes"`); a claude.ai chat cannot build the bundle itself. In a chat: write or check the
script, story sheet and shot list in this style, then tell the user to run it in Claude Code ("make a washington-minutes
video from this voiceover"). If they paste a footage job_id, follow it with wait_job as usual.

## Look
- **Desk:** navy #14233e with faint drifting squares, yellow #fbbc00, every graphic layer slowly pushing in.
- **Titles:** huge Barlow Condensed ExtraBold caps, white with the key word yellow, typed with a yellow block cursor or
  risen in; never under the bottom strip (ticker and credit plate only).
- **Real photos:** licence-checked public-domain (White House, courts, Congress) and Creative Commons photos in white
  bordered cards with a mono caption strip and a yellow mono kicker, or full-bleed with a 7 px yellow rule; the credit
  (author, licence, the photo's own date) bottom-right on every photo. One hero photo per person per video; captions
  never put a date on a photo that it is not from.
- **Code props:** a cheque, a name plate, a jury box, counting numbers with people grids, court documents as torn
  paper strips with yellow highlighter, typed transcripts, court-recording audio cards (karaoke transcript, waveform),
  post cards, a running ticker (one recurring prop per video that returns with a new state).
- **Illustrations:** AI stills (Kie nano-banana-2-1, 1K) only for hands, objects, rooms and streets, labelled
  ILLUSTRATION; never a real person.
- **Transitions:** ink-blot, blind-strip, slide and iris masks; a change every ~3 s in the first act.

## Pacing and sound
- Soundbite + quote card cold open, our own short sting (never theirs) at 30-80 s, a comment question and end card
  at the end; ~162 wpm narrator, ~20 changes a minute early, 4-8 s shots later.
- Dry voice-forward mix at -14 LUFS (true peak <= -1.5 dBTP): voice alone most of the time, an own-music underscore
  about 35 LU under, ambience under soundbites, room tone under recordings, a sting as loud as the voice, about 6 soft
  transients a minute.
- Never copy the reference channel's logo, sting, script, music or footage.

## Costs
Kie stills only (about 15-40 credits a video at 1K); photos are free licensed sources; a 3-minute RunPod render is
about $0.01-0.05.
