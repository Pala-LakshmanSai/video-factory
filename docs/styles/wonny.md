# Style: `wonny` (skill style, host + real social posts)
> **Footage: real posts only, as fair-use excerpts (owner pref #131; it overrides #94/#95 for wonny only).** Every
> b-roll shot is a real third-party social post (Douyin, Xiaohongshu, Kuaishou, Weibo or Bilibili reposts on YouTube,
> or a screenshot of a post, comment, search page or article). Each is 1-6 s, shown only where the line comments on that
> exact post, inside our own frame (the post over its own blur, our English line), credited in the description, with
> the fair-use reason recorded. Never TV shows, news broadcasts, films, dramas, music videos, ads (a clinic's own
> marketing counts as an ad) or songs. Never a whole post. **Zero AI pictures**: the channel uses none. Post audio that
> carries a song stays muted (a demucs song check on a pod decides). The skill's `scripts/accuracy.py` gate and a
> blind second check block the rest.

The look is a host at a desk mic reacting to (and mocking) a viral Chinese or Korean internet trend: beauty,
influencers, livestreams, plastic surgery, dating. Every ~1.8 s it cuts to the creators' own posts. It is cloned from
the Wonny channel (@Wonnylol): the six most-viewed and two newest videos were measured on 2026-12-04, then refined over
rounds against the first 3:15 of its most-viewed video. We learn the grammar only: never the channel's logo, room,
music, scripts or frames.

**Where it is made:** in Claude Code with the synced `wonny` skill (`~/.claude/skills/wonny`). SKILL.md has the steps,
`style/BRAND.md` the measured numbers, `style/SOURCING.md` the sourcing pipeline, and `style/example/` the round-4
sample edit.
- Sourcing runs on the Mac: YouTube fetches go through one throttled queue, optionally with a throwaway account's
  cookies (`secrets/youtube-cookies.txt`, never the owner's own account).
- Everything else runs on RunPod: the song check, the sound mix, and the render through the `footage` job kind
  (`style: "footage"`, `props.skill: "wonny"`).

A claude.ai chat cannot source or build the bundle. In a chat, write or check the script:
- fast and sarcastic, 185-220 wpm, internet slang;
- the hook names the trend;
- "Welcome to the Chinese influencer obsession with ..." by ~45 s;
- the trend in the creators' own posts, how it escalated, "the solution" (the procedure), a viral case told with the
  victim's own posts, and the host's verdict.

Then tell the user to run it in Claude Code ("make a wonny video from this take").

## Look
- **Vertical post over blur** (35-40 %): the post at full height in the middle third (a 9:16 post is ~33 % of the
  width), with its own blurred copy filling the sides. Its Chinese captions stay in. Sources narrower than 1.6:1 are
  shown the same way.
- **Full-frame clips** (~20 %): horizontal posts, zoomed post details, screen recordings of a post page.
- **Screenshots** (5-8 %): posts, comments and articles, with a rare red box.
- **Host** (35 %, the owner's take): a locked chest-up medium at a desk mic, with ~7 returns a minute in 1-3 s jump
  cuts. The host is on screen at frame 0 and for the last 15-45 s. A post-left / host-right split is used on
  testimonials.
- **No grade** (ungraded phone colour) and **no camera moves**.
  - A beat with no post of its own cuts to the previous post again as a pull-back (`fit` 0.85).
  - It may use a punch-in (1.3) instead, but only where no text sits near the edges.
- **Text**: only what the channel adds.
  - A quoted term (`"high skull"`, Inter 400, ~98 px, outlined, no plate) appears once per new term, raised above a
    post's own caption.
  - An English line (Inter 600, 56 px) goes under the victim's own post while her words play.
  - Nothing else: no titles, lower thirds, plates or logos.

## Pacing and sound
- A change every 1.4-2.1 s (36-42 cuts a minute in the reference's opening). No shot runs over ~6 s except a host riff.
  Cut on the noun that names the next post.
- **Voice** at -20 LUFS. **No music bed.**
- **The posts' own sound** (only speech or room sound, song-checked) plays as a bus at about -31 LUFS, sidechain-ducked
  under the voice. The victim's own voice is raised and subtitled.
- **Effects**: about 1.5 low sub hits a minute on the big reveals, from our own kit.
- **Master**: -14 LUFS, -1.5 dBTP (pref #72).

## Refinement record
Sample s1 is our edit over the reference voice (first 195 s, internal only, never published). The log is in
`style-kits/_refine/wonny/2026-12-05/LOG.md`.

Without a host take, the 35 % host share is covered by posts. That is why the sample reads brighter than the reference
(luma ~126 vs 115) and cuts a little less (~34 vs 37 cuts a minute, though 95 of the reference's 103 cut points are matched within 0.3 s).
