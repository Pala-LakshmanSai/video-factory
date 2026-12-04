# Style: `toyautopsy` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

Countdown stories about dangerous products ("the deadliest toys / rides / gadgets ever sold"), told by one casual, fast
narrator over a busy scrapbook edit. Cloned from the Toy Autopsy channel's look (seven most-viewed videos studied full
length, 2026-11-29) and refined in rounds against its most-viewed video (brightness, contrast, loudness and cut rate
within about a point of the reference).

**Where it is made:** in Claude Code with the synced `toyautopsy` skill (`~/.claude/skills/toyautopsy`, SKILL.md has
the steps). It renders on RunPod through the `footage` job kind (`style: "footage"`, `props.skill: "toyautopsy"`); a
claude.ai chat cannot build the bundle itself. In a chat: write or check the script and the countdown list in this
style, then tell the user to run it in Claude Code ("make a toyautopsy video from this voiceover"). If they paste a
footage job_id, follow it with wait_job as usual.

## Look
- **Framed pictures on cartoon rooms:** real-looking product photos and short clips in Polaroids (marker captions),
  brown retro TVs and flat monitors, laid over flat vector hub rooms themed to the video (retro den, toy-shop pegboard,
  slime shop, lab, kitchen, night bedroom) or rotating sunbursts. Frames are big (50-70 % of the width).
- **Stamp labels:** heavy condensed caps (Anton) on solid black / red / blue / yellow / green plates with a white rim,
  popping on the words, one every 1.5-2.5 s.
- **Countdown:** a blister-pack card opens each entry (big number, red name band, blister of vector toys, burst
  sticker); a beige "No. N | NAME" tag sits top-left all entry.
- **Also:** typewriter notes on dark slabs with big caps reveals, quote/fact cards, document pages with a yellow
  highlighter, blueprint explainers with cyan line art and yellow labels, dark maps with a yellow region and pin, big
  yellow numbers counting up, a ranking board, a mascot and glossy vector stickers made for each video.
- Pictures are AI-made (Kie.ai): a hero still per product passed as a reference to every shot; invented people only, no
  real brands; a small "Pictures: illustrative re-creations" credit bottom-right.

## Pacing and sound
- Cold open 12-15 s of teasers → title card → "but first"; a change every 2.2-2.5 s (about 25 cuts a minute).
- Narration ~190 words a minute. Light quirky / retro toy-commercial music 26 LU under the voice (bed -41 LUFS, mix
  -14.2 LUFS, loudness range ~3.5 LU), a new cue per entry, a soft sweep on each card; no hits under the voice.
- Owner layout rule enforced by `render.js qa`: no overlapping texts or graphics, everything inside the safe area.
- Never copy the reference channel's logo, title card, mascots, scripts or music.

## Costs
About 450 Kie.ai credits (~$2.3) of stills, clips and music per 3 minutes; the RunPod render is about $0.02-0.06 per
3 minutes.
