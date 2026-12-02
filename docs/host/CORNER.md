# Corner talking-head host (any style) — default rules

Used when the owner uploads a host video and picks "talking head in the corner". Default until the owner gives
their own corner rules (then replace this file).

- **Box:** the host in a white-rimmed rounded 16:9 box, 28-30 % of the frame width, bottom-right by default
  (`"corner": {"pos": "br"|"bl"|"tr"|"tl", "w": 0.30}` in cuts.json), 96 px inside the frame edges. Hard cut in
  and out; no zooms inside the box.
- **When it shows:** from the first spoken word to the sign-off, as long windows (`segments`). Take it off
  (end a segment, restart after) only where the style video needs the whole frame: full-frame title/chapter cards,
  the style's big reveal shots, maps or boards whose content reaches that corner, and any footage that is itself a
  person talking. Each off-window at least 3 s, so the box never flickers.
- **Layout rule (owner pref #1) still holds:** the style's edit keeps the box area clear while the box is on —
  no title, label, counter, chart, card or arrow under it. In canvas skills, treat the box rectangle as a reserved
  area when placing items (with `pos: "br", w: 0.30`: x 1248-1824, y 660-984 at 1920x1080) and check stills with
  the box drawn in.
- **Intro (pref #55, #56):** the video opens on the host (frame 0); the first ~30 s are the host full screen, same
  as full-screen mode (overlays only when needed); the corner box starts after it.
- **No flicker (pref #61):** same join rules as full-screen mode (`host.py check` / `compose` enforce them); the
  full-screen intro gets the same two-camera edit (pref #62, set `face`).
- Audio as in full-screen mode: the voice is the host video's own audio.
