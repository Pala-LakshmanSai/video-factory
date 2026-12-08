# Style: `englishman-in-new-york` (skill style, host-led)
> **Copyright and YouTube policy (owner prefs #94, #95, #164, #179, a BLOCKER):** soundbites from public-domain
> government video (White House, House/Senate floor and hearings, DoD/DVIDS) and verified CC clips (uploader owns it,
> credited) may play 15-30 s with their own sound; every standard-licence clip (network news, other channels) is a
> 1-6 s excerpt with the #164 treatment (slight zoom and grade) and the channel credited on screen. Our own host,
> edit and graphics make it transformative. No music we do not own (pref #84), no AI pictures.

Political commentary in the edit grammar of the Englishman In New York channel's most popular videos: one host
talking to a webcam at a desk mic, and real soundbites played with their own sound between his segments. It is built
on the **owner's own talking-head take** (prefs #53, #160); there is no faceless version.

**Where it is made:** in Claude Code with the synced `englishman-in-new-york` skill
(`~/.claude/skills/englishman-in-new-york`, SKILL.md has the steps). Cleaning, voice timing, clip fetches, stills and
the mix run as pod stages; the final renders on RunPod through the `footage` job kind (`style: "footage"`,
`props.skill: "englishman-in-new-york"`). In a claude.ai chat: write or check the script, headline and soundbite list
(source, exact in/out, licence), then tell the owner to run it in Claude Code ("make an englishman-in-new-york video
from this take").

## Look
- **Host (~72 % of the runtime):** one locked medium close-up for the whole video (no zooms, pref #156), warm low-key
  webcam grade (a soft room vignette darkens light walls). Frame 0 is the host; 12-30 s cold open on the host, then the first soundbite.
- **Furniture on host shots only:** a white bar along the bottom with ONE headline for the whole video in condensed
  black caps (Bebas Neue), a navy kicker tag above it with a small US flag and the channel name, a flag block at its
  right, a handle tag top-left; white name tags (black words + red last word) or black ones (red underline) right of
  the host on names, places and outlets, ~1 per 15-30 s, 3 s each. All of it hides over soundbites and comes back
  with a 0.45 s fade-and-rise.
- **Soundbites (~28 %):** full frame, or in a white-rimmed window (77 % wide) over a dark waving US-flag set; no text
  of ours over them except the credit a standard-licence clip needs. A soundbite every 1-2 min, median ~22 s.
- **Transitions** only at host/clip boundaries: mostly hard cuts, plus 0.6 s dissolves, a window push from the right,
  red or pink colour washes and a white flash.

## Pacing and sound
Host runs median ~45 s (up to ~5 min), the last minutes host only, no end screen. About 150 words a minute.
No music and no effects: the host's voice and the soundbites' own sound, compressed, levelled to each other, mixed to
-14 LUFS / -1.5 dBTP.

## Costs
No Kie spend. Clip fetches ~$0.002 each; stages a few cents; RunPod render about $0.09 per 3.5 minutes (one job per
video at any length).
