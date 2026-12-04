# Style: `fathom` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

Investigative incident documentaries ("how did this happen" disasters, radiation/nuclear incidents, engineering
failures, crimes) in a museum scale-model look, cloned from the Fathom Explores channel and refined over 7 rounds
against it (2026-11-29: brightness, contrast, loudness and cut rate within about a point of the reference).

**Where it is made:** in Claude Code with the synced `fathom` skill (`~/.claude/skills/fathom`, SKILL.md has the steps).
It renders on RunPod through the `footage` job kind (`style: "footage"`, `props.skill: "fathom"`); a claude.ai chat
cannot build the bundle itself. In a chat: write or check the script, story sheet and shot list in this style, then
tell the user to run it in Claude Code ("make a fathom video from this voiceover"). If they paste a footage job_id,
follow it with wait_job as usual.

## Look
- **Dioramas:** faceted low-poly figurines and sets in matte off-white resin with 2-3 painted colour
  accents per shot (people, vehicles, key props; nature keeps its colour), a warm key light against cool blue shadows,
  a colour grade with vibrance, soft bloom and drifting dust, shallow depth of field, a camera that always moves
  (owner 2026-12-02: the old grey-beige low-saturation look was too dry). AI stills (Kie.ai
  nano-banana) moved by code cameras (image-to-video only for a few listed hero shots, pref #70), one accent colour per recurring object.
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
Owner pref #70 caps paid assets: 1K stills moved by free code camera moves by default, image-to-video only for a
few hero shots the shot list names with a reason (a few dollars of Kie per 30 minutes). Before #70 it took about 700 Kie.ai credits (~$3.5) of stills and clips per 3 minutes; the RunPod render is about $0.05-0.25 per video.
