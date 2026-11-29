# Style: `atrium` (skill style)

History reconstructions ("the evil design of X", "inside X's final hours", "the manhunt for X", "how X escaped") told by
one calm present-tense narrator who follows a single named protagonist through a real place. Cloned from the Atrium
channel's look (six most-viewed long videos and the two newest studied full length, 2026-11-29) and refined in rounds
against its most-viewed video (brightness, saturation, loudness and loudness range within about a point of the reference).

**Where it is made:** in Claude Code with the synced `atrium` skill (`~/.claude/skills/atrium`, SKILL.md has the steps).
It renders on RunPod through the `footage` job kind (`style: "footage"`, `props.skill: "atrium"`); a claude.ai chat
cannot build the bundle itself. In a chat: write or check the script, protagonist sheet and shot list in this style,
then tell the user to run it in Claude Code ("make an atrium video from this voiceover"). If they paste a footage
job_id, follow it with wait_job as usual.

## Look
- **Video-game cutscene reconstruction:** Unreal-Engine-style semi-realistic 3D people and real-looking sets (AI stills
  from Kie.ai animated with image-to-video), overcast blue-grey or lamp-lit grade, haze and smoke, wet ground, shallow
  focus, a slow moving camera. Grade: mean luma ~81, low saturation.
- **Protagonist first:** one hero still per lead (made first, passed as a reference to every shot) with one strong
  costume colour so the viewer finds them in any crowd (crowds stay in dark neutral coats); a selective-colour shot
  lights the hero orange-red in a grey crowd.
- **One model explainer per video:** white massing model spot-lit on black (or dollhouse cutaway / x-ray / cross-section)
  with red extruded 3D titles (Anton caps, white stats under the ends) and a red glowing route or red highlighted part.
- **Also:** black-and-white archive bursts (3-5 clips of ~2 s) for "before", period newspapers with a yellow
  highlighter (our own headlines and mastheads), white plaster memory figures on black, a white Montserrat date stamp
  bottom-left (~60 px), condensed location tags, yellow measurement brackets, a 3-step hexagon tracker.
- Pictures are illustrative AI re-creations: no symbols or insignia, no real person's face faked as a photo.

## Pacing and sound
- Cold open: a slow push through the place, voice opens with time + date, date stamp; hero introduced by name and age
  within 40 s; archive burst, a ~1.5 s dip to black, then the scope on the model. A change every ~4.4 s in the hook,
  6-13 s holds on models. Narration ~140-150 words a minute.
- Loud, dark mix: -14.2 LUFS, loudness range ~2.6 LU; a continuous low sub drone ~5 LU under a bassy compressed voice
  (bed -19 LUFS measured in the voice pauses, almost all below 330 Hz), literal effects dulled under it, a soft deep hit
  when a title lands.
- Owner layout rule: no overlapping texts or graphics, everything inside the safe area, contrast >= 4.5:1.
- Never copy the reference channel's logo, end card, characters, scripts or music.

## Costs
About 1,000 Kie.ai credits (~$5) of stills and clips per 3 minutes (heroes, ~40 stills, ~37 clips); the RunPod render
is about $0.06-0.10 per 3 minutes.
