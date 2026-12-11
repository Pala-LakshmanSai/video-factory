# 05 — Video styles: families, every style, shared rules

Snapshot 2026-12-10, from `packages/contract/src/styles.ts`, `renderer/styles/`, `engines/flat2d/`, `style-kits/`,
`samples/`, `docs/styles/*.md`, `~/.claude/skills/*/` (SKILL.md, style/BRAND.md, style/source.json, style/example/),
`node scripts/vf.mjs prefs` and `node scripts/vf.mjs status`. Live owner preferences override this file: always run
`node scripts/vf.mjs prefs [<style>]` (or the connector's `style_guide {style}`) before planning a video.
"Unclear" marks things the sources do not settle.

## 1. The style families

| Family | Where the code lives | How it renders | Count |
|---|---|---|---|
| **Registry styles** | `renderer/styles/<id>/` (tokens.json + one HTML per template, `window.__seek(t)` contract in `renderer/styles/README.md`), doc in `docs/styles/<id>.md`, registered in `packages/contract/src/styles.ts` | Factory scene plan (`scene_plan.json`) → headless Chromium engine (`renderer/engine/render.ts`) on RunPod; MCP `acquire_gpu {style:<id>}` → `submit_job` → previews → `approve` | 8 looks |
| **Kit / flat2d packages** | Kits in `style-kits/` (synced, not in git): `STICKMAN-EXPLAINER-KIT 2.md`, `DISCOVERY-DOCUMENTARY-KIT.md`, `POV-claude style.md`, `claude kurg.. style .md`, `citygrow-kit-guide.md`, `3d minecraft/`, `gta/`, `pov-rule-3d/`, each with `AUDIT*.md`. Shared 2D engine `engines/flat2d/` (looks: `stickman`, `gta`, `kurg`) | Per-video code package → `scripts/pack-style.mjs` → `upload_package` → registry style `custom` (docs/KIT_WORKFLOW.md, docs/ENGINE_FLAT2D.md). flat2d must pass `engines/flat2d/tools/qa.mjs` with 0 errors | used per video, not orderable looks on their own |
| **Skill styles** | `~/.claude/skills/<id>/` (synced by `vf`, not git): `SKILL.md` (steps), `style/BRAND.md` (measured bible), `style/PROMPTS.md` (Kie recipes, where used), `style/source.json` (sourcing rules), `style/example/` (finished sample edit), `style/fonts/`, `engine/` (`render.js`, `sound.js`, `lib/`), `scripts/` (`prepare_voice.mjs`, `kie.mjs`, `bundle.sh`, `check_setup.py`, often `metrics.py`/`round.sh`), `secrets/` | The skill's own engine (mostly Node + `@napi-rs/canvas` compositor driven by a per-video `edit.js` + `cues.js`) runs on a RunPod pod as registry style `footage` (`vf footage` → `acquire_gpu {style:"footage", voiceover:{none:true}}`); compute steps run as `vf stage` | 28 |
| Specials | `custom` (kit package), `footage` (skill render over a bundle), `stage` (pod compute, returns files) in `styles.ts` | — | 3 |

Why two families: registry styles are fixed templates (fast, cheap, same scene types every video); skill styles
are channel clones where every video needs its own cast/sets/footage/edit (docs/prompts/STYLE_CREATION.md step 2,
CHANNEL_CLONE.md step 2). New channel clones are built as skill styles.

Shared skills every skill style uses:
- `~/.claude/skills/vf-workflow/SKILL.md`: one chat runs the whole video (pref #194) in 4 stage subagents
  (plan → source → build → QA/deliver) joined by `<job>/HANDOFF.md`; audit on the 540p preview, `approve` once.
- `~/.claude/skills/vf-source/SKILL.md`: the ONE sourcing tool (GrowFaceless first, DVIDS/NASA/Commons/IA/LoC/Openverse,
  stock only as capped fallback ≤15 % `limits.json`); `scripts/source.py`, `ranges.py`, `gfd.mjs`, `dvids.py`,
  `commons.py`, `blind.py`. Each style's rules are data in its `style/source.json` (providers, licence, excerpt
  length, `growfaceless`, notes).

Every style has a sample: `samples/<id>.mp4` exists for all 36 orderable looks (8 registry + 28 skill);
`node scripts/vf.mjs samples` reported "36 style samples", none missing.

## 2. Registry styles (renderer/)

All are `status: "ready"` in `styles.ts`. Audio `voiceover` = TTS or the job's Drive audio. Input: voiceover/script
(a talking-head take goes through the host layer, docs/host/, like every style — pref #54/#160). Final mix -14 LUFS
(pref #72); per-style music balance is not stated in what I read (unclear).

| id | niche / topic | look in one line | templates | sources | kit / key files | sample |
|---|---|---|---|---|---|---|
| explainer | general teaching | warm off-white, dark ink, one blue accent, Inter, slide-up entrances; 16:9 + 9:16 | title, kinetic-text, b-roll-caption, list, quote, end-card | code only (optional data: image) | `renderer/styles/explainer/`, `docs/styles/explainer.md` | yes |
| bold-shorts | vertical shorts | black bg, white Bebas Neue caps, electric-yellow boxes, backOut pops | same 6 | code | `renderer/styles/bold-shorts/`, `docs/styles/bold-shorts.md` | yes |
| documentary | calm documentary | near-black, ivory Noto Serif, antique gold, letterbox, vignette, 1 s fades, push-in | same 6 | code + data: images | `renderer/styles/documentary/` | yes |
| stickman | stick-figure explainer | flat stick figures, hoodie hero, 2:1 letterbox, gold numbers, dark pills, cut per sentence; 16:9 only | hero, title, number, stages, photo | code (kit) | `renderer/styles/stickman/` (kit.js), kit `style-kits/STICKMAN-EXPLAINER-KIT 2.md` | yes |
| flatglow | Kurzgesagt-like science | flat vector, two-tone shading, glow/bloom, Poppins + Space Mono | title, scene, kinetic, diagram, list, end-card | code | `renderer/styles/flatglow/` (flatglow.js, kit.js); kit likely `style-kits/claude kurg.. style .md` (unclear) | yes |
| pov | "What if you ___ and couldn't stop?" | first-person low-poly three.js ride, stat HUD, italic Newsreader caption | journey, title, end-card | code (WebGL) | `renderer/styles/pov/`, kit `POV-claude style.md` / `pov-rule-3d/` | yes |
| blockworld | "What if you kept getting ___" episodes | blocky low-poly 3D, HUD counters, serif captions | episode | code; audio `episode-score` (pod makes the score, voiceover `{none:true}`) | `renderer/styles/blockworld/` (bundle.js, episode.html), kit likely `style-kits/3d minecraft/` (unclear) | yes |
| discovery | calm real-media doc, 55+ TV audience | graded archival photos, slow moves, gold-pin dark maps, then/now reveals, Noto Serif caps cards | title, chapter, photo, map, compare, quote, end | archival / PD photos (as data:) | `renderer/styles/discovery/` (discovery.js), kit `DISCOVERY-DOCUMENTARY-KIT.md` | yes |

## 3. Skill styles (~/.claude/skills/<id>/)

Columns: **Input** VO = voiceover/script; TH = owner talking-head take. Any style accepts a TH take (prefs #54,
#146, #160); in faceless styles the host is only a short accent (#159: hook 2-4 s, runs ≤ 5 s). **Mix**: every
final is -14 LUFS integrated, TP ≤ -1.5 dBTP (#72); the column gives the bed balance from prefs/BRAND.md.
**Key files** for all: `SKILL.md`, `style/BRAND.md` (doomsday: `style/STYLE-BIBLE.md`), `style/example/`,
`engine/render.js` + `engine/sound.js` (exceptions noted), refinement logs in `style-kits/_refine/<id>/<date>/`.
Every row has `samples/<id>.mp4`.

| id | niche / topic | look in one line | input | footage / picture sources | music / mix balance | notes, key prefs |
|---|---|---|---|---|---|---|
| agent-flappy | comedic history explainers (presidents, wars) | Flash-style big-head caricature puppets, stick limbs, saturated painted sets, suited animal host, ALL-CAPS stamps, 60 fps | VO | Kie stills (cast + sets, `style/PROMPTS.md`), engine stick limbs (`engine/lib/af.js`), archive portraits | presidents lists: no music, sparse literal SFX; war videos quiet bed ~22 dB under (#91) | #28, #91; `scripts/pace.py`, `metrics.py`; `style/geo` |
| atrium | history doc following one protagonist | low-budget stock-3D CG people, overcast grade, red extruded Blender titles + route, B/W archive bursts, yellow-highlit newspapers | VO | Kie CG stills + image-to-video, one Blender model per video on a GPU pod (`engine/blender/`), archive | loud dark mix, sub-drone ~5 LU under (#26) — conflicts with #110 (≥15 LU); which wins is unclear | #23, #26; `acquire_gpu compute:"gpu"` |
| aviation | air-accident documentaries | photoreal flight-sim footage + code overlays (title, crew capsules, route maps, blueprints, cockpit subtitles) | VO | flight-sim footage via yt-dlp/vf-source up to 4K60 into `~/AviationFootageLibrary` (`style/source.json`) | dark ambient score + realistic aviation SFX; bed ~15 dB under in calm parts, drops out for explanations (BRAND.md) | engine in `engine/edit/` parts (`part01.js`); sealed-run part renders; `style/SCRIPT-GUIDE.md` |
| born-in-lore | "live this character's whole life", 2nd person | 2D vector motion comic, cel-shaded puppets (chibi kids), tape tags, cork boards, blackletter chapter cards | VO | Kie puppets + `scripts/rig.mjs` cut-out arms, flat vector sets | score ~18 LU under (#33) | #33, #34, #36, #37 |
| coldfusion | tech/business/science doc | dark dimmed real footage, long 8-16 s holds + dissolves, thin coral Oswald figures, Playfair quotes, one CG hero model | VO | real footage first (NASA, archive, news/company b-roll via vf-source, YouTube #164), one Kie hero model, never AI faces | own downtempo/dark ambient ≥15 LU under, low-passed ~3 kHz, changes per section (#190) | #188-#190; own sting (never theirs) |
| consumer-exposed | "DON'T buy these N brands" countdowns | bright phone-shot grocery world, hands on unbranded packs, yellow NUMBER #N cards, whip/zoom smears | VO (faceless, #40) | Kie stills (one hero packshot per entry, unbranded) | dark bass bed 17 LU under (#49) | #40, #49, #50 |
| critical-latitude | geoscience / disaster explainers | warm cream paper: shaded-relief paper maps, white tag plates, cream boards, journal clippings, drone footage | VO (faceless #44; TH uses grid boards #64) | drone/nature footage, code maps (NASA SRTM + NOAA ETOPO bases per commit 72b655b), boards | music only under the cold open (~11 LU under), then dry voice + paper SFX (#46) | #44-#46, #64; `style/assets` |
| doomsday | Marvel/MCU theory commentary | full-screen official film/trailer footage, lime-yellow word captions, dialogue inserts, comic panels sparingly | VO | official MCU film/trailer/YouTube footage (exempt from #94, #147); comic panels ~1-2 % (#151) | dark music bed; 1-4 film dialogue lines at full level (#6); STYLE-BIBLE masters -18 LUFS but #72 says -14 (unclear which applies now) | no `engine/`; uses gta's `scripts/` (prepare_voice.py, footage/catalog.py); bible also in `style-kits/_styles/doomsday/` |
| englishman-in-new-york | political commentary, host-led | owner on one locked webcam framing ~72 %, white headline chyron, navy kicker, red-word name tags, soundbites between his lines | **TH only** | owner's take; PD government video (WH, House/Senate, DVIDS) and CC soundbites 15-30 s (#179) | no music (#181) | #179-#181; `engine/mix.js`; `scripts/metrics.py`, `round.sh` |
| fathom | investigative disaster/incident doc | museum scale-model resin dioramas with paint accents, teal relief maps, beige CRT explainer, black schematic boards | VO | Kie resin stills (hero models as refs) + few image-to-video, code maps (NASA SRTM via GIBS), archive in old-TV frames | dark ambient bed 13 LU under (#73) | reference build for CHANNEL_CLONE.md; #16, #73 |
| good-steward | money-saving / consumer / "N things" with host | owner host 20-28 % at 3-5 cuts/min, real footage every ~3-4 s, yellow-bracket stat tags, navy countdown numerals | **TH** | real video first (GrowFaceless/YouTube any licence #123, IA, Commons, NASA), real photos, AI stills ~10 % (#98, #200), code cards ≤10 % (#143) | **no music** (#88), voice + light SFX | pass mark 4 (#202); `style/FOOTAGE.md`, `HOST_ANALYSIS.md`, `HOST_FREQUENCY.md`, `AI_BROLL.md` |
| gta | GTA 6 news / guides | real GTA 6 trailer/gameplay cut fast with labels + stickman explainer (orange-jacket figure, navy boards) | VO | official Rockstar trailers + gameplay (how this squares with #94 is unclear; no exemption pref found) | no trailer music or game sound: voice + quiet SFX (BRAND.md) | no `engine/` (scripts + flat2d `gta` look); `style/approved-look`, `PROMPT-TEMPLATE.md` |
| inside-the-ranks-usa | US military justice / Army life | muted olive-cool DVIDS footage, red-bar lower thirds, navy contour boards built per beat, PART N titles | VO | DVIDS/US Army PD (`dvids.py`, #198) + YouTube #167; no AI pictures | dark bass underscore ~15-21 LU under (BRAND.md) | #148-#150, #167; `itr.js`, `style/library` |
| magnates-media | business / corporate-empire doc | AE-style motion graphics on charcoal grunge, brand-colour accents, keyed B&W cut-out figures, own mastheads | VO | code graphics + Kie cut-out figures; CC YouTube only per source.json; never real logos/outlets (#154) | bed ~20 LU under (#191) | #152, #154, #178, #191; `style/GRAMMAR.md`; `metrics.py`, `round.sh` |
| meidastouch | faceless US political news commentary | static navy flag set, one white-framed media window, articles with yellow highlighter, permanent news chyron | VO (faceless #39) | real news/hearing clips transformatively (#115), PD gov video first; never AI | voice only ~-12 LUFS balance, no music/SFX (#42) | #39, #41-#43, #115, #162 |
| neo | investigative "how did they find X" | teal-and-amber 3D reconstructions, faceless white figures (cyan/red roles), one hub set, sat maps, 2:1 bars | VO | Kie reconstruction + archive-look stills; never AI real people (#68) | dark bass score ~10 LU under, swells at title (BRAND.md) — vs #110 floor unclear | #67-#69, #74 |
| oversimplified | comedic animated history | Flash "tube" characters, flat vector sets, Gochi Hand dialogue, navy-sea maps, gag panels | VO | Kie sprites (one hero per character) + image-to-video mentioned in SKILL.md, code maps | music ~20 LU under, new cue per scene (#19) | #18, #19 |
| paper-style | money/business stories | round-head caricature cast, warm lamp-lit flat sets, typewriter cards, slow push-ins | VO | fully code-animated (`engine/` rig, 22 sets, ~70 props; `cast.js`), no Kie | music ~19 dB under, mixed by `scripts/mix_audio.py` (BRAND.md) | own renderer (not the shared chunk loop); sealed-run parts; `CAST-TEMPLATE.md` |
| steve-talks-food | food-danger countdowns | cream dot-grid / maroon boards with flat props, Anton caps, tilted photo cards, red countdown cards | VO or TH (#111, #130) | AI stills / PD-CC photos in cards (#108), never TV clips; code boards | dark pluck hip-hop bed 14-15 LU under, short SFX families (#139) | #106-#108, #111, #117, #126-#130, #139; `style/sfx`, `scripts/audio/` |
| tactical-genius | military history campaigns | seasonal shaded-relief campaign maps, NATO counters, commander standees, white arrows, newsreel bursts | VO | code maps; PD photos colourised once per commander (#25); PD newsreel | bed 18 LU under (#24) | #24, #25; `render.js qa` |
| the-good-steward | faceless household-tips countdowns | bright warm stock-commercial homes, gold 3D countdown numerals on pink bokeh, keyword pops | VO (faceless #38) | Kie stills + image-to-video (one hero product as ref), sepia vintage clips | no music under ~40 s hook, then light acoustic bed ~14.6 LU under (#48) | #38, #47, #48 |
| the-ruling-room | US court / legal news | full-frame court PDFs with yellow highlighter sweep, red tags, navy boards, Anton caps | VO | real filings, PD/CC footage + YouTube #168, ILLUSTRATION stills; no AI real people | **voice only**, no music/SFX (#158) | #157, #158, #168; `metrics.py`, `round.sh` |
| the-washington-chronicle | US politics / legal accountability | dark charcoal case-file set, bold serif caps with orange accents, count-up cards, salmon highlighter | VO | PD gov video/portraits (CC BY now barred by #203), AI ≤5 % places/objects (#121) | dark drone bed ~21 LU under, risers/booms on cards (#105) | #103-#105, #118, #121; `metrics.py` |
| toyautopsy | "deadliest products" countdowns | scrapbook: Polaroids, retro TVs, blister-pack countdown cards over cartoon hub rooms, Anton stamps | VO | PD agency video (CPSC/FDA/CDC/NASA), gov page screenshots (#96); AI stills/cards where nothing free | bed 15-16 LU under, never within 14 LU (#99, #127); 26-29 SFX/min | #20, #96, #97, #99, #127 |
| usa-counts | US elections data explainer | cream paper boards + dark slate 3D extruded state maps, one continuous canvas, L→R wipes | VO | code boards/maps; CC/PD photos and Pexels clips only inside cards; no AI (#182) | underscore ~30 LU under, soft swoosh on wipes (#184) | #182-#184; `metrics.py`, `round.sh` |
| washington-minutes | legal/political news | navy motion-graphics news desk, condensed white caps with yellow keyword, torn-paper documents, court-audio cards | VO | PD/CC photos, PD federal soundbites 12-20 % (#122), labelled AI ILLUSTRATION cards | mostly voice alone, underscore ~35 LU under (#102) | #100-#102, #119, #120, #122 |
| wendover-productions | logistics / geography / economics explainer | real PD footage with 0.4 s dissolves, flat satellite maps with salmon routes, greyed sea boards, fleet silhouettes | VO | DVIDS/NASA/US gov first (#199), GrowFaceless/YouTube, Pexels/Pixabay | soft bass ambient bed ~19 LU under (BRAND.md) | #185-#187, #199; own sting at 0 s |
| wonny | Chinese/Korean internet-trend reaction | host at desk mic intercut ~every 1.8 s with real vertical posts over blur, red boxes, ungraded phone colour | **TH** (or VO/script) | real Douyin/XHS/Weibo/Bilibili posts as fair-use 1-6 s excerpts (#131, #135); zero AI | no music bed; SFX only (`style/sfx`) | host layer strict (#144); `style/SOURCING.md` |

Other skills in `~/.claude/skills` are not styles (caveman*, ponytail*, align-images, cut-silences,
youtube-video-style-analyze, etc.). `vf status` "server roots" lists what syncs.

## 4. Shared rules every style obeys (global prefs, `node scripts/vf.mjs prefs`)

Visual
- **#1 Layout (blocker):** no two infographics/texts overlap; everything inside the safe area, never under letterbox
  bars; text contrast ≥ 4.5:1, solid plate on light/busy backgrounds. flat2d enforces it in
  `engines/flat2d/tools/qa.mjs`; skill engines have `render.js qa`.
- **#92 Text boxes (blocker):** plate sized from measured ink bounds, text centred both axes with equal padding
  (±4 px), never touching the edge, no heavy/offset shadow; check every text card on a still and in the render audit.
- **#2 Uniqueness:** a style is a look, not a cast — new characters, props, sets per video (Part 2 of a series excepted).
- **#114 Picture-source mix:** measure the reference's mix (real footage / photos / archive / documents / drawn /
  3D / AI) and match it; never AI where the reference uses real footage; write it in BRAND.md.
- **#95 Quality:** replacements must be as accurate and strong: sharp, ≥720p, well framed, no watermarks, era-correct.
- **#204:** every clip fetched at 1080p (720p if none); never under 720 lines.
- **#202:** shot accuracy checks pass at ≥3/5 (good-steward ≥4).

Copyright and sourcing
- **#94:** only PD, licensed stock (Pexels/Pixabay/Unsplash), NASA, own graphics, own music, AI stills; never TV/news/
  film/trailer/game footage, company ads, copyrighted songs, unlicensed archive.org. Fair use only when commenting on
  that exact item. Exceptions: doomsday (#147), meidastouch (#115), wonny (#131), good-steward (#123).
- **#164 / #177:** any YouTube video may be used; CC first; a standard-licence clip is a 1-6 s excerpt with zoom + slight
  grade baked by `source.py get` plus an animated overlay in the style's own look.
- **#203 No credits anywhere (overrides every earlier credit rule):** no on-screen credit tags/chips/channel names, no
  credits.txt; therefore no CC BY / BY-SA sources (only PD, CC0, stock, own, AI, transformed YouTube excerpts).
  Older prefs/docs that say "credited" (e.g. #96, #101, #104, #164, #179, #182, the CLAUDE.md copyright paragraph)
  are superseded on this point.
- **#197 / #204:** GrowFaceless through `vf-source` is the main and only sourcing app (with its yt-dlp fallback);
  stock only as fallback for generic beats; DVIDS/NASA stay allowed for wendover-productions and inside-the-ranks-usa
  (#198, #199). **#166 / #170:** transcript first for speech sources, parallel requests, real links only.

AI imagery and cost
- **#65 / #66:** Kie stills = `nano-banana-2-1` at 1K only; reword refused prompts, never a pricier model.
- **#70:** cheapest that still looks good: code / engine / Blender / existing assets first; motion = free code camera
  moves; paid image-to-video only for listed hero shots. **#71:** never AI video below 720p (Seedance 1.0 Pro Fast
  cheapest allowed).
- **#116:** no cost approval up to $15/video (no AI footage) or $30 (AI footage).

Audio
- **#72:** final mix -14 LUFS integrated, TP ≤ -1.5 dBTP; style bed rules set only the internal balance.
- **#110:** bed ≥ ~15 LU under the voice on average, never within ~10 LU in any 3 s window of speech.
- **#84:** music only our own Suno tracks (sound library `music/own/`, `library.json`) or owner-licensed `user/`;
  never Scott Buckley or any CC/royalty-free library (Content ID claims).
- **#81:** voice (or opening sound) within 2 s of frame 0. **#192:** every VO/take is raw — `vf stage clean` first.

Talking-head layer (any style): #54/#146 intake defaults (full screen, medium pacing), #55/#56 host at frame 0,
#61 hard cuts on whole frames, no piece < 0.8 s, #156 one locked framing, #159 faceless styles: host as short accent,
#160 host always appears when given, #109 cloned styles specify the host layer measured. Docs: `docs/host/README.md`,
`FULLSCREEN.md`, `CORNER.md`, `scripts/host.py check`.

Compute and delivery: #124/#112/#196 everything on RunPod (GPU for GPU work), Mac only orchestrates; #3 one GPU job
per video; #169 skill engines use the shared chunk cache (`H.renderChunks`, `VF_CHUNKS`); #12 final into
`~/Downloads/<title>.mp4`; #194 run start to finish without stopping; #201 ~2 h target per video.

## 5. Gaps / unclear
- Which pref wins where a style bible sets a bed closer than #110 allows (atrium ~5 LU, neo ~10 LU, critical-latitude
  cold open ~11 LU) — the bibles predate #110 in places.
- doomsday's -18 LUFS master in STYLE-BIBLE vs #72's -14.
- gta uses official Rockstar trailers; no explicit exemption from #94 was found.
- Exact kit → registry-style mapping for flatglow and blockworld.
- Registry styles' music balance (not in docs read here).
