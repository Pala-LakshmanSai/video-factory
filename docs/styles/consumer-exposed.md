# Style: `consumer-exposed` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

Faceless consumer-investigation countdowns of grocery brands ("DON'T buy these 10 bread brands (and 3 that are actually
safe)"), told by one calm investigative narrator over a bright, phone-shot grocery world. Cloned from the Consumer
Exposed channel's look (six most-viewed videos and the two newest studied full length, 2026-12-01) and refined in
rounds against its most-viewed video (brightness, contrast, saturation, loudness and bed level within about a point of
the reference). No presenter, ever (owner rule).

**Where it is made:** in Claude Code with the synced `consumer-exposed` skill (`~/.claude/skills/consumer-exposed`,
SKILL.md has the steps). It renders on RunPod through the `footage` job kind (`style: "footage"`,
`props.skill: "consumer-exposed"`); a claude.ai chat cannot build the bundle itself. In a chat: write or check the
script and the countdown list in this style, then tell the user to run it in Claude Code ("make a consumer-exposed video
from this voiceover"). If they paste a footage job_id, follow it with wait_job as usual.

## Look
- **Hands-on product clips** (phone look, ~35 %): hands squeezing, pressing, opening and holding real-looking packages
  on kitchen counters, parking-lot asphalt, car seats and store shelves; portrait phone clips cropped to ~1:1 and centred
  over a blurred, enlarged copy of themselves.
- **Packshots on white** (~12 %): the pack centred on a white panel over its own blur, or a white-bordered photo card
  that flips in.
- **Food/process b-roll and AI explainer stills**: sliced bread, grain pouring, fields; a scientist in a bright lab with a
  white report card sliding in (yellow highlighter on "Sample / Compound / Result"); big-box store exteriors, aerials and
  aisles (no readable signs).
- **Countdown cards:** "NUMBER #10" in heavy yellow caps (Montserrat 800) with the brand in white caps on a dark
  yellow-rimmed plate, over a dark blurred close crop of that brand's pack; "BEST OPTION NUMBER #02" for the good list.
- Bright natural grade (luma ~130, saturation ~17), no grain or vignette; mostly hard cuts with whip / zoom-blur smears
  (and a whoosh) in the cold open and into/out of every card.
- Pictures are AI-made (Kie.ai): one hero packshot per countdown entry passed as a reference to every picture of it;
  packaging is real-looking but carries only plain descriptive words (no brand names or logos); a small
  "Pictures: illustrative re-creations" credit bottom-right. No captions, lower thirds or "©name" credits.

## Pacing and sound
- Cold open 45-130 s of hands-on clips under the hook with no text, then the countdown; a change every ~4 s (2-4 s in the
  cold open, 5-10 s holds on explainers); each brand: card → packshot → hands-on clips → the problem (lab/report,
  b-roll) → its store or HQ → back to the pack. Recap montage at the end, no end card.
- Narration ~145 words a minute. Dark, bass-heavy investigative underscore 17 LU under the voice (bed -37.4 LUFS),
  nearly dry for the first ~11 s, out ~7 s before each card, a new cue on the card; a whoosh on every smear. Mix
  -20.5 LUFS like their popular videos (their newest two are mastered at -13.5).
- Never copy the reference channel's logo, cards, scripts, music, credits or clips.

## Costs
About 650-750 Kie.ai credits (≈ $3.5) of stills, clips and two music cues per 3 minutes; RunPod stages (voice, Kie,
sound) about $0.03-0.08 each; the render about $0.05-0.06 per 3 minutes.
