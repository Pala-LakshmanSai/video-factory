# Style: `the-ruling-room` (skill style)
> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** court filings are public records shown as the
> real page; footage and photos are public-domain U.S. government (DVIDS, White House, agencies, official portraits),
> credited on screen and in the description; illustrations are our own Kie stills marked ILLUSTRATION. Never news, TV
> or YouTube footage. No channel mark (pref #119).

US court / legal-news explainers ("a judge just blocked X", "the ruling that stopped Y", "in the judge's own words")
cloned from The Ruling Room channel (8 reference videos measured) and refined over 4 rounds against its top video's
first 195 s (2026-12-07, work folder /Volumes/KIOXIA/the-ruling-room-work).

**Where it is made:** in Claude Code with the synced `the-ruling-room` skill (`~/.claude/skills/the-ruling-room`:
SKILL.md has the steps, `style/BRAND.md` the measured rules, `style/example/` the 195 s sample). It renders on RunPod
through the `footage` job kind (`style: "footage"`, `props.skill: "the-ruling-room"`). In a claude.ai chat, write or
check the script and the list of filings and quotes, then run it in Claude Code ("make a the-ruling-room video from
this voiceover").

## Look
- **Court page:** the real PDF page full frame (text column ~1780 px), drifting up, a yellow highlighter sweeping the
  exact words as they are read, a red Poppins tag "JUDGE X · MEMORANDUM OPINION · DATE"; no chapter plate on pages.
- **Footage and photos:** PD footage shown as found with a red Anton kicker tag and a credit line top-left; lower
  thirds (white plate, navy strip, red bar) name people and places.
- **Illustrations:** dark cinematic AI stills (courthouses at night in rain, empty courtrooms, dusk aerials), labelled.
- **Boards:** navy pinstripe (maroon for a night beat) built one element per spoken beat: red kicker, white Anton
  headline with a yellow second line, rows, big yellow date, clock, bars, route diagram, big quote.
- **Edit:** hard cuts every ~6-8 s (7.4/min on the sample, same as the reference); a bottom-left chapter plate on
  footage and illustrations.

## Sound
Voice only (the reference's bed is ~38 LU under the voice, i.e. silence); master -14 LUFS (pref #72).

## Costs
Sample (195 s): render ~$0.03-0.05 per round (2-2.5 GPU min), sound $0.02, compare $0.03, ~5 Kie stills; the whole
clone with 4 rounds was about $0.6 of pods. A 15-minute video: roughly $0.4 of pods plus ~25 Kie stills.
