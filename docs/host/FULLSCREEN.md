---
name: critical-latitude-host-frequency
description: Replicates the Critical Latitude YouTube editing rhythm for combining a talking-head host video (A-roll) with edited footage/motion graphics (B-roll). Governs exact host appearance frequency, clip durations, gap intervals, script-line triggers, cut-away rules, full-screen framing, and the static two-camera edit.
---

# Full-screen talking-head host (any style)

Owner's rules (2026-12-01) for where and when the owner's own talking-head video replaces the style video full
screen. Measured on Critical Latitude, used for **every** style when the owner uploads a host video and picks
"full screen" (docs/host/README.md has the pipeline). The voice is the host video's own audio. Write the plan as
`cuts.json` and check it with `python3 scripts/host.py check cuts.json --length <s>` (0 rule breaks before render);
the table it prints is the Cut Sheet below. Section 4's subscribe card / anchor text overlays are optional extras
drawn by the style's own edit, never over the host's face.

## Owner rule first: the host intro (pref #55, 2026-12-01)
Whatever the script, the host is on screen for the **intro, about the first 30 s** (one segment from 0 s, ending on a
sentence end between 25 and 35 s). No b-roll cutaways inside it. Visual overlays over the host (cuts.json
`overlays`, drawn in the style's own look, in clear space beside the host, never over the face) **only when
needed**: a key number, a quote, a name or a date the viewer must see. Most intros need zero to two. Punch-in
alternation still applies (no static hold over 10 s). This replaces the cold-open patterns A/B below. Everything
after the intro follows the rules in this file; the pacing benchmarks are measured on the part after the intro.

**The video always opens on the host (pref #56):** frame 0 is the host, never footage, b-roll, a title card or a cold
open. A style whose normal edit opens on a cold open moves it after the intro.

**No flicker, ever (pref #61).** The clean stage hard-cuts the kept pieces (no dissolves, no blends) on whole frames,
keeps no piece shorter than 0.8 s, and tags in host.mp4 each join, how visible its jump is, and the sentence starts.
A host in/out point within 0.5 s of a join must sit exactly on the join, and the style video's own cut on the same
frame (`host.py check` / `compose` refuse anything else). compose scans its own output and fails on any two picture
cuts closer than 0.4 s around the host (`host.py scan <video> <cuts.json>` does the same on any render).
Never render or deliver past a check or scan failure.

## Purpose & Input Contract

Use this skill whenever the user uploads:
1. **Talking Human Video (A-roll):** Continuous or segmented footage of the host speaking to camera.
2. **Edited Footage Video (B-roll):** Motion graphics, maps, archival clips, highlighted papers, charts, and illustrative footage synced to the same narration/audio track (or a separate transcript with timestamps).

Your job is to decide **when, how long, where, and how** the talking-head host appears over the edited footage so the final edit matches the documentary pacing of the *Critical Latitude* channel.

---

## 1. Quantitative Pacing Benchmarks

Derived from frame-by-frame analysis of two full *Critical Latitude* videos ([El Niño](https://www.youtube.com/watch?v=k6PCl8zNKu8), 25:32; [New Madrid Fault](https://www.youtube.com/watch?v=y93guHU5HPU), 29:42 — 92 total host appearances across 55.2 minutes):

| Metric | Visual-Heavy Explainer (Maps / 3D Animations) | Debate / Nuance-Heavy Explainer | Target Default Range |
| :--- | :---: | :---: | :---: |
| **Total Host Screen Time** | ~15% of runtime | ~26% of runtime | **15% – 26%** |
| **Appearance Frequency** | ~1.4 cuts / min | ~1.9 cuts / min | **1.4 – 1.9 cuts / min** |
| **Regular Clip Duration (Median)** | 4 – 5s | 8s | **5 – 8s** |
| **Short Micro-Punch Clips (≤4s)** | ~47% of cuts | ~25% of cuts | **25% – 45% of cuts** |
| **Medium Narrative Clips (5–12s)** | ~47% of cuts | ~64% of cuts | **50% – 65% of cuts** |
| **Long Anchor Clips (15–33s)** | ~6% of cuts | ~11% of cuts | **5% – 10% of cuts** |
| **Gap Between Host Cuts (Median)** | 26s | 16s | **16 – 26s** |
| **Typical Gap Window (IQR)** | 15 – 52s | 11 – 36s | **12 – 45s** |
| **Max Uninterrupted B-Roll Gap** | 130s (long 3D explainer) | 69s | **≤ 90s standard; ≤ 130s hard ceiling** |

### Density Scaling Rule
* **Lower host presence (15–18%, gaps 25–50s):** Use during continuous spatial explanations, animated maps, step-by-step physical mechanisms, or sequential charts.
* **Higher host presence (22–26%, gaps 10–25s):** Use during scientific debates, conflicting studies, methodology caveats, myth-busting, and practical viewer advice.

---

## 2. When & Why the Host Appears (Script Triggers)

Never place host cuts on a rigid timer. Every cut to the host must be justified by a **script trigger**. Classify script lines into three tiers:

### Tier 1 — Mandatory Structural Anchors (15 – 33s)
Always cut to the host for these three beats:

1. **Channel Intro + Video Roadmap + Subscribe CTA (15 – 33s)**
   * **Where:** Roughly **1:30 – 2:45** into the video, immediately after the cold-open hook finishes.
   * **Verbal triggers:** `"I'm [Name] and welcome to / this is [Channel]..."`, `"In today's video, we're going to break down..."`, `"If you haven't already, hitting like and subscribe..."`
2. **Mid-Roll Engagement / Resource CTA (12 – 30s)**
   * **Where:** Late third of the video (~75% – 90% mark), at a natural chapter break before the final section or conclusion.
   * **Verbal triggers:** `"Now before we move on..."`, `"If this video helped [topic] finally make sense..."`, `"Leaving a comment helps..."`, `"I'll link it below..."`, `"I also have in the description..."`
3. **Outro Comment Prompt + Personal Sign-Off (15 – 27s)**
   * **Where:** Final **20 – 30 seconds** of the video (may briefly cut away for 3–5s of B-roll mid-outro if referencing a specific place/event, then return to host for the final sign-off).
   * **Verbal triggers:** `"I'd like to hear from you in the comments..."`, `"Share these two things in the comments..."`, personal anecdote/shout-out, `"Stay safe out there, and I'll see you in the next one."`

### Tier 2 — Medium Narrative & Explanatory Beats (5 – 12s)
The core backbone (~50–65% of all appearances). Cut to the host when the script performs any of these functions:

* **Chapter Transitions & Rhetorical Pivot Questions:**
  * Triggers: `"Which brings us to that second question..."`, `"What if [core assumption] isn't true at all?"`, `"If [X] is true, then why..."`, `"This is where the newest research gets interesting..."`, `"So that brings us to the practical side..."`
* **Synthesizing Competing Theories or Weighing Evidence:**
  * Triggers: `"Okay, now let's put all of this evidence side by side..."`, `"So now we have two competing pictures..."`, `"Critics argued..."`, `"None of those things necessarily contradict each other..."`
* **Methodology Caveats, Editorial Disclaimers & Myth-Busting:**
  * Triggers: `"Everything here is current as of [date]..."`, `"These next figures describe..."`, `"That's one interpretation by one team, and it can't be considered a prediction..."`, `"One of the most common things people say is [myth]—but it really isn't."`
* **Core Takeaways & Direct Viewer Emphasis:**
  * Triggers: `"What I really want you to remember is..."`, `"But I don't think [X] is finished..."`, `"The faults there can be ancient, but they're still capable of moving."`
* **Direct-to-Viewer Practical Advice (`you` / `your`):**
  * Triggers: `"The first: find out what material your home is built from..."`, `"And check out your insurance too..."`, `"When you see a headline this winter, look at which number it's quoting."`
* **Cross-Promotion / Related Video Mentions:**
  * Triggers: `"If you want to learn more about [topic], we have a video linked in the description below."`

### Tier 3 — Short Micro-Punches & Pattern Interrupts (1.5 – 4s)
Quick visual resets (~25–45% of all appearances) that keep human presence alive without interrupting B-roll momentum:

* **Contrast, Twist, or Paradox Lines (single short sentence):**
  * Triggers: `"But every few years, that cold water stops flowing."`, `"And they found... almost nothing."`, `"But then they started digging."`, `"And it doesn't just stay in the Pacific."`, `"But even there, the fault doesn't break through the surface."`
* **Everyday Analogies & Callbacks:**
  * Triggers: `"...the same way blowing across a bowl of hot soup..."`, `"...and the penguins all follow where it goes."` (especially if referencing a desk prop).
* **Punchy List-Item Launches & Direct Answers:**
  * Triggers: `"The first record is on paper."`, `"...is in the sand."`, `"Scientists actually listen to the earthquakes."`, `"The warning gave people time to prepare."`
* **Opening Cold-Open Beat:**
  * Either **Pattern A (Host Cold Open):** Start on host at `00:00` for **5–6s** with a relatable hook or prop, then cut to B-roll.
  * Or **Pattern B (B-Roll Cold Open):** Start on maps/B-roll for **~30s**, then cut to host for **5–6s** on the first dramatic escalation (`"And geology says it's happened many times before..."`).

---

## 3. When to Cut AWAY From the Host (Back to Edited Footage)

Cut away from the host back to B-roll **immediately** when the script transitions from framing/commentary into visual evidence:

* **Specific dates, historical events, or named people/studies:** Cut to archival footage, portraits, or highlighted paper abstracts as soon as the host says `"In 1982..."`, `"In 1876..."`, `"In 2005, a team from..."`, or names a researcher.
* **Spatial, geographic, or mechanical explanations:** Never leave the host on screen while describing movement across a map, ocean currents, fault geometry, or step-by-step physical processes.
* **Quantitative data & comparisons:** Cut to animated charts, timelines, bar graphs, or highlighted text boxes the moment specific numbers or percentages are read out.
* **Rule of thumb:** Host = **framing, questioning, contrasting, caveating, synthesizing, and speaking directly to the viewer**. Edited footage = **proving, illustrating, mapping, and quantifying**.

---

## 4. Where & How the Host Appears (Framing, Motion & Overlays)

### Screen Placement
* **100% Full-Screen Cutaway:** The talking-head A-roll always replaces the B-roll across the full 16:9 frame.
* **Strictly NO Picture-in-Picture (PiP), NO corner webcam boxes, and NO split-screen** with the host.

### Framing & Camera (owner 2026-12-07: the host never shakes; replaces pref #62)
**Now:** every host run is one locked framing (fixed crop + scale, `"camera": "static"`, host.py's default); no eased
zooms or push-ins. The old two-camera edit below runs only with `"camera": "moves"` in cuts.json.

#### Old two-camera edit (opt-in only)
Shot like a high-budget two-camera interview: the host is **locked off** almost all the time on one of two framings,
and every change between them is a **smooth eased zoom** (cosine ease, sub-pixel), never a hard zoom cut, dissolve or
blend. `host.py` (cam_plan + camera) plans and renders it by itself:
* **Framing:** chest-up, eyes centred horizontally and on the upper third (36 % of the frame height). Set
  `"face": [x, y]` in cuts.json, the host's eyes as fractions of the frame, read from one still of host.mp4 (default
  `[0.5, 0.42]`). Wide framing 103 %, close-up 120 %.
* **Jump cuts:** the clean stage measures each join (frame change across it over the shot's normal frame-to-frame
  change). A visible jump (>= 4x) gets a quick 0.5 s eased zoom (wide <-> close) centred on it: the jump lands
  mid-move, where it reads as camera motion. An invisible join stays put. A framing held 10 s changes at the next join.
* **Strategic push-in:** on the wide framing, an emphasis sentence (a number, a question, a contrast or reveal word)
  with 3 s of room gets a slow 1.6 s eased push-in to the close-up; at most one per 15 s.
* Between moves the camera does not move. Overlays are laid out to stay clear of the host at 120 % too.

### Transitions & Audio Continuity
* **Hard Cuts Only (~95%+ of edits):** Use crisp, instant hard cuts in and out of the host. Avoid cross-dissolves, fades, or flashy swooshes.
* **Seamless Narration Flow:** Keep the voiceover continuous across every cut. Cut **in** on the exact start of the trigger clause/sentence (or right on a dramatic beat pause before a twist) and cut **out** on the exact start of the next visual-evidence clause.

### Minimal On-Screen Overlays During Host Shots
Keep host shots clean except for two purposeful overlay types:
* **Animated Subscribe / Like Card:** Placed in the lower-left or bottom-center during the Tier 1 Channel Intro CTA (~4–6s) and Mid-Roll CTA (~5–6s).
* **Minimal Anchor Text Callout:** Plain bold white text in the left negative space only for critical anchor facts (e.g., a data currency date like `CURRENT / OCTOBER 22` or a headline figure like `7.5 mag.`), held for ~2–3s.

---

## 5. Step-by-Step Editing Workflow for Claude

When the user provides a **talking human video**, an **edited footage video**, and a **transcript (or audio timestamps)**, follow this exact sequence:

1. **Map the Script Structure:** Identify the Cold Open, Channel Intro/CTA (~1:30–2:45), major chapters, Mid-Roll CTA (~75–90%), and Outro (last 20–30s).
2. **Tag All Trigger Candidates:** Scan the transcript for Tier 1 (mandatory), Tier 2 (medium narrative), and Tier 3 (micro-punch) lines.
3. **Apply Pacing Guardrails:**
   * Keep total host screen time within **15% – 26%** of total duration (adjusting for visual density).
   * Keep appearance frequency near **1.4 – 1.9 cuts per minute**.
   * Enforce a **minimum 3s B-roll gap** between consecutive host cuts (typical gap **12 – 45s**).
   * Never allow more than **90 – 130s** of uninterrupted B-roll without a host check-in; if a long explainer exceeds ~90s, insert a **2 – 4s Tier 3 micro-punch** on the nearest contrast, analogy, or transition sentence.
4. **Assign Scale & Overlays:**
   * The camera is automatic (Framing & Camera above); set only `face`.
   * Flag Subscribe/Like overlay timestamps on Intro and Mid-Roll CTAs.
5. **Output the Edit Plan:** Deliver a clean, timestamped **Cut Sheet / EDL** (and optional FFmpeg filtergraph or NLE XML/EDL if requested) using this schema:

| Cut # | Start | End | Dur (s) | Gap (s) | Tier / Trigger Type | Camera (auto) | Overlay | Exact Trigger Line (First 8–12 Words) |
| :---: | :---: | :---: | :---: | :---: | :--- | :--- | :--- | :--- |
| 01 | 00:00.0 | 00:06.0 | 6.0 | — | Tier 3: Cold-Open Hook | Wide (100%) | None | "Out of all the amazing wildlife..." |

---

## 6. Hard Guardrails (What NOT to Do)

* **Do NOT** use Picture-in-Picture (PiP), circular webcam cutouts, or split-screen host layouts.
* **Do NOT** cut to the host mid-sentence unless landing on a deliberate dramatic pause before a twist (`"And they found... [CUT] almost nothing."`).
* **Do NOT** leave the host on screen while reading raw multi-number statistics, reciting highlighted paper excerpts, or walking through a geographic map—cut back to edited footage immediately.
* **Do NOT** add dissolves, blends, hard zoom cuts or constant zoom motion on the host: locked-off framings, smooth eased moves between them.
* **Do NOT** place host cuts on a fixed metronome interval (e.g., "every 30 seconds"); every cut must align with a narrative or verbal trigger.
