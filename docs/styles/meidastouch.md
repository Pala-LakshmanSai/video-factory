# Style: `meidastouch` (skill style, faceless)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

Faceless US political news commentary (Trump, Congress, hearings, courts, White House, "X just did Y" breaking news)
in the edit grammar of the MeidasTouch channel's most popular videos, refined over 4 rounds against its most-viewed
video (2026-12-01: brightness, contrast, cut count and loudness within about a point of the reference on the same
3:15). **Owner rule: never a presenter, host desk or talking head**; where the channel cuts to its presenter, this
style shows framed b-roll, a text box or a document, with the narrator as voice only.

**Where it is made:** in Claude Code with the synced `meidastouch` skill (`~/.claude/skills/meidastouch`, SKILL.md has
the steps). It renders on RunPod through the `footage` job kind (`style: "footage"`, `props.skill: "meidastouch"`); a
claude.ai chat cannot build the bundle itself. In a chat: write or check the script, story sheet (claim, evidence with
sources) and shot list in this style, then tell the user to run it in Claude Code ("make a meidastouch video from this
voiceover"). If they paste a footage job_id, follow it with wait_job as usual.

## Look
- **Set:** a static navy duotone US flag with a thin light-blue square/diamond grid; it never moves.
- **Furniture, on screen the whole video:** black handle tag top-left and promo tag top-right (white heavy caps);
  bottom chyron = black section tag ("EXCLUSIVE REPORT", "LIVE HEARING"), white bar with the headline in tall
  condensed black caps (Barlow Condensed Bold), network block (white name / black italic sub-name). The owner's own
  channel names go there, never the reference's.
- **Window:** one white-framed media window sized to the media (16:9 news, 4:3 archive), clear of tags and chyron.
  Real people only from real footage (public-domain government video first: White House, House/Senate floor and
  committee feeds; or clips the user supplies). AI pictures (Kie.ai) only for places, objects, anonymous crowds;
  never an identifiable real person, never minors. 1990s tapes get a camcorder look in code.
- **Documents read aloud:** a portrait news-article page (photo, yellow kicker, serif headline, standfirst, red byline,
  date, red drop cap) scrolled as it is read, or a wide white serif text box; yellow highlighter on the key lines.
- **Also:** social post cards on the flag; vertical phone clips over their own blurred fill with a blue caption box
  above them (cold opens). No maps, boards, chapter cards, stings or flashy transitions: hard cuts only.

## Pacing and sound
- Long holds: clips 8-60 s, documents 30-70 s; presenter-replacement b-roll changes every 6-12 s. About 3 cuts a
  minute overall. Narration fast and dense (150-180 words a minute).
- **No music and no effects under the narrator** (the reference has none). Voice compressed and loud, about -11 to
  -12 LUFS; real clips play with their own sound while the narration stops.

## Costs
Kie.ai about 200-400 credits (~$1-2) of stills and clips per 3 minutes, less when real footage carries the video;
RunPod render about $0.05 per 3 minutes (one job per video at any length).
