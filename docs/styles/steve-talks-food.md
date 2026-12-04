# Style: `steve-talks-food` (skill style, faceless by default)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, US agency pictures (FDA, CDC, CPSC),
> our own drawn graphics, our own music (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/
> trailer/game footage, a company's ad or packaging art, a copyrighted song, or an archive.org item without a clear
> PD/CC licence. Only exception: fair use where the video comments on that exact item, a few seconds, credited,
> recorded with the reason. The reference channel plays TV and YouTube clips inside its cards: we never do. Where no
> free picture exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

Countdown food-danger explainers ("the deadliest candy ever sold", banned foods, recalls, food poisoning, "what X does
to your body"), cloned from the Steve Talks Food channel's most-viewed videos (six most-viewed + two newest studied
full length, 2026-12-04) and refined over rounds against the first 3:15 of its most-viewed video. **Faceless by
default:** where the channel cuts to its host, a full-screen b-roll photo with jump cuts carries the narrator.
**Owner talking-head take (pref #111):** the take is cut the channel's way, not left full screen: host at frame 0 for the
hook then cut away; host ~22-37 % of the runtime (median 27 %), runs of 2-5 s, ~4-5 returns a minute, cutaway runs
~10 s; hard jump cuts inside a run on the take's own joins and caption-chunk onsets (~every 2 s), mostly wide (~1.18x,
eyes at 0.42 H), one in five a ~1.2x punch-in, never an eased zoom; karaoke captions and a yellow marker note beside the
head; a darkened grade with an edge vignette; the raw voice shaped to LRA ~2 (`voiceShape`). Example and numbers:
`style/example/host/` in the skill.

**Where it is made:** in Claude Code with the synced `steve-talks-food` skill (`~/.claude/skills/steve-talks-food`,
SKILL.md has the steps, `style/example/` the finished faceless sample and the owner-take test). It renders on RunPod through the `footage` job kind
(`style: "footage"`, `props.skill: "steve-talks-food"`); a claude.ai chat cannot build the bundle itself. In a chat:
write or check the script (one fast narrator, ~180 wpm; a hook "From A that did X, to B that did Y, this is the
deadliest Z ever sold", "but first...", then entries #1 → #N in story order, each: what it is, the incident with year
and place, the mechanism, the official response, a punchline line), the story sheet and the shot list, then tell the
user to run it in Claude Code ("make a steve-talks-food video from this voiceover"). If they paste a footage job_id,
follow it with wait_job as usual.

## Look
- **Cream dot-grid board** (#fef2dc) or **maroon vignette board** with flat vector props (code-drawn balls, layers,
  batteries, hearts, ECG lines, suns, fridges; one keyed Kie vector prop per entry), rounded Archivo-Black pills under
  each prop, red rubber stamps, red curved arrows, a tilted Anton title plate top-centre. Boards build in states, a
  new element every 1-2 s. Every board carries one big bright prop designed for the video (never type alone on a
  gradient: only ~14 % of the channel's frames are that flat). Dark boards are maroon, green or brown, never charcoal;
  stamps on dark boards are yellow ink (red on maroon fails contrast). A board's first element is on at frame 0.
  Builds are slow like the channel's (pref #126): one board holds 4-12 s for one idea, only its first element is on at
  frame 0 and every other element lands on its own spoken word (~1 a second); between builds, 0.3-2 s photo flash
  bursts cut on single words. Never a complete board that cuts after ~2 s (`scripts/buildscan.py` checks it).
- **Photo cards:** white-bordered, tilted -4..+4°, slow push and sideways drift, floating over the same picture blurred
  and darkened; a pill under the card, credit bottom-right.
- **Countdown entry card** (red diagonal with #N, the item in red Anton, black date pill, hazard tape), **NEXT UP**
  teaser (hazard tape, dark silhouette with a red "?"), **dark maps** (red state, yellow pin, "2003 · PLACE" plate),
  **news cards** (navy bar, yellow highlighter wipe, lead photo), case-file folders with a SETTLED stamp, lists, quote
  cards, count-up numbers and red line charts.
- **Narrator / host beats:** karaoke captions (3-word Anton chunks, the spoken word turns yellow, chunks flow across
  cuts), a yellow handwritten marker note on ~1 in 4; b-roll graded `brightness(0.7) contrast(1.22)`.
- Grade on every frame: luma ~88, contrast ~98, saturation ~12 (mid-dark with hard blacks).
- Nothing overlaps; pills go under cards with a gap and stamps on the free side (the reference overlaps; we never do).

## Pacing and sound
- Hard cuts every ~2.5-3 s (~19 a minute over a whole video, ~24 in the first 90 s), every element pops in on its
  spoken word's onset, cuts on the onset of the new idea, no dissolves. Timing decides whether viewers stay past the
  first minutes: check it with `scripts/popscan.py` and a 0.5 s side-by-side sheet before approving.
- Music never overpowers the voice (pref #110): a continuous dark-trap bed (deep 808 sub, ~92 bpm, our own Suno cues) 15 LU under the voice
  (checked with `scripts/audio/voicebed.py`: mean ~16.5 LU while speaking, never under 10) (voice -13.9, bed -29.1,
  mix -14 LUFS, LRA ~1.8, TP <= -1.5); pops on pills, whooshes on cards, thuds on stamps, a tape zip on NEXT UP, ~24
  effects a minute.
- Never copy the reference channel's host, name or wordmark, scripts, music or exact frames; real brand names may be
  said as facts but no logos or packaging art appear.

## Costs
About 160 Kie.ai credits (~$0.8) of stills and music per 3 minutes (most beats are code); a 3:15 RunPod render costs
~$0.02-0.07, each pod stage (voice, Kie batch, sound) ~$0.01-0.10.
