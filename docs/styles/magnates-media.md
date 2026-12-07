# Style: `magnates-media` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. The channel plays news/interview clips and real company logos; we never do: logos are generic code glyphs or
> letter tiles, web pages are our own mastheads, soundbites become quote cards, pictures are our own AI stills and
> code graphics, music is our own Suno (pref #84). Never lower quality to comply (pref #95).

Business / corporate-empire documentaries ("the secret company that owns everything", "the dark side of X", "how X
became Y", "the rise and fall of X") cloned from the Magnates Media channel and refined over 6 rounds against its
most-viewed video (log: `style-kits/_refine/magnates-media/`).

**Where it is made:** in Claude Code with the synced `magnates-media` skill (`~/.claude/skills/magnates-media`,
SKILL.md has the steps, `style/BRAND.md` the measured rules, `style/PROMPTS.md` the picture prompts, `style/example/`
the 195 s sample). It renders on RunPod through the `footage` job kind (`style: "footage"`,
`props.skill: "magnates-media"`). A claude.ai chat cannot build the bundle: write or check the script and beats
there, then run it in Claude Code ("make a magnates-media video from this voiceover").

## Look
- **World:** neutral charcoal grunge texture with a soft key light, never flat black; one brand colour per video
  (`M.theme({brand, accent})`) for bands, markers, kickers and icons.
- **Wordmark band:** a brush-edged brand band with a huge heavy italic wordmark scrolling; it dims to a pattern when a
  figure stands in front of it (pref #1) and returns when the figure leaves.
- **Figures:** B&W / duotone keyed cut-outs from AI stills (crowds, hands, hooded figures, delegates, mascots) with
  parallax and drift.
- **Drawn props:** ranking cards with a selection sweep, web articles with red mastheads and marker sweeps, a search
  page with typed query, 3D-tilted chat bubbles, app tiles, gauges and stats on plates, plexus with falling money,
  flags, a perspective green grid, quote cards in place of soundbites.
- **AI cinematic stills** (Kie nano-banana-2-1 at 1K) for the scenes the channel films, graded `cine` and pushed in.
- **Edit:** ~22-24 changes a minute: glitch-burst cut clusters at every section change and most beats, warm light
  leaks at the big turns, long continuous comps for list passages, camera always moving.

## Sound
Voice at -14 LUFS, true peak ≤ -1.5 (pref #72); own dark bass-heavy beds ~15.5 LU under the voice (pref #110);
dense literal effects (glitch hits, swooshes, pops, keys, low impacts), ~25 a minute.

## Costs
A 195 s render is about $0.04 on RunPod (2.5 GPU min), the sound stage ~$0.02, still checks ~$0.01; Kie pictures
~15 per 3 minutes (1K). A 15-minute video: roughly $0.3 of pods plus pictures.
