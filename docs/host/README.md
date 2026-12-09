# Talking-head host on any style


> **Faceless styles with a host take (owner pref #159, 2026-12-07):** the host is a short accent: a 2-4 s hook on
> frame 0, then every later host run at most 4-5 s (end it on a jump cut in range); footage/graphics carry the rest.
> `host.py check` enforces it by default (`rules.intro` [2, 4], `rules.host_max` 5); host-led styles (good-steward,
> wonny, steve-talks-food) set their own `rules` in cuts.json.

The owner can upload their own talking-head video and have it edited into any style (registry or skill). The host
video's audio is the voiceover; the style video is made over that audio exactly as usual, then the host picture goes
on top: full screen at chosen moments (FULLSCREEN.md) or in a corner box (CORNER.md).

## Intake (when the owner says "start" or asks for a new video)
1. Ask: talking-head video, or the usual (voiceover / script only)?
2. Ask which style (every ready style: the registry list from `list_styles` plus the skill styles under
   `~/.claude/skills`, critical-latitude included).
3. If talking head: ask full screen or corner, and the pacing (tight / medium / loose; medium when not given).
   Then ask for the host video file if not uploaded yet.

## Pipeline (talking head)
0. **Clean the raw take (pod, GPU), plan first and cut once:**
   a. `vf stage clean <raw take file or Drive link> --job <job>/host --pacing medium --plan-only` -> `edl.json` +
      `review.md` from the audio only (minutes). Pauses are cut down to the pacing's longest pause (tight 0.18 s,
      **medium 0.35 s default**, loose 0.6 s). Retakes are cut, the first try goes and the last stays: a line said again
      after a pause (chunk check) AND a line restarted with no pause (word scan over every word's time).
      **Review `host/review.md`, not every chunk:** it lists only the suspicious spans, each with its neighbour chunks,
      times and kept/CUT state: look-alike pairs (same opening, high word overlap, fuzzy match), sentences cut off
      mid-way, self-correction words (sorry, let me, again, I mean, actually...), a long pause then repeated words,
      numbers/dates said twice differently ("November 1st." then "30th."), words whisper was unsure of, and every span
      the auto scan cut (so a wrongly cut intentional repeat is seen). A slip still kept: drop it from `keep` in
      edl.json (pref #192); an intentional repeat marked CUT: put it back. Unflagged chunks need no reading.
      (`python3 scripts/host.py review <edl.json>` rewrites review.md for an older edl.)
   b. `vf stage clean <same take or link> --job <job>/host --edl <job>/host/edl.json [--voice <skill>]` -> `host.mp4`
      cut once with exactly that list (libx264 crf 18; a take under 1440p keeps its own size)
      (+ `voice/` timing from the same pod job: step 1 done, `cp voice/* ..`).
   Speed: a Drive link is fetched once by a pod straight into factory storage (`vf ingest`, recorded in
   `host/ingest.json`; no Mac download or upload, Drive asked once). A local take with `--plan-only` is planned from its
   audio track (stream copy, seconds) while the video uploads in the background; step b waits for that upload.
1. **Voice from the host video:** `vf stage voice <job>/host/host.mp4 --job <job> --skill <id>` (ffmpeg takes the audio
   track; no `--separate` unless there is music under it). Never trim or retime the voice: the host picture must
   stay in sync (host.py also re-aligns each segment by audio, so a style that shifts the voice still syncs).
2. **Host plan:** from `words.json` / `lines.txt` write `<job>/host/cuts.json` by the mode's rules — always starting
   with the ~30 s host intro from frame 0 (pref #55, #56: the video always opens on the host; overlays only when needed: full-frame transparent PNGs in the style's look,
   drawn by a small script with the style's own helpers as a pod stage into `<job>/host/ov/`, listed in `overlays`,
   kept left/right of the host and off the face — example: style-kits/_host-test/2026-12-01/job2/overlays.js); put the host
   file at `<job>/host/host.mp4`. Check: `python3 scripts/host.py check <job>/host/cuts.json --length <s>` →
   "rules OK". It also checks the clean stage's jump cuts (pref #61, no flicker): host edges near a join go exactly
   on it (and the style video cuts on that same frame). Full screen: set `face` (the host's eyes, from one still);
   compose moves smoothly between two locked-off framings by itself (pref #62, FULLSCREEN.md "Framing
   & Camera"); the Camera column of the check table shows the plan.
3. **Style video:** make it over the voice as the style's SKILL.md / style doc says. Full mode: during host windows
   the style video is hidden, so plan cheap holds there (no Kie spend) and never land a key graphic inside one.
   Corner mode: keep the box area clear (CORNER.md).
4. **Render with the host:**
   - single-job skills (canvas skills, doomsday): `vf footage ... --host <job>/host` → preflight (host frames, style
     cuts near host edges, `host.py check`, `host.py prescan`), then the pod renders the style, composites the host
     (`scripts/host.py compose --fix-flashes`), then preview / approve / Drive as usual. A host-only fix re-runs
     `vf footage ... --host` + `revise_scene`: the finished style render is reused (same pod, or from storage), only
     the composite runs again;
   - part-rendered skills (gta, aviation, paper-style) and registry styles: when the final style mp4 is ready,
     `vf stage --job <job>/host --skill <id> --no-skill --with <repo>/scripts/host.py=host.py
     --cmd '["python3","../with/host.py","compose","broll.mp4","host.mp4","cuts.json","final.mp4"]' --get final.mp4`
     (copy the style video to `<job>/host/broll.mp4` first).
5. Final video to ~/Downloads under its title (owner pref #12).

`cuts.json` format and options: `scripts/host.py` header. Faceless styles stay faceless (no AI presenter); the
owner's own host video is the one exception, and only when they upload it.
