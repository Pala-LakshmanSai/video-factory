# Style: `usa-counts` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or a board; never lower quality to comply (pref #95).

Calm US-politics data explainers (election results, primaries, redistricting, a state flipping, House/Senate/governor
races, "the map that cost them") cloned from the USA Counts channel's look A and refined round by round against its
most-viewed video (log: `style-kits/_refine/usa-counts/`).

**Where it is made:** in Claude Code with the synced `usa-counts` skill (`~/.claude/skills/usa-counts`, SKILL.md has the
steps, `style/BRAND.md` the measured rules). It renders on RunPod through the `footage` job kind (`style: "footage"`,
`props.skill: "usa-counts"`). A claude.ai chat can write or check the script and beat list; the render runs in Claude
Code ("make a usa-counts video from this voiceover").

## Look
- **One continuous canvas, no hard cuts.** Cream paper newsroom boards (#F1EFE3) with a gold tracked kicker and huge
  heavy condensed caps titles; giant blue/red numbers; yellow highlighter wipes; portrait cards on pink/blue with a
  party rule; serif text cards that grow line by line; pills, waffle grids, bars and arcs that fill on the beat.
- **Slate maps:** dark tilted 3D extruded state blocks with a glowing rim, districts or counties in red/blue, yellow
  district tags, a slow camera drift; reached from paper by a hard left-to-right wipe.
- **Pictures (pref #114):** no AI. Real CC / public-domain portraits and photos and Pexels/Pixabay clips, always inside
  cards with a small dark credit chip.

## Sound
Voice at -14 LUFS (pref #72), a quiet bass-heavy own-music underscore ~30 LU under it, a soft swoosh on each wipe.

## Costs
No paid pictures. A 3-minute render is a few cents on RunPod; the sound stage ~$0.03.
