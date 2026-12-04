# Style: `footage`
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

Not a look of its own: it renders a **skill style** (doomsday, gta, aviation, paper-style, fathom, oversimplified, toyautopsy, atrium, tactical-genius, agent-flappy, born-in-lore, meidastouch, critical-latitude, the-good-steward, consumer-exposed, neo) on a RunPod GPU pod by
running that skill's own render script over a footage bundle. The look, rules and owner preferences are the skill's
(`style_guide {style: "doomsday"}` etc. and the skill's SKILL.md). One job per video at any length; local render is
the fallback.

## Plan rules

- Never write this plan by hand: `node scripts/vf.mjs footage <edit.json>` (doomsday) or
  `node scripts/vf.mjs footage --dir <folder> --cmd '<argv json>' --out <mp4> --skill <id>` (others) uploads the
  bundle and writes the scene_plan. Steps: docs/KIT_WORKFLOW.md "Footage styles on RunPod".
- `acquire_gpu {style: "footage", voiceover: {none: true}}`: the sound is in the bundle. Add `compute: "gpu"` when the bundle renders 3D in Blender (atrium model shots): the job then gets a GPU pod only (Cycles on a CPU pod is ~5 s a frame and hits the cost cap).
- One scene, `template: "bundle"`, `props: {bundle, skill}`, `duration_s` = the video's length, `transition: "cut"`.
- Previews are 12 frames of the finished render. To fix something, change the edit locally, run `vf footage` again
  and `revise_scene {scene: 1, patch: {props: {bundle: "<new sha>"}}}`.
