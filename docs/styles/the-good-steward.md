# Style: `the-good-steward` (skill style, faceless)

Household-tips countdown videos ("18 uses for hydrogen peroxide most people don't know", "15 old-fashioned habits that
save thousands", grocery/Costco/Amazon savings, seniors' discounts), cloned from The Good Steward channel's
most-viewed videos (six most-viewed + two newest studied full length, 2026-12-01) and refined over rounds against its
most-viewed video. **Faceless (owner rule):** the channel's host in her kitchen (intro, between items, outro) is
replaced with the style's own b-roll; never a presenter or talking head.

**Where it is made:** in Claude Code with the synced `the-good-steward` skill (`~/.claude/skills/the-good-steward`,
SKILL.md has the steps). It renders on RunPod through the `footage` job kind (`style: "footage"`,
`props.skill: "the-good-steward"`); a claude.ai chat cannot build the bundle itself. In a chat: write or check the
script (warm, chatty second person, ~170 wpm; a ~40 s hook: the familiar product, a money claim like "this $1 bottle
replaces $500 of products", "today we're counting down N ways...", "number one saves me the most", "let's go"; then
items N → 1, each "Number N, <short title>" + problem, the exact recipe with amounts, the result, the money saved),
the story sheet (every amount and recipe) and the shot list, then tell the user to run it in Claude Code ("make a
the-good-steward video from this voiceover"). If they paste a footage job_id, follow it with wait_job as usual.

## Look
- **Demo b-roll (60-70 %):** bright, warm, stock-commercial photoreal homes (kitchens, bathrooms, laundry rooms,
  living rooms; soft window daylight, warm wood, a few colourful accents), ordinary people of all ages doing one
  simple task with the product per shot; macro close-ups of pours, fizz and stains lifting; before → after pairs in
  the same framing. Kie.ai stills animated with image-to-video.
- **Every sentence illustrated literally**, jokes included (a woman stuffing a mattress into a washer for "you can't
  throw a mattress in the wash").
- **Countdown cards:** a glossy gold 3D serif numeral on a blush-pink bokeh floor, ~4 s, slow 40 % push-in, cut on
  "Number N".
- **Product hero:** one bottle/box with a plain generic label, the same in every shot (hero still passed as a reference).
- **Concept shots:** a single object on a light-grey studio sweep; **sepia vintage clips** for history lines.
- **Text, sparingly:** a heavy white Montserrat keyword pop with a black outline (lower left, 2-3 words, ~1 per
  minute), a white recipe tag with a yellow bracket for amounts, white arrows for "replaces".
- Grade: bright and natural (mean luma ~147, saturation like stock footage), no vignette.

## Pacing and sound
- Hard cuts every ~3.8 s (~15-16 per minute), a new picture for every sentence; numeral cards every ~30-40 s.
- No music under the hook; from "Number N" on, a light acoustic home-lifestyle bed (Suno) ~14.6 LU under the voice
  (bed -35.8 LUFS, voice -21.2, mix about -21 LUFS, LRA ~2.5); no whooshes or hits on cuts.
- Never copy the reference channel's host, logo, handle watermark, scripts or music; real brand names never appear on
  products.

## Costs
About 1,100 Kie.ai credits (~$5.5) of stills, clips and music per 3 minutes; a 3:15 RunPod render costs ~$0.03-0.07,
each pod stage (voice, Kie batch, sound) ~$0.01-0.13.
