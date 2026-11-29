# Style: `fathom` (skill style)

Investigative incident documentaries ("how did this happen" disasters, radiation/nuclear incidents, engineering
failures, crimes) in a museum scale-model look, cloned from the Fathom Explores channel and refined over 7 rounds
against it (2026-11-29: brightness, contrast, loudness and cut rate within about a point of the reference).

**Where it is made:** in Claude Code with the synced `fathom` skill (`~/.claude/skills/fathom`, SKILL.md has the steps).
It renders on RunPod through the `footage` job kind (`style: "footage"`, `props.skill: "fathom"`); a claude.ai chat
cannot build the bundle itself. In a chat: write or check the script, story sheet and shot list in this style, then
tell the user to run it in Claude Code ("make a fathom video from this voiceover"). If they paste a footage job_id,
follow it with wait_job as usual.

## Look
- **Dioramas:** faceted low-poly figurines and sets in one matte off-white resin, one soft key light, warm grey
  low-saturation grade (lifted shadows, soft highlights), shallow depth of field, slow camera. AI stills (Kie.ai
  nano-banana) animated with image-to-video (Seedance), one accent colour per recurring object.
- **Hero models first:** every recurring vehicle, machine and person is one hero still, passed as a reference to every
  shot, so it looks identical all video.
- **Maps:** teal relief + satellite, huge condensed white place names held fully in frame, yellow dashed routes drawn
  after the name fades; labels on a moving map appear only once the camera settles.
- **One explainer kind per video:** a beige 1980s CRT monitor with glowing white line icons and bold caps headings
  (or black schematic boards, never both).
- **Archive:** moving old film in soft old-TV frames, in bursts of three ~3 s clips. Small date cards on black.

## Pacing and sound
- Cold open 4-5 s without voice, then the date card; a change every ~4.5-5 s; a map at every new place.
- Dark ambient bed 13 LU under the voice (bed about -33.5 LUFS, mix about -19 LUFS), literal quiet effects, a soft blip
  per CRT page, a whoosh per map move, sub-hits on reveals, a short (~1 s) dip before a new act.
- Never copy the reference channel's logo, sting, script or music.

## Costs
About 700 Kie.ai credits (~$3.5) of stills and clips per 3 minutes; the RunPod render is about $0.05-0.25 per video.
