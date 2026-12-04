# Style: `neo` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

Calm investigative documentaries ("how the CIA found X", manhunts, intelligence operations, secret planes and bunkers,
a dictator's last days) cloned from the neo channel's modern look and refined over 4 rounds against it (2026-12-02:
brightness, contrast, saturation, loudness and cut rate within about a point of the reference; all 11 dimensions 9).

**Where it is made:** in Claude Code with the synced `neo` skill (`~/.claude/skills/neo`, SKILL.md has the steps).
It renders on RunPod through the `footage` job kind (`style: "footage"`, `props.skill: "neo"`); a claude.ai chat
cannot build the bundle itself. In a chat: write or check the script, story sheet and shot list in this style, then
tell the user to run it in Claude Code ("make a neo video from this voiceover"). If they paste a footage job_id,
follow it with wait_job as usual. Talking-head mode is supported (the 2026 neo videos cut to a desk presenter): the
owner's own take, cleaned with `vf stage clean` and placed by docs/host.

## Look
- **2:1 frame:** 60 px black bars top and bottom in the 16:9 render; every text and graphic inside y 60..1020.
- **3D reconstructions:** crude faceted white faceless figures in foggy blue-teal sets with a warm practical light in
  every scene (teal-and-amber grade, owner 2026-12-02: the teal-only wash was too dry), soft bloom and haze motes,
  a camera that always moves; one cyan
  figure for the key person, one red for the target. AI stills (Kie.ai nano-banana) moved by code cameras (image-to-video
  only for a few listed hero shots, pref #70), hero models passed as references for continuity. Real people are never AI-depicted.
- **Archive-look:** generic teal-graded colour stills in an old-TV feel (no recognisable faces), short bursts.
- **One hub set per video:** e.g. a suspect wall of lamp-lit hanging frames with name plates, returned to at every
  new name, one piece lit per visit (silhouettes for real people).
- **Maps:** dark natural-colour satellite, focus country cyan, orange-yellow dots, heavy white caps, tiny credit.
- **Documents:** perspective book/report page with an orange highlighter on the read line, or an illustrative serif
  newspaper (always marked illustrative, never a fake real record).
- **Cards:** spaced-caps title card ~3 s over the dimmed cold-open shot, then black, then a hard cut; small spaced date
  lines; bold location stamps lower-left (dark plate added automatically on light pictures).

## Pacing and sound
- ~8 cuts per minute: archive bursts 2-3 s, holds 6-15 s on the hub and maps.
- Voice −15.7 LUFS, bed −26.4 LUFS but dynamic (quiet cold open, tension cue, swell at the title with no voice, sparse
  wind under the 3D, pensive cue, soft violin), dark and bass-heavy; mix ≈ −15.5 LUFS.
- Never copy the reference channel's logo, sting, scripts, characters, music or frames.

## Costs
Owner pref #70 caps paid assets: 1K stills moved by free code camera moves by default, image-to-video only for a
few hero shots the shot list names with a reason (a few dollars of Kie per 30 minutes). Before #70 it took about 700-1,000 Kie.ai credits (~$3.5-5) of stills and clips per 3 minutes; the RunPod render is about $0.04-0.10
per 3 minutes (one job per video at any length).
