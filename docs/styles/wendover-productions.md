# Style: `wendover-productions` (skill style, faceless explainer)
> **Copyright and YouTube policy (owner prefs #94, #95, #164, #177, a BLOCKER):** footage is public-domain US
> government video first (DVIDS, NASA, NOAA, FAA), then Pexels/Pixabay and verified CC clips (credited); a
> standard-licence YouTube clip only as a 1-6 s excerpt with the #164 treatment and the channel credited on screen.
> Never the channel's own logo, sting, music, scripts, maps or frames, and never its licensed stock. No AI pictures
> (pref #114): where no footage exists, the shot is drawn (map, board, deck plan).

Calm logistics / geography / aviation / military / economics explainers in the grammar of the Wendover Productions
channel's most-viewed era (2017-2022): one dry narrator at ~180 wpm over real footage of exactly what each line names,
soft 0.4 s cross-dissolves between almost every shot, no host, no lower thirds, no keyword pops.

**Where it is made:** in Claude Code with the synced `wendover-productions` skill
(`~/.claude/skills/wendover-productions`, SKILL.md has the steps). Voice, footage fetches, stills and the mix run as
pod stages; the final renders on RunPod through the `footage` job kind (`style: "footage"`,
`props.skill: "wendover-productions"`). In a claude.ai chat: write or check the script and the shot list (one row per
beat, every number and place marked), then tell the owner to run it in Claude Code ("make a wendover-productions video
from this voiceover").

## Look
- **Footage (55-65 %):** full frame, clean grade, 3-6 s a shot, each beat inside one source shot; variants: 50/50
  split, colour card | footage split, dim-and-label, stat over blur, framed photo, 4:3 archive.
- **Satellite maps (10-20 %):** natural-colour land on a flat navy sea (#0a2e4f), white callouts with a grey rim and a
  tail onto salmon pins, thick salmon routes drawn on, grey top-view ships/planes sliding along, dates bottom centre.
- **Water boards (10-20 %):** a real open-sea aerial greyed and tinted navy (or charcoal); teal ship-shaped caps tags,
  bottle-shaped flag-filled ship silhouettes in fleet rows, a detailed top-view carrier deck plan, person grids, a
  glowing trefoil; items pop in one per spoken name or number.
- **Numbers:** big white DIN-like figures (Barlow) with a soft shadow, no plate. "[n]" source markers bottom-left.
- **Our own sting** 0-2.5 s; a sponsor read only at the end, if the owner has one.

## Pacing and sound
A visual change every ~5 s (median 4.5, 11.7 a minute on the reference window), maps and boards held 6-15 s.
One soft, bass-weighted ambient bed of our own Suno music ~19 LU under the voice, no swells, no effects; -14 LUFS.

## Costs
No Kie spend. A 195 s render is ~6 GPU minutes on RunPod, about $0.10 (one job per video at any length); a stills
stage that fetches every footage window ~$0.23; compares and mix checks a few cents.
