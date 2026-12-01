#!/usr/bin/env python3
"""Talking-head host over any style's video (docs/host/README.md).

  python3 host.py check <cuts.json> [--length S]              cut sheet + pacing stats against the mode's rules
  python3 host.py compose <broll.mp4> <host.mp4> <cuts.json> <out.mp4>

cuts.json:
  {"mode": "full" | "corner",
   "corner": {"pos": "br", "w": 0.30},                        # corner mode only (defaults shown)
   "segments": [{"start": 12.3, "end": 18.1, "tier": "2 pivot", "line": "Which brings us to...",
                 "scales": [[12.3, 1.0], [15.6, 1.2]]}]}       # full mode: hard zoom cuts, [time, scale]
Times are in the style video's timeline. The style video's own audio is kept; the host picture is lined up with it
per segment by cross-correlating the host's audio against the style video's audio (numpy), so a style that shifts
the voice (inserted pauses, a trimmed head) still lands lip-sync.
"""
import json, os, statistics, subprocess, sys

W, H, FPS = 1920, 1080, 30
SAFE = 96  # owner layout rule: everything >= 96 px inside the frame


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
    if c["mode"] != "full":
        return bad
    short = sum(d <= 4 for d in durs) / len(durs)
    print(f"short <=4 s {short:.0%}, medium 5-12 s {sum(4 < d <= 12 for d in durs) / len(durs):.0%}, "
          f"long >=15 s {sum(d >= 15 for d in durs) / len(durs):.0%}")
    if not 0.13 <= share <= 0.28: bad.append(f"host share {share:.0%} (rule 15-26 %)")
    if length >= 180 and not 1.2 <= per_min <= 2.1: bad.append(f"{per_min:.2f} host cuts/min (rule 1.4-1.9)")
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
            en = "+".join(f"between(t,{a:.3f},{b - 0.5 / FPS:.3f})" for a, b in by_k[k])
            fg.append(f"[h{i}_{j}]{look(k)}[l{i}_{j}]")
            fg.append(f"[{last}][l{i}_{j}]overlay={pos}:eof_action=pass:enable='{en}'[v{i}_{j}]")
            last = f"v{i}_{j}"
        i += 1
    threads = os.environ.get("VF_THREADS", "0")
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args, "-filter_complex", ";".join(fg), "-map", f"[{last}]", "-map", "0:a?",
           "-c:v", "libx264", "-preset", os.environ.get("HOST_PRESET", "veryfast"), "-crf", "18", "-pix_fmt", "yuv420p", "-threads", threads, "-c:a", "copy", "-movflags", "+faststart", out]
    subprocess.run(cmd, check=True)
    print(f"wrote {out}")


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["check"] and len(a) >= 2:
        length = float(a[a.index("--length") + 1]) if "--length" in a else 0
        problems = check(load(a[1]), length)
        print("\n" + ("rules OK" if not problems else "RULE BREAKS:\n- " + "\n- ".join(problems)))
        sys.exit(1 if problems else 0)
    elif a[:1] == ["compose"] and len(a) == 5:
        compose(*a[1:])
    else:
        print(__doc__)
        sys.exit(2)
