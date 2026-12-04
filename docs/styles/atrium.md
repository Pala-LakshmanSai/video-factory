# Style: `atrium` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

History reconstructions ("the evil design of X", "inside X's final hours", "the manhunt for X", "how X escaped") told by
one calm present-tense narrator who follows a single named protagonist through a real place. Cloned from the Atrium
channel's look (six most-viewed long videos and the two newest studied full length, 2026-11-29) and refined in rounds
against its most-viewed video. Round 9 (2026-11-30) scores ~90 % on `scripts/closeness.py` (CLIP style probe, CLIP
frame match, picture/pacing/sound metrics) against 63.8 % before the stock-3D and Blender work.

**Where it is made:** in Claude Code with the synced `atrium` skill (`~/.claude/skills/atrium`, SKILL.md has the steps).
It renders on RunPod through the `footage` job kind (`style: "footage"`, `props.skill: "atrium"`, and
`compute: "gpu"` on acquire_gpu because the model shots are rendered in Blender on the pod); a claude.ai chat
cannot build the bundle itself. In a chat: write or check the script, protagonist sheet and shot list in this style,
then tell the user to run it in Claude Code ("make an atrium video from this voiceover"). If they paste a footage
job_id, follow it with wait_job as usual.

## Look
- **Low-budget stock-3D reconstruction:** CG people like stock character models (plastic pinkish skin, painted-on
  eyebrows, stiff mannequin faces, flat-colour clothes) in simple 3D sets: Kie.ai stills in that CG look animated with
  image-to-video. Not a photoreal film look. Overcast flat sky, wet ground, a camera that never rests. Grade: mean luma
  ~81, low saturation (SATAVG ~4).
- **Protagonist first:** one hero still per lead (made first, passed as a reference to every shot) with one strong
  costume colour so the viewer finds them in any crowd (crowds stay in dark neutral coats); a selective-colour shot
  lights the hero orange-red in a grey crowd.
- **One model explainer per video:** white massing model spot-lit on black, built and rendered in Blender (real red
  extruded 3D Anton titles standing on the model, white extruded stats in front of the ends, a red glowing route that
  draws itself); or a dollhouse cutaway / x-ray / cross-section.
- **Also:** sepia / lightly colourised archive bursts (3-5 clips of ~2 s) for "before", period newspapers with a yellow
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
About 800-1,000 Kie.ai credits (~$4-5) of stills and clips per 3 minutes (heroes, ~30 stills, ~28 clips); the RunPod
render on a 4090 (Blender model shots + composite) is about $0.23 per 3 minutes.
