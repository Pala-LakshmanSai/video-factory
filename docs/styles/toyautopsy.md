> **Copyright and YouTube policy (owner prefs #94, #95, a BLOCKER):** never put copyrighted third-party content in a
> video. Use only verified public domain, Creative Commons that allows commercial use and changes (CC BY / BY-SA / CC0,
> uploader owns it, credited), licensed stock (Pexels, Pixabay, Unsplash), NASA, our own drawn graphics, our own music
> (pref #84) and AI stills. Never a standard-licence YouTube clip, TV/news/film/trailer/game footage, a company's ad or
> promo, a copyrighted song, or an archive.org item without a clear PD/CC licence. Only exception: fair use where the
> video comments on that exact item, a few seconds, credited, recorded with the reason. Follow YouTube's copyright and
> reused-content policies: the video must be our own original, transformative work (our narration, our edit, our
> graphics), never a re-upload or compilation of others' material, so it stays monetizable and free of Content ID
> claims. Where no free footage exists, use a drawn card or an AI still; never lower quality to comply (pref #95).

## Sound (owner pref #97, measured on 8 reference videos 2026-12-04)
Final mix -14.2 LUFS. Voice -14.3 LUFS; music+sfx bed 15-16 LU under it (about -29.6 LUFS; the reference range is 10.5-16.4 LU, but the owner found 13 LU overpowered the voice), ducking
only ~4 dB under speech, full bass and bright top (bed vs 250-1k Hz: +17/+16/+9 dB lows, -9/-17 dB highs), music level
changes by section (upbeat louder, somber quieter), ~26-29 sound effects per minute, never more (whoosh on 1 of 2 cuts) (whooshes on cuts, shutter, page turn,
pops). Strict voice floor: the bed never comes within 14 LU of the voice anywhere the voice talks (`gapMin: 14`, enforced every 0.1 s by the skill's sound.js; whole-video check `scripts/audio/floor.sh`: under 1 s of speech below 12 LU). Every mix is measured with the skill's demucs check (`scripts/audio`) and must fall in the reference range.
Exact settings: the skill's SKILL.md "Sound levels".
