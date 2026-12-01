#!/usr/bin/env python3
"""Talking-head host over any style's video (docs/host/README.md).

  python3 host.py plan <raw.mp4> <edl.json> [--pacing tight|medium|loose]   raw take -> what to cut (whisper)
  python3 host.py cut <raw.mp4> <edl.json> <host.mp4>          render the cleaned host video (pod)
  python3 host.py check <cuts.json> [--length S] [--host host.mp4]   cut sheet + rules (host.mp4 next to cuts.json by default)
  python3 host.py compose <broll.mp4> <host.mp4> <cuts.json> <out.mp4>   (refuses flicker, scans its output)
  python3 host.py scan <video.mp4> [cuts.json]                 flash check on a render (host windows only with cuts.json)

cuts.json:
  {"mode": "full" | "corner",
   "corner": {"pos": "br", "w": 0.30},                        # corner mode only (defaults shown)
   "segments": [{"start": 12.3, "end": 18.1, "tier": "2 pivot", "line": "Which brings us to...",
                 "scales": [[12.3, 1.0], [15.6, 1.2]]}],      # full mode: hard zoom cuts, [time, scale]
   "overlays": [{"t0": 4.0, "t1": 9.0, "png": "ov/stat.png"}]}  # drawn OVER the host (full-frame transparent PNGs,
                                                                  # path relative to cuts.json), 0.25 s fades
Raw host video first goes through plan + cut: pauses trimmed to the pacing's length (medium when none is given),
retakes removed (a line said again after a pause: the first try is cut, the last one kept). plan needs whisper-cli
and WHISPER_MODEL (run it on a pod: `vf stage clean`). Then the clean host.mp4 is the voiceover for everything after.
Jump cuts: cut() tags host.mp4 with its join times; check and compose put a 100/120 % zoom toggle on every join inside a
host window (planned zoom changes within 0.5 s of one move onto it) and refuse any two picture cuts closer than 0.5 s,
so a join never flickers next to a zoom or a host in/out cut. Plan keeps no piece under 0.8 s between two joins.
Times are in the style video's timeline. The style video's own audio is kept; the host picture is lined up with it
per segment by cross-correlating the host's audio against the style video's audio (numpy), so a style that shifts
the voice (inserted pauses, a trimmed head) still lands lip-sync.
"""
import json, os, statistics, subprocess, sys

W, H, FPS = 1920, 1080, 30
SAFE = 96  # owner layout rule: everything >= 96 px inside the frame
GAP = 0.5  # no two visible picture cuts (host in/out, zoom change, jump cut at a clean join) closer than this: flicker
MIN_PIECE = 0.8  # clean stage: no kept piece shorter than this between two joins (two jump cuts in a row)


def load(path):
    c = json.load(open(path))
    c.setdefault("mode", "full")
    segs = sorted(c.get("segments", []), key=lambda s: s["start"])
    for s in segs:
        assert s["end"] > s["start"], f"segment ends before it starts: {s}"
        s.setdefault("scales", [[s["start"], 1.0]])
        s["scales"] = sorted(([max(s["start"], t), k] for t, k in s["scales"]), key=lambda x: x[0])
        s["scales"][0][0] = s["start"]
    for a, b in zip(segs, segs[1:]):
        assert b["start"] >= a["end"], f"segments overlap at {b['start']}"
    c["segments"] = segs
    return c


def joins_of(host):
    """Jump-cut times in the clean host video (host timeline): from the 'vf_joins' tag cut() writes, else edl.json
    next to the (real) host file."""
    try:
        tag = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format_tags=comment", "-of", "json", host],
                                        capture_output=True, text=True).stdout or "{}").get("format", {}).get("tags", {}).get("comment", "")
        if tag.startswith("vf_joins:"):
            return [float(x) for x in tag[9:].split(",") if x]
    except (OSError, ValueError):
        pass
    edl = os.path.join(os.path.dirname(os.path.realpath(host)), "edl.json")
    if os.path.exists(edl):
        return keep_joins(json.load(open(edl))["keep"])
    return None


def keep_joins(keep):
    n, out = 0, []  # in whole frames: cut() renders each piece as round(dur * FPS) frames
    for a, b in keep[:-1]:
        n += round((b - a) * FPS)
        out.append(n / FPS)
    return out


def picture(c, joins, offs=None):
    """Full mode: put a zoom toggle (100 % <-> 120 %) on every jump cut inside a host window, so each one reads as a
    punch-in, and drop planned zoom changes that sit within GAP of one. Then list what still flickers: visible cuts
    closer than GAP (a join near a host in/out point, two joins close together)."""
    bad, F = [], lambda t: round(t * FPS)  # compared in whole frames
    for n, s in enumerate(c["segments"]):
        off = offs[n] if offs else 0.0
        js = [j - off for j in joins or [] if s["start"] - GAP < j - off < s["end"] + GAP]
        inner = [j for j in js if F(s["start"]) < F(j) < F(s["end"])]
        for j in inner:  # exactly at a host in/out frame the cut to/from b-roll hides the join; a frame off shows it
            if j - s["start"] < GAP or s["end"] - j < GAP:
                bad.append(f"jump cut at {ts(j)} is {min(j - s['start'], s['end'] - j):.2f} s from the host "
                           f"{'in' if j - s['start'] < GAP else 'out'} point {ts(s['start'] if j - s['start'] < GAP else s['end'])}: "
                           f"put the host edge (and the style video's cut) exactly on {j:.3f} or {GAP} s away from it")
        if c["mode"] == "full" and inner:
            marks = [m for m in s["scales"] if not any(abs(m[0] - j) < GAP for j in inner) or m[0] == s["start"]]
            for j in inner:
                k = [m for m in marks if m[0] <= j][-1][1]
                marks.append([j, 1.2 if k == 1.0 else 1.0])
                marks.sort(key=lambda m: m[0])
            s["scales"] = marks
        ev = sorted({round(t, 3) for t in [s["start"], s["end"]] + inner + [t for t, _ in s["scales"]]})
        for a, b in zip(ev, ev[1:]):
            if b - a < GAP - 1e-6:
                bad.append(f"two picture cuts {b - a:.2f} s apart at {ts(a)} ({a:.3f} / {b:.3f}): flicker (min {GAP} s)")
    return bad


def ts(t):
    return f"{int(t // 60):02d}:{t % 60:04.1f}"


def check(c, length):
    """Print the cut sheet and the pacing numbers; return the list of rule breaks (full mode: docs/host/FULLSCREEN.md)."""
    segs, bad = c["segments"], []
    print("| Cut | Start | End | Dur | Gap | Tier | Scales | Line |\n|---|---|---|---|---|---|---|---|")
    prev = 0.0
    for i, s in enumerate(segs, 1):
        d = s["end"] - s["start"]
        sc = " > ".join(f"{k:.0%}@{t - s['start']:.1f}s" for t, k in s["scales"])
        gap = "-" if i == 1 else f"{s['start'] - prev:.1f}"
        print(f"| {i:02d} | {ts(s['start'])} | {ts(s['end'])} | {d:.1f} | {gap} | "
              f"{s.get('tier', '')} | {sc} | {s.get('line', '')[:60]} |")
        prev = s["end"]
    if not segs:
        return ["no host segments"]
    length = length or segs[-1]["end"]
    durs = [s["end"] - s["start"] for s in segs]
    gaps = [b["start"] - a["end"] for a, b in zip(segs, segs[1:])]
    edge = [segs[0]["start"], length - segs[-1]["end"]]
    share, per_min = sum(durs) / length, len(segs) / (length / 60)
    print(f"\nlength {length:.1f} s, {len(segs)} host cuts, host {share:.0%} of runtime, {per_min:.2f} cuts/min, "
          f"median clip {statistics.median(durs):.1f} s, median gap {statistics.median(gaps) if gaps else 0:.1f} s, "
          f"longest b-roll run {max(gaps + edge):.1f} s")
    first = segs[0]
    if first["start"] > 0.5 / FPS or not 25 <= first["end"] <= 35:
        bad.append(f"intro: the video opens on the host (frame 0) and stays on it for about 30 s (25-35 s), "
                   f"got {ts(first['start'])}-{ts(first['end'])} (pref #55)")
    if c.get("_joins") is None:
        bad.append("jump cuts unknown: put cuts.json next to the clean host.mp4 (or its edl.json) so the joins can be checked")
    else:
        bad += picture(c, c["_joins"])
    if c["mode"] != "full":
        return bad
    # pacing benchmarks are measured after the intro
    intro_end = first["end"] if first["start"] <= 0.5 / FPS else 0.0
    rest = [s for s in segs if s["start"] >= intro_end - 0.01 and s is not first]
    rlen = max(1.0, length - intro_end)
    durs = [s["end"] - s["start"] for s in rest] or [0.0]
    share, per_min = sum(durs) / rlen, len(rest) / (rlen / 60)
    print(f"after the intro: host {share:.0%} of {rlen:.0f} s, {per_min:.2f} cuts/min")
    short = sum(d <= 4 for d in durs) / max(1, len(durs))
    print(f"short <=4 s {short:.0%}, medium 5-12 s {sum(4 < d <= 12 for d in durs) / max(1, len(durs)):.0%}, "
          f"long >=15 s {sum(d >= 15 for d in durs) / max(1, len(durs)):.0%}")
    if rlen >= 90 and not 0.13 <= share <= 0.28: bad.append(f"host share after the intro {share:.0%} (rule 15-26 %)")
    if rlen >= 180 and not 1.2 <= per_min <= 2.1: bad.append(f"{per_min:.2f} host cuts/min (rule 1.4-1.9)")
    for a, b in zip(segs, segs[1:]):
        if b["start"] - a["end"] < 3: bad.append(f"b-roll gap {b['start'] - a['end']:.1f} s before {ts(b['start'])} (min 3 s)")
    runs = [(segs[0]["start"], 0.0)] + [(b["start"] - a["end"], a["end"]) for a, b in zip(segs, segs[1:])] + [(length - segs[-1]["end"], segs[-1]["end"])]
    for g, at in runs:
        if g > 130: bad.append(f"{g:.0f} s of b-roll from {ts(at)} (hard ceiling 130 s; add a 2-4 s micro-punch)")
    for s in segs:
        marks = [t for t, _ in s["scales"]] + [s["end"]]
        for x, y in zip(marks, marks[1:]):
            if y - x > 10.5: bad.append(f"static host hold {y - x:.1f} s at {ts(x)} (max 10 s: alternate 100 % / 115-125 %)")
        for t, k in s["scales"]:
            if k != 1.0 and not 1.15 <= k <= 1.25: bad.append(f"scale {k} at {ts(t)} (use 1.0 or 1.15-1.25)")
    return bad


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration",
                          "-of", "json", path], capture_output=True, text=True, check=True).stdout
    j = json.loads(out)
    return j["streams"][0]["width"], j["streams"][0]["height"], float(j["format"]["duration"])


def pcm(path, rate=4000):
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-map", "0:a:0", "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def offsets(c, broll, host, rate=4000, search=30.0):
    """Per segment: host time = style time + offset (seconds, frame-rounded), found by FFT cross-correlation."""
    import numpy as np
    a, b = pcm(broll, rate), pcm(host, rate)
    out = []
    for s in c["segments"]:
        lo, hi = max(0.0, s["start"] - 1), s["end"] + 1
        x = a[int(lo * rate):int(hi * rate)]
        b0 = max(0, int((lo - search) * rate))
        y = b[b0:int((hi + search) * rate)]
        if len(x) < rate or len(y) < len(x) or np.abs(x).max() < 1e-3:
            out.append(0.0)
            continue
        n = 1 << int(np.ceil(np.log2(len(x) + len(y))))
        r = np.fft.irfft(np.fft.rfft(y, n) * np.conj(np.fft.rfft(x, n)), n)[: len(y) - len(x) + 1]
        peak = int(np.argmax(r))
        norm = np.sqrt((x * x).sum() * np.convolve(y * y, np.ones(len(x)), "valid")[peak]) or 1
        off = (b0 + peak) / rate - lo
        if r[peak] / norm < 0.3:  # weak match (music-heavy window): fall back to the same time
            print(f"  segment {ts(s['start'])}: weak audio match ({r[peak] / norm:.2f}), using offset 0", file=sys.stderr)
            off = 0.0
        out.append(round(off * FPS) / FPS)
    return out


def compose(broll, host, cuts, out):
    c = load(cuts)
    hw, hh, hdur = probe(host)
    offs = offsets(c, broll, host)
    print("host offsets (s):", sorted(set(offs)))
    joins = joins_of(host)
    if joins is None:
        sys.exit("compose: the host's jump cuts are unknown (no vf_joins tag, no edl.json): re-run host.py cut")
    bad = picture(c, joins, offs)
    if bad:
        sys.exit("compose refused, the picture would flicker:\n- " + "\n- ".join(bad))
    if c["mode"] == "full":
        # cover the frame when the host shot is landscape-ish, else fit it over its own blur (phone video)
        def look(k):
            if hw / hh >= 1.3:
                sw, sh = int(W * k), int(H * k)
                return (f"scale={sw}:{sh}:force_original_aspect_ratio=increase,"
                        f"crop={W}:{H}:(iw-{W})/2:(ih-{H})*0.4,setsar=1")
            return (f"split[f][b];[b]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=30:3[bb];"
                    f"[f]scale=-2:{int(H * k)},crop='min(iw,{W})':'min(ih,{H})':(iw-ow)/2:(ih-oh)*0.4[ff];[bb][ff]overlay=(W-w)/2:(H-h)/2,setsar=1")
        pos = "0:0"
    else:
        cw = c.get("corner", {}).get("w", 0.30)
        bw, bh = int(W * cw) // 2 * 2, int(W * cw * 9 / 16) // 2 * 2
        p = c.get("corner", {}).get("pos", "br")
        x = SAFE if p[1] == "l" else W - SAFE - bw
        y = SAFE if p[0] == "t" else H - SAFE - bh
        r, line = 22, 6

        def look(k):
            # white-rimmed rounded box (rim = solid plate against busy b-roll)
            return (f"scale={bw - 2 * line}:{bh - 2 * line}:force_original_aspect_ratio=increase,crop={bw - 2 * line}:{bh - 2 * line},"
                    f"pad={bw}:{bh}:{line}:{line}:white,format=yuva420p,"
                    f"geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':"
                    f"a='if(gt(abs(X-{bw}/2),{bw}/2-{r})*gt(abs(Y-{bh}/2),{bh}/2-{r}),"
                    f"if(lte(hypot(abs(X-{bw}/2)-({bw}/2-{r}),abs(Y-{bh}/2)-({bh}/2-{r})),{r}),255,0),255)'")
        pos = f"{x}:{y}"
    # one host input per distinct offset; within it one look per scale; overlays switched by enable windows
    groups = {}
    for s, off in zip(c["segments"], offs):
        marks = s["scales"] + [[s["end"], None]]
        for (t0, k), (t1, _) in zip(marks, marks[1:]):
            groups.setdefault(off, {}).setdefault(k if c["mode"] == "full" else 1.0, []).append((t0, t1))
    args, fg, last, i = ["-i", broll], [], "0:v", 1
    for off, by_k in groups.items():
        args += ["-i", host]
        ks = list(by_k)
        shift = f"trim=start={off:.4f},setpts=PTS-STARTPTS" if off >= 0 else f"setpts=PTS-STARTPTS+{-off:.4f}/TB"
        fg.append(f"[{i}:v]{shift},fps={FPS}" + (f",split={len(ks)}" if len(ks) > 1 else "") + "".join(f"[h{i}_{j}]" for j in range(len(ks))))
        for j, k in enumerate(ks):
            # whole frames, edges half a frame off: a window starting on a frame never misses it to float rounding
            en = "+".join(f"between(t,{(round(a * FPS) - 0.5) / FPS:.4f},{(round(b * FPS) - 0.5) / FPS:.4f})" for a, b in by_k[k])
            fg.append(f"[h{i}_{j}]{look(k)}[l{i}_{j}]")
            fg.append(f"[{last}][l{i}_{j}]overlay={pos}:eof_action=pass:enable='{en}'[v{i}_{j}]")
            last = f"v{i}_{j}"
        i += 1
    base = os.path.dirname(os.path.abspath(cuts))
    for o in c.get("overlays", []):  # graphics over the host: full-frame transparent PNGs with short fades
        args += ["-loop", "1", "-framerate", str(FPS), "-t", f"{o['t1'] + 0.5:.3f}", "-i", os.path.join(base, o["png"])]
        f = 0.25
        fg.append(f"[{i}:v]format=rgba,fade=t=in:st={o['t0']:.3f}:d={f}:alpha=1,fade=t=out:st={o['t1'] - f:.3f}:d={f}:alpha=1[o{i}]")
        fg.append(f"[{last}][o{i}]overlay=0:0:eof_action=pass:enable='between(t,{o['t0']:.3f},{o['t1']:.3f})'[w{i}]")
        last, i = f"w{i}", i + 1
    threads = os.environ.get("VF_THREADS", "0")
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args, "-filter_complex", ";".join(fg), "-map", f"[{last}]", "-map", "0:a?",
           "-c:v", "libx264", "-preset", os.environ.get("HOST_PRESET", "veryfast"), "-crf", "18", "-pix_fmt", "yuv420p", "-threads", threads, "-c:a", "copy", "-movflags", "+faststart", out]
    subprocess.run(cmd, check=True)
    flashes = flicker_scan(out, [(x["start"], x["end"]) for x in c["segments"]])
    if flashes:
        sys.exit(f"compose: {out} has single-frame flashes at {', '.join(ts(t) + f' ({t:.3f})' for t in flashes)} (pref #57)")
    print(f"wrote {out} (flicker scan clean)")


def flicker_scan(path, windows=None, big=6.0, short=0.4):
    """Two picture cuts closer than `short` s (a flash, or a zoom and a jump cut stacked), around host windows
    when given (b-roll's own fast motion is not judged). Bare jump cuts change too little to see here: picture()
    prevents those by construction."""
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-an", "-vf", "scale=160:-1,format=gray,tblend=all_mode=difference,"
                          "signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-f", "null", "-"],
                         capture_output=True, text=True, check=True).stdout
    import re
    t = [float(x) for x in re.findall(r"pts_time:([\d.]+)", out)]
    y = [float(x) for x in re.findall(r"YAVG=([\d.]+)", out)]
    cuts = [a for a, d in zip(t, y) if d > big]
    near = lambda x: windows is None or any(s - short <= x <= e + short for s, e in windows)
    return [a for a, b in zip(cuts, cuts[1:]) if b - a < short and (near(a) or near(b))]

# ---------------------------------------------------------------- raw take clean-up (pauses + retakes)
PACING = {"tight": 0.18, "medium": 0.35, "loose": 0.6}  # longest pause kept, seconds


def silences(path, d=0.12, noise=-38):
    err = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-i", path, "-map", "0:a:0", "-af", f"silencedetect=n={noise}dB:d={d}",
                          "-f", "null", "-"], capture_output=True, text=True).stderr
    st = [float(x) for x in __import__("re").findall(r"silence_start: ([\d.]+)", err)]
    en = [float(x) for x in __import__("re").findall(r"silence_end: ([\d.]+)", err)]
    return list(zip(st, en + [probe_dur(path)] * (len(st) - len(en))))


def probe_dur(path):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                                capture_output=True, text=True, check=True).stdout)


def norm(w):
    return "".join(ch for ch in w.lower() if ch.isalnum() or ch == "'")


def transcribe_chunks(raw, chunks, work):
    """Whisper each speech chunk on its own (one model load), so every take gets its own text: on a whole take
    whisper writes a repeated line once and smears the word times over both tries."""
    import wave
    v16 = os.path.join(work, "v16.wav")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", v16], check=True)
    src = wave.open(v16)
    files = []
    for n, (a, b) in enumerate(chunks):
        src.setpos(int(a * 16000))
        f = os.path.join(work, f"c{n:04d}.wav")
        with wave.open(f, "w") as o:
            o.setnchannels(1), o.setsampwidth(2), o.setframerate(16000)
            o.writeframes(src.readframes(int((b - a + 0.1) * 16000)) + b"\0\0" * 3200)  # 0.2 s tail of silence
        files.append(f)
    model = os.environ.get("WHISPER_MODEL") or os.path.expanduser("~/.whisper-models/ggml-large-v3-turbo.bin")
    args = ["whisper-cli", "-m", model, "-mc", "0", "-oj", "-np", "-t", os.environ.get("VF_THREADS", "8")]
    for f in files:
        args += ["-f", f]
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return [" ".join(seg["text"].strip() for seg in json.load(open(f + ".json"))["transcription"]).strip() for f in files]


def plan(raw, edl, pacing="medium"):
    keep_pause = PACING[pacing]
    dur, sil = probe_dur(raw), silences(raw)
    # speech chunks = the stretches between pauses of >= 0.25 s (a retake almost always starts after one)
    edges, t = [], 0.0
    for s, e in sil:
        if e - s >= 0.25:
            if s - t >= 0.2:
                edges.append([t, s])
            t = e
    if dur - t >= 0.2:
        edges.append([t, dur])
    work = edl + ".chunks"
    os.makedirs(work, exist_ok=True)
    prev = json.load(open(edl)).get("chunks", []) if os.path.exists(edl) else []
    if [[round(a, 2), round(b, 2)] for a, b in edges] == [c[:2] for c in prev]:
        texts = [c[2] for c in prev]  # same take, same chunks: reuse the transcripts (re-plan after a rule change)
    else:
        texts = transcribe_chunks(raw, edges, work)
    ws = [[norm(x) for x in tx.split() if norm(x)] for tx in texts]
    cuts, log, n = [], [], 0
    while n < len(edges):  # retake: a later chunk (within 20 s, <= 4 chunks on) starts with this chunk's first words
        hit = None
        for m in range(n + 1, min(n + 5, len(edges))):
            if edges[m][0] - edges[n][1] > 20:
                break
            k = min(3, len(ws[n]))
            # same first words (3, or all of a shorter try), or a short false start (<= 4 words) that the very next
            # chunk restarts with its first two words ("And what action?" -> "And what happens when...")
            if (k and ws[m][:k] == ws[n][:k]) or (m == n + 1 and 2 <= len(ws[n]) <= 4 and ws[m][:2] == ws[n][:2]):
                hit = m
                break
        if hit is None:
            n += 1
            continue
        cuts.append([edges[n][0], edges[hit][0], "retake"])
        log.append({"cut": [round(edges[n][0], 2), round(edges[hit][0], 2)], "dropped": " / ".join(texts[n:hit]), "kept": texts[hit]})
        n = hit  # the kept take may itself be retried again
    for s, e in sil:  # pauses: keep at most keep_pause (head/tail of the take trimmed too)
        if s <= 0.05:
            cuts.append([0.0, max(0.0, e - 0.15), "edge"])
        elif e >= dur - 0.05:
            cuts.append([s + 0.4, dur, "edge"])
        elif e - s > keep_pause:
            cuts.append([s + keep_pause / 2, e - keep_pause / 2, "pause"])
    cuts = sorted(c for c in cuts if c[1] - c[0] > 0.02)
    while True:
        merged = []
        for a, b, kind in cuts:
            if merged and a <= merged[-1][1] + 0.08:
                merged[-1][1] = max(merged[-1][1], b)
                merged[-1][2] = "retake" if "retake" in (kind, merged[-1][2]) else merged[-1][2]
            else:
                merged.append([a, b, kind])
        keep, t = [], 0.0
        for a, b, _ in merged:
            if a - t > 0.08:
                keep.append([round(t, 3), round(a, 3)])
            t = max(t, b)
        if dur - t > 0.08:
            keep.append([round(t, 3), round(dur, 3)])
        # a piece shorter than MIN_PIECE between two joins = two jump cuts in a row (flicker): keep the pause before
        # or after it uncut instead (the longer piece wins), never a retake cut
        short = [(a, b) for a, b in keep[1:-1] if b - a < MIN_PIECE]
        drop = None
        for a, b in short:
            side = [m for m in merged if m[2] == "pause" and (abs(m[1] - a) < 0.01 or abs(m[0] - b) < 0.01)]
            if side:
                drop = min(side, key=lambda m: m[1] - m[0])
                break
        if drop is None:
            break
        cuts = [x for x in cuts if not (x[2] == "pause" and drop[0] <= x[0] and x[1] <= drop[1])]
    keep = [[a, round(a + round((b - a) * FPS) / FPS, 4)] for a, b in keep]  # whole frames: joins land on frames
    json.dump({"pacing": pacing, "keep": keep, "retakes": log, "chunks": [[round(a, 2), round(b, 2), tx] for (a, b), tx in zip(edges, texts)]},
              open(edl, "w"), indent=1)
    new = sum(b - a for a, b in keep)
    print(f"pacing {pacing} (pauses <= {keep_pause} s): {dur:.1f} s raw -> {new:.1f} s clean, {len(keep)} pieces, {len(log)} retakes")
    for r in log:
        print(f"  cut {r['cut'][0]:.2f}-{r['cut'][1]:.2f}  dropped: {r['dropped'][:70]}  | kept: {r['kept'][:50]}")
    print(f"wrote {edl} (check the retakes; edit 'keep' if one is wrong, then: host.py cut)")


def cut(raw, edl, out):
    keep = json.load(open(edl))["keep"]
    fg, cat = [], ""
    for n, (a, b) in enumerate(keep):
        f = min(0.006, (b - a) / 4)  # tiny audio fades: no clicks at the joins
        fg.append(f"[0:v]trim={a}:{b},setpts=PTS-STARTPTS,fps={FPS}[v{n}];"
                  f"[0:a]atrim={a}:{b},asetpts=PTS-STARTPTS,afade=t=in:d={f},afade=t=out:st={b - a - f:.4f}:d={f}[a{n}]")
        cat += f"[v{n}][a{n}]"
    script = ";".join(fg) + f";{cat}concat=n={len(keep)}:v=1:a=1[v][a]"
    fgf = out + ".filter.txt"
    open(fgf, "w").write(script)
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", raw, "-filter_complex_script", fgf, "-map", "[v]", "-map", "[a]",
                    "-c:v", "libx264", "-preset", os.environ.get("HOST_PRESET", "veryfast"), "-crf", "18", "-pix_fmt", "yuv420p",
                    "-threads", os.environ.get("VF_THREADS", "0"), "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-metadata", "comment=vf_joins:" + ",".join(f"{j:.3f}" for j in keep_joins(keep)),
                    "-movflags", "+faststart", out], check=True)
    os.remove(fgf)
    print(f"wrote {out} ({probe_dur(out):.1f} s)")


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["check"] and len(a) >= 2:
        length = float(a[a.index("--length") + 1]) if "--length" in a else 0
        c = load(a[1])
        hp = a[a.index("--host") + 1] if "--host" in a else os.path.join(os.path.dirname(os.path.abspath(a[1])), "host.mp4")
        c["_joins"] = joins_of(hp) if os.path.exists(hp) else None
        problems = check(c, length)
        print("\n" + ("rules OK" if not problems else "RULE BREAKS:\n- " + "\n- ".join(problems)))
        sys.exit(1 if problems else 0)
    elif a[:1] == ["selftest"]:  # the flicker rules (pref #57)
        seg = lambda: {"mode": "full", "segments": [{"start": 0.0, "end": 30.0, "scales": [[0.0, 1.0], [9.5, 1.2]]}]}
        c = seg(); assert picture(c, [9.6, 20.0, 30.0]) == [] and c["segments"][0]["scales"] == [[0.0, 1.0], [9.6, 1.2], [20.0, 1.0]]
        assert picture(seg(), [29.8]) and picture(seg(), [12.0, 12.3])
        assert keep_joins([[0.0, 1.01], [2.0, 3.0], [4.0, 5.0]]) == [1.0, 2.0]
        print("selftest OK")
    elif a[:1] == ["scan"] and len(a) in (2, 3):  # a rendered video: flashes (around the host windows of cuts.json)
        f = flicker_scan(a[1], [(x["start"], x["end"]) for x in load(a[2])["segments"]] if len(a) == 3 else None)
        print("flicker scan clean" if not f else "FLASHES at " + ", ".join(f"{t:.3f}" for t in f))
        sys.exit(1 if f else 0)
    elif a[:1] == ["plan"] and len(a) >= 3:
        plan(a[1], a[2], a[a.index("--pacing") + 1] if "--pacing" in a else "medium")
    elif a[:1] == ["cut"] and len(a) == 4:
        cut(*a[1:])
    elif a[:1] == ["compose"] and len(a) == 5:
        compose(*a[1:])
    else:
        print(__doc__)
        sys.exit(2)
