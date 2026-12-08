# Style: `coldfusion` (skill style, faceless documentary)
> **Copyright and YouTube policy (owner prefs #94, #95, #164, a BLOCKER):** footage is NASA / agency / public-domain
> first, then Wikimedia Commons and verified CC clips (credited), Pexels/Pixabay/Unsplash; a standard-licence YouTube
> clip only as a 1-6 s excerpt with the #164 treatment and a "VIA <channel>" plate on screen. Never the ColdFusion
> channel's logo, diamond sting, slogan, music, scripts or frames. No AI pictures except the CG family (one Kie hero
> model per object, never faces).

Tech / business / science / space documentaries in the grammar of the ColdFusion channel: one calm, personal narrator
(160-178 wpm) over dark, slightly dimmed real footage of the actual thing named, long holds that dissolve into each
other and fade through black between movements, thin coral number cards and Playfair quote cards on dimmed footage,
bold italic condensed caps chapter titles on black, our own line-diamond sting and a small corner bug.

**Where it is made:** in Claude Code with the synced `coldfusion` skill (`~/.claude/skills/coldfusion`, SKILL.md has
the steps). Footage fetches (vf-source), CG stills (Kie) and the mix run as pod stages; the final renders on RunPod
through the `footage` job kind (`style: "footage"`, `props.skill: "coldfusion"`). In a claude.ai chat: write or check
the script and the shot list (one row per beat, every number, quote and chapter marked), then tell the owner to run it
in Claude Code ("make a coldfusion video from this voiceover").

## Look
- **Footage (~68 %):** full frame, natural grade (sat ~0.9, mids lowered), 3-6 s b-roll, 8-16 s hero holds, 1-2 s
  flurries on spoken lists; dissolves 0.5-1.2 s between subjects, fades through black between movements.
- **Code graphics (~12 %):** coral `#E8652F` Oswald Light figures on footage dimmed to ~30 %; Playfair quotes with
  coral marks; "THE MISSION" chapter titles; perspective-grid timelines; star-field orbit diagrams; HUD readouts.
- **Photos / documents (~16 %):** portraits with name tags, articles with a salmon highlight sweep.
- **CG (~4 %):** one hero model on black (Kie nano-banana, 1K), every angle "the same …", condensed caps labels.
- **Sting and bug:** our own line-diamond mark with the owner's channel name, opening and mid-roll; bug bottom-right.

## Pacing and sound
Real shot length 3-6 s (dissolves hide most changes from a scene>0.2 detector: the reference window measures 14
changes a minute). Own downtempo / dark-ambient Suno beds, low-passed ~3 kHz, ≥15 LU under the voice, changing at every
section turn; the sting swells near voice level with no voice over it; sparse glitch / low-hit effects; -14 LUFS.

## Costs
CG stills ~$0.04 each on Kie. A 195 s render is ~4 GPU minutes on RunPod (well under $0.20); footage fetch stages
~$0.2-0.4; compares and mix checks a few cents.
