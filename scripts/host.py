#!/usr/bin/env python3
"""Talking-head host over any style's video (docs/host/README.md).

  python3 host.py plan <raw.mp4> <edl.json> [--pacing tight|medium|loose]   raw take -> what to cut (whisper)
  python3 host.py cut <raw.mp4> <edl.json> <host.mp4>          render the cleaned host video (pod)
  python3 host.py check <cuts.json> [--length S] [--host host.mp4]   cut sheet + rules (host.mp4 next to cuts.json by default)
  python3 host.py compose <broll.mp4> <host.mp4> <cuts.json> <out.mp4>   (refuses flicker, scans its output)
  python3 host.py compose ... --fix-flashes                    a flash at a host edge: move that edge 1-2 frames (onto the
                                                               other cut) and recompose only its chunk, instead of failing
  python3 host.py scan <video.mp4> [cuts.json]                 flash check on a render (host windows only with cuts.json)
  python3 host.py prescan <cuts.json> [--host host.mp4]       before rendering: flashes in the host take's own windows

cuts.json:
  {"mode": "full" | "corner",
   "corner": {"pos": "br", "w": 0.30},                        # corner mode only (defaults shown)
   "face": [0.47, 0.41],                                      # full mode: the host's eyes (fraction of the frame)
   "segments": [{"start": 12.3, "end": 18.1, "tier": "2 pivot", "line": "Which brings us to..."}],
   "camera": "static", "scale": 1.03,                         # default: one locked framing, no moves (owner 2026-12-07:
                                                              # the host never shakes); "camera": "moves" opts in to the
                                                              # old eased two-camera edit. Styles whose
                                                              # reference never zooms); a segment's own "scale" = a hard
                                                              # punch-in for that run (wonny: close ~1.25 on ~10 % of runs)
                                                              # reference never zooms, e.g. good-steward)
   "rules": {"share": [0.2, 0.3], "per_min": [3.0, 5.0], "min_gap": 1.5, "max_run": 75, "intro": [8, 12], "host_max": 75},  # optional style pacing; intro = host hook length (default 2-4 s), host_max = longest later host run (default 5 s, pref #159)
                                                              # (after the intro); defaults are FULLSCREEN.md's
   "overlays": [{"t0": 4.0, "t1": 9.0, "png": "ov/stat.png"}]}  # drawn OVER the host (full-frame transparent PNGs,
                                                                  # path relative to cuts.json), 0.45 s fade in, 0.3 s out
Raw host video first goes through plan + cut: pauses trimmed to the pacing's length (medium when none is given),
retakes removed (a line said again after a pause: the first try is cut, the last one kept). plan needs whisper-cli
and WHISPER_MODEL (run it on a pod: `vf stage clean`). Then the clean host.mp4 is the voiceover for everything after.
Full mode is shot like a two-camera studio interview: a locked-off wide and close-up framing on the host's eyes, with
smooth eased zooms between them (never hard zoom cuts or dissolves). cut() hard-cuts the kept pieces and measures how
visible each jump cut is; a visible one sits mid-way through a quick eased zoom, an invisible one stays put. A slow
push-in is kept for a few emphasis lines only (cam_plan). check/compose refuse a host in/out point within 0.5 s of a
join unless it sits exactly on it. Plan keeps no piece under 0.8 s between two joins.
Times are in the style video's timeline. The style video's own audio is kept; the host picture is lined up with it
per segment by cross-correlating the host's audio against the style video's audio (numpy), so a style that shifts
the voice (inserted pauses, a trimmed head) still lands lip-sync.
"""
import json, math, os, re, statistics, subprocess, sys

W, H, FPS = 1920, 1080, 30
# pods export VF_THREADS (the container's vCPUs); os.cpu_count() reads the host machine (128 on RunPod) and oversubscribed
# 4K decodes get OOM-killed
CPUS = int(os.environ.get("VF_THREADS") or os.cpu_count() or 4)
SAFE = 96  # owner layout rule: everything >= 96 px inside the frame
GAP = 0.5  # no host in/out point closer than this to a jump cut (unless exactly on it): flicker
MIN_PIECE = 0.8  # clean stage: no kept piece shorter than this between two joins (two jump cuts in a row)
WIDE, CLOSE = 1.03, 1.2  # the two static cameras (A wide: eyes on the upper third; B close-up), full mode
SWITCH, PUSH_S, PUSH_GAP, HOLD = 0.5, 1.6, 15.0, 10.0  # eased move across a visible jump; slow emphasis push-in
# (at most one per PUSH_GAP s); a framing held HOLD s changes at the next join
JUMP = 4.0  # a join whose frame change is this many times the shot's normal frame-to-frame change is a visible jump
EMPH = re.compile(r"\d|\?|!|\b(but|never|only|nobody|no one|truth|secret|wrong|fake|exactly|worst|biggest|every)\b", re.I)


def load(path):
    c = json.load(open(path))
    c.setdefault("mode", "full")
    segs = sorted(c.get("segments", []), key=lambda s: s["start"])
    for s in segs:
        assert s["end"] > s["start"], f"segment ends before it starts: {s}"
    for a, b in zip(segs, segs[1:]):
        assert b["start"] >= a["end"], f"segments overlap at {b['start']}"
    for o in c.get("overlays", []):
        assert o["t1"] > o["t0"] >= 0, f"overlay window: {o}"
    c["segments"] = segs
    return c


def tags_of(host):
    """What cut() wrote into the clean host video: {"joins": [t], "beats": [[t, emphasis]]} (host timeline). Falls
    back to edl.json next to the (real) host file; None when unknown."""
    try:
        tag = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format_tags=comment", "-of", "json", host],
                                        capture_output=True, text=True).stdout or "{}").get("format", {}).get("tags", {}).get("comment", "")
        if tag.startswith("{"):
            return json.loads(tag)
    except (OSError, ValueError):
        pass
    edl = os.path.join(os.path.dirname(os.path.realpath(host)), "edl.json")
    if os.path.exists(edl):
        e = json.load(open(edl))
        return {"joins": keep_joins(e["keep"]), "beats": edl_beats(e)}
    return None


def keep_joins(keep):
    n, out = 0, []  # in whole frames: cut() renders each piece as round(dur * FPS) frames
    for a, b in keep[:-1]:
        n += round((b - a) * FPS)
        out.append(n / FPS)
    return out


def edl_beats(e):
    """Sentence starts in the clean host timeline, [t, 1 if the sentence needs emphasis (a number, a question, a
    contrast word)]."""
    pieces, n = [], 0
    for a, b in e["keep"]:
        pieces.append((a, b, n))
        n += round((b - a) * FPS)
    out = []
    for a, _, text, *_ in e.get("chunks", []):
        p = next((p for p in pieces if a < p[1]), None)
        if p is None:
            continue
        t, emph = round((p[2] + max(0.0, a - p[0]) * FPS) / FPS, 3), int(bool(EMPH.search(text)))
        if out and t - out[-1][0] < 0.3:
            out[-1][1] = emph  # a dropped retake lands on the next piece: the kept line decides
        else:
            out.append([t, emph])
    return out


def cam_plan(s0, s1, joins, beats, overlays=()):
    """Full mode: a static two-camera edit for a host window (style timeline), with smooth eased moves between the
    two framings (wide <-> close) instead of hard zoom cuts. joins are [t, visible]:
      - a visible jump cut gets a quick eased move (SWITCH s) centred on it: the jump lands mid-move, where the eye
        reads it as camera motion, and the shot is static again right after;
      - an invisible join stays, unless the framing has held HOLD s, then the move goes there for variety;
      - on the wide framing, an emphasis sentence (number, question, contrast or reveal word) with 3 s of room gets a
        slow eased push-in to the close framing (PUSH_S s), at most one per PUSH_GAP s.
    Between moves the camera is locked off. Returns moves [(t0, t1, z0, z1)], cosine-eased."""
    js = sorted((t, v) for t, v in joins if s0 < t < s1)
    moves, z, last, last_push = [], WIDE, s0, -1e9
    events = sorted([(t, "join", v) for t, v in js] + [(t, "beat", e) for t, e in beats if s0 <= t < s1 - 3.0])
    for t, kind, v in events:
        if t < last - 1e-6:  # inside the previous move
            continue
        z1 = WIDE if z > (WIDE + CLOSE) / 2 else CLOSE  # overlays are laid out for the close framing too
        if kind == "join" and (v or t - last >= HOLD):
            a, b = max(s0, t - SWITCH / 2), min(s1, t + SWITCH / 2)
        elif kind == "beat" and v and z == WIDE and t - last_push >= PUSH_GAP and \
                min([j for j, _ in js if j > t] + [s1]) - t >= 3.0:
            a, b = t, t + PUSH_S
            last_push = t
        else:
            continue
        moves.append((a, b, z, z1))
        z, last = z1, b
    return moves or [(s0, s0, WIDE, WIDE)]


def zoom_at(moves, t):
    z = moves[0][2]
    for t0, t1, z0, z1 in moves:
        u = (1.0 if t >= t0 else 0.0) if t1 <= t0 else min(1.0, max(0.0, (t - t0) / (t1 - t0)))
        z += (z1 - z0) * (u if t1 <= t0 else 0.5 - 0.5 * math.cos(math.pi * u))
    return z


def camera(moves, t0, face):
    """ffmpeg perspective filter (sub-pixel, so a slow push never shimmers) following cam_plan moves; the window keeps
    the eyes centred and on 36 % of its height as far as the frame allows. Cuts land on whole frames."""
    if all(z0 == z1 == moves[0][2] for _, _, z0, z1 in moves):  # locked framing: a fixed integer crop + scale, no
        z = moves[0][2]                                         # per-frame warp (owner 2026-12-07: the host never shakes)
        cw, ch = round(W / z / 2) * 2, round(H / z / 2) * 2
        x = min(max(0, round(face[0] * W - cw / 2)), W - cw)
        y = min(max(0, round(face[1] * H - 0.36 * ch)), H - ch)
        return f"crop={cw}:{ch}:{x}:{y},scale={W}:{H}:flags=lanczos,setsar=1"
    T = f"({t0:.4f}+(in-1)/{FPS})"  # perspective counts input frames from 1
    term = lambda a, b, z0, z1: (f"+{z1 - z0:.4f}*gte({T},{(round(a * FPS) - 0.5) / FPS:.4f})" if b <= a else
                                 f"+{z1 - z0:.4f}*(0.5-0.5*cos(PI*clip(({T}-{a:.4f})/{b - a:.4f},0,1)))")
    Z = f"({moves[0][2]:.4f}" + "".join(term(*m) for m in moves) + ")"
    X = f"clip({face[0]:.4f}*W-W/(2*{Z}),0,W-W/{Z})"
    Y = f"clip({face[1]:.4f}*H-0.36*H/{Z},0,H-H/{Z})"
    return (f"perspective=x0='{X}':y0='{Y}':x1='{X}+W/{Z}':y1='{Y}':x2='{X}':y2='{Y}+H/{Z}':x3='{X}+W/{Z}':y3='{Y}+H/{Z}'"
            ":interpolation=cubic:eval=frame")


def full_look(c, n, s):
    """Full-screen host: full mode, and in corner mode the intro (the video opens on the host, ~30 s full screen)."""
    return c["mode"] == "full" or (n == 0 and s["start"] <= 0.5 / FPS)


def plan_of(c, n, s, tags, off=0.0):
    """cam_plan for segment n (style timeline); tags hold host-timeline joins (+ jump visibility) and sentence starts.
    Without measured jumps every join counts as visible."""
    if c.get("camera", "static") != "moves":  # locked by default (owner 2026-12-07: no host shake in any style); "moves" opts in
        z = float(s.get("scale", c.get("scale", WIDE)))  # per-segment framing: a hard punch-in between host runs (wonny)
        return [(s["start"], s["start"], z, z)]
    tags = tags or {}
    vis = tags.get("visible") or [1] * len(tags.get("joins", []))
    return cam_plan(s["start"], s["end"], [[t - off, v] for t, v in zip(tags.get("joins", []), vis)],
                    [[t - off, e] for t, e in tags.get("beats", [])], [(o["t0"], o["t1"]) for o in c.get("overlays", [])])


def picture(c, joins, offs=None):
    """What still flickers: a jump cut (dissolve) within GAP of a host in/out point without sitting exactly on it."""
    bad, F = [], lambda t: round(t * FPS)  # compared in whole frames
    for n, s in enumerate(c["segments"]):
        off = offs[n] if offs else 0.0
        js = [j - off for j in joins or [] if s["start"] - GAP < j - off < s["end"] + GAP]
        for j in [j for j in js if F(s["start"]) < F(j) < F(s["end"])]:
            if j - s["start"] < GAP or s["end"] - j < GAP:
                bad.append(f"jump cut at {ts(j)} is {min(j - s['start'], s['end'] - j):.2f} s from the host "
                           f"{'in' if j - s['start'] < GAP else 'out'} point {ts(s['start'] if j - s['start'] < GAP else s['end'])}: "
                           f"put the host edge (and the style video's cut) exactly on {j:.3f} or {GAP} s away from it")
    return bad


def ts(t):
    return f"{int(t // 60):02d}:{t % 60:04.1f}"


def check(c, length):
    """Print the cut sheet and the pacing numbers; return the list of rule breaks (full mode: docs/host/FULLSCREEN.md)."""
    segs, bad = c["segments"], []
    print("| Cut | Start | End | Dur | Gap | Tier | Camera | Line |\n|---|---|---|---|---|---|---|---|")
    prev = 0.0
    for i, s in enumerate(segs, 1):
        d = s["end"] - s["start"]
        tags = c.get("_tags") or {}
        sc = (" ".join(f"{z1:.0%}@{a - s['start']:.1f}" for a, _, _, z1 in plan_of(c, i - 1, s, tags))
              if full_look(c, i - 1, s) else "box")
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
    lo, hi = c.get("rules", {}).get("intro", [2, 4])  # pref #159: 2-4 s host hook by default; a host style sets its own (good-steward 4-6 s)
    if first["start"] > 0.5 / FPS or not lo <= first["end"] <= hi:
        bad.append(f"intro: the video opens on the host (frame 0) and stays on it for {lo:g}-{hi:g} s, "
                   f"got {ts(first['start'])}-{ts(first['end'])} (pref #55, or the style's rules.intro)")
    if c.get("_tags") is None:
        bad.append("jump cuts unknown: put cuts.json next to the clean host.mp4 (or its edl.json) so the joins can be checked")
    else:
        bad += picture(c, c["_tags"]["joins"])
    R = c.get("rules", {})
    mg = R.get("min_gap", 3)
    for a, b in zip(segs, segs[1:]):  # full: b-roll runs; corner: box-off windows (CORNER.md)
        if b["start"] - a["end"] < mg: bad.append(f"b-roll gap {b['start'] - a['end']:.1f} s before {ts(b['start'])} (min {mg} s)")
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
    hm = R.get("host_max", 5.0)  # pref #159: no host run after the hook longer than 4-5 s (a host style sets its own)
    for s in rest:
        if s["end"] - s["start"] > hm + 0.01: bad.append(f"host run {ts(s['start'])}-{ts(s['end'])} is {s['end'] - s['start']:.1f} s (max {hm:g} s, pref #159)")
    sh, pm = R.get("share", [0.03, 0.28]), R.get("per_min", [1.2, 2.1])
    if rlen >= 90 and not sh[0] <= share <= sh[1]: bad.append(f"host share after the intro {share:.0%} (rule {sh[0]:.0%}-{sh[1]:.0%})")
    if rlen >= 180 and not pm[0] <= per_min <= pm[1]: bad.append(f"{per_min:.2f} host cuts/min (rule {pm[0]}-{pm[1]})")
    runs = [(segs[0]["start"], 0.0)] + [(b["start"] - a["end"], a["end"]) for a, b in zip(segs, segs[1:])] + [(length - segs[-1]["end"], segs[-1]["end"])]
    for g, at in runs:
        if g > R.get("max_run", 130): bad.append(f"{g:.0f} s of b-roll from {ts(at)} (hard ceiling {R.get('max_run', 130)} s; add a 2-4 s micro-punch)")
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
    pad = int(search * rate)
    b = np.concatenate([np.zeros(pad, dtype=b.dtype), b])  # host may lag the style audio near 0 s too
    out = []
    for s in c["segments"]:
        lo, hi = max(0.0, s["start"] - 1), s["end"] + 1
        x = a[int(lo * rate):int(hi * rate)]
        b0 = int((lo - search) * rate) + pad
        y = b[b0:int((hi + search) * rate) + pad]
        if len(x) < rate or len(y) < len(x) or np.abs(x).max() < 1e-3:
            out.append(0.0)
            continue
        n = 1 << int(np.ceil(np.log2(len(x) + len(y))))
        r = np.fft.irfft(np.fft.rfft(y, n) * np.conj(np.fft.rfft(x, n)), n)[: len(y) - len(x) + 1]
        peak = int(np.argmax(r))
        norm = np.sqrt((x * x).sum() * np.convolve(y * y, np.ones(len(x)), "valid")[peak]) or 1
        off = (b0 - pad + peak) / rate - lo
        if r[peak] / norm < 0.3:  # weak match (music-heavy window): fall back to the same time
            print(f"  segment {ts(s['start'])}: weak audio match ({r[peak] / norm:.2f}), using offset 0", file=sys.stderr)
            off = 0.0
        out.append(round(off * FPS) / FPS)
    # one take, one sync: per-window readings jitter by a frame (AAC priming, bed under the voice), and a window that
    # starts on a jump cut then shows one frame of the other side of it (a flash). Readings within 2 frames of the
    # median are that jitter: use the median.
    m = sorted(out)[len(out) // 2] if out else 0.0
    return [m if abs(o - m) <= 2 / FPS + 1e-6 else o for o in out]


def compose(broll, host, cuts, out, fix=False):
    c = load(cuts)
    hw, hh, hdur = probe(host)
    offs = offsets(c, broll, host)
    print("host offsets (s):", sorted(set(offs)))
    tags = tags_of(host)
    if tags is None:
        sys.exit("compose: the host's jump cuts are unknown (no tag, no edl.json): re-run host.py cut")
    bad = picture(c, tags["joins"], offs)
    if bad:
        sys.exit("compose refused, the picture would flicker:\n- " + "\n- ".join(bad))
    face = c.get("face", [0.5, 0.42])
    # full screen: cover the frame when the host shot is landscape-ish, else fit it over its own blur (phone video)
    if hw / hh >= 1.3:
        fit = f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H}:(iw-{W})/2:(ih-{H})*0.4,setsar=1"
    else:
        fit = (f"split[f][b];[b]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=30:3[bb];"
               f"[f]scale=-2:{H},crop='min(iw,{W})':'min(ih,{H})':(iw-ow)/2:(ih-oh)*0.4[ff];[bb][ff]overlay=(W-w)/2:(H-h)/2,setsar=1")
    box = None
    if c["mode"] != "full":
        cw = c.get("corner", {}).get("w", 0.30)
        bw, bh = int(W * cw) // 2 * 2, int(W * cw * 9 / 16) // 2 * 2
        p = c.get("corner", {}).get("pos", "br")
        x = SAFE if p[1] == "l" else W - SAFE - bw
        y = SAFE if p[0] == "t" else H - SAFE - bh
        r, line = 22, 6
        # white-rimmed rounded box (rim = solid plate against busy b-roll)
        box = (f"scale={bw - 2 * line}:{bh - 2 * line}:force_original_aspect_ratio=increase,crop={bw - 2 * line}:{bh - 2 * line},"
               f"pad={bw}:{bh}:{line}:{line}:white,format=yuva420p,"
               f"geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':"
               f"a='if(gt(abs(X-{bw}/2),{bw}/2-{r})*gt(abs(Y-{bh}/2),{bh}/2-{r}),"
               f"if(lte(hypot(abs(X-{bw}/2)-({bw}/2-{r}),abs(Y-{bh}/2)-({bh}/2-{r})),{r}),255,0),255)'", f"{x}:{y}")
    # The composite is cut into chunks at the middle of b-roll gaps (no host window, no overlay crosses a boundary) and
    # the chunks run in parallel, then join by stream copy: one ffmpeg over a 22-min video took ~60 min (2026-12-07).
    base = os.path.dirname(os.path.abspath(cuts))
    segs, ovs = c["segments"], c.get("overlays", [])
    length = probe(broll)[2]
    n = max(1, min(int(os.environ.get("HOST_CHUNKS", "0")) or CPUS // 4, len(segs)))
    cand = [round((x["end"] + y["start"]) / 2 * FPS) / FPS for x, y in zip(segs, segs[1:])]
    cand = [t for t in cand if not any(o["t0"] - 0.5 < t < o["t1"] + 0.5 for o in ovs)]
    bounds = sorted({min(cand, key=lambda t: abs(t - length * k / n)) for k in range(1, n)}) if cand and n > 1 else []
    edges = [0.0] + bounds + [length]

    def part(k):
        cs, ce = edges[k], edges[k + 1]
        args, fg, last, i = ["-ss", f"{cs:.4f}", "-t", f"{ce - cs:.4f}", "-i", broll], [], "0:v", 1
        for n_, (s, off) in enumerate(zip(segs, offs)):
            if not cs <= s["start"] < ce:
                continue
            # whole frames, seeked half a frame early: a seek between two frames drops the earlier one and runs the host a
            # frame ahead, so a jump cut on the out point shows one frame before the style video's cut (a flash)
            a = round((s["start"] + off) * FPS) / FPS
            args += ["-ss", f"{max(0.0, a - 0.5 / FPS):.4f}", "-t", f"{s['end'] - s['start'] + 0.2:.4f}", "-i", host]
            t0 = round(s["start"] * FPS) / FPS + max(0.0, -a)
            if full_look(c, n_, s):
                look, pos = fit + "," + camera(plan_of(c, n_, s, tags, off), t0, face), "0:0"
            else:
                look, pos = box
            fg.append(f"[{i}:v]setpts=PTS-STARTPTS,fps={FPS},setpts=PTS+round({t0 - cs:.4f}/TB),{look}[h{i}]")
            # whole frames, edges half a frame off: a window starting on a frame never misses it to float rounding
            en = f"between(t,{(round(s['start'] * FPS) - 0.5) / FPS - cs:.4f},{(round(s['end'] * FPS) - 0.5) / FPS - cs:.4f})"
            fg.append(f"[{last}][h{i}]overlay={pos}:eof_action=pass:enable='{en}'[v{i}]")
            last, i = f"v{i}", i + 1
        for o in ovs:  # graphics over the host: full-frame transparent PNGs with short fades
            if not cs <= o["t0"] < ce:
                continue
            args += ["-loop", "1", "-framerate", str(FPS), "-t", f"{o['t1'] - cs + 0.5:.3f}", "-i", os.path.join(base, o["png"])]
            fi, fo = o.get("fade", 0.45), 0.3  # the channel fades words over the presenter in over 0.4-0.5 s
            fg.append(f"[{i}:v]format=rgba,fade=t=in:st={o['t0'] - cs:.3f}:d={fi}:alpha=1,fade=t=out:st={o['t1'] - cs - fo:.3f}:d={fo}:alpha=1[o{i}]")
            fg.append(f"[{last}][o{i}]overlay=0:0:eof_action=pass:enable='between(t,{o['t0'] - cs:.3f},{o['t1'] - cs:.3f})'[w{i}]")
            last, i = f"w{i}", i + 1
        if not fg:
            fg.append("[0:v]null[v0]"); last = "v0"
        fgf = f"{out}.{k}.filter.txt"  # the camera expressions are long: a script file, not an argument
        open(fgf, "w").write(";".join(fg))
        po = f"{out}.{k}.mp4"
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args, *filter_script(fgf), "-map", f"[{last}]",
                        "-frames:v", str(round(ce * FPS) - round(cs * FPS)), "-an", *venc(max(1, CPUS // len(edges[1:]))), "-r", str(FPS), po], check=True)
        os.remove(fgf)
        return po
    from concurrent.futures import ThreadPoolExecutor
    nk = len(edges) - 1
    venc(1)  # pick the encoder once, before the parallel chunks
    with ThreadPoolExecutor(nk) as ex:
        parts = list(ex.map(part, range(nk)))

    def join_parts():
        open(out + ".list.txt", "w").write("".join(f"file '{os.path.abspath(x)}'\n" for x in parts))
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", out + ".list.txt", "-i", broll,
                        "-map", "0:v", "-map", "1:a?", "-c", "copy", "-movflags", "+faststart", out], check=True)
        os.remove(out + ".list.txt")

    join_parts()
    print(f"composed in {len(parts)} parallel chunks")
    pairs = flicker_pairs(out, [(x["start"], x["end"]) for x in segs])
    if pairs and fix:
        # The style render is finished and good: a flash at a host edge is fixed here (the edge moved onto the other cut,
        # or 1-2 frames off it), and only the chunks holding those windows are composed again (owner 2026-12-07: a
        # host-only problem never throws away a 28-min style render).
        moved = fix_flashes(c, pairs, tags["joins"], offs, edges)
        if moved:
            for n, old, new, why in moved:
                print(f"  fix: host window {n + 1} {ts(old[0])}-{ts(old[1])} -> {new[0]:.3f}-{new[1]:.3f} ({why})")
            json.dump({k: v for k, v in c.items() if not k.startswith("_")}, open(out + ".cuts.fixed.json", "w"), indent=1)
            redo = sorted({k for n, *_ in moved for k in range(nk) if edges[k] <= segs[n]["start"] < edges[k + 1]})
            with ThreadPoolExecutor(len(redo)) as ex:
                for k, po in zip(redo, ex.map(part, redo)):
                    parts[k] = po
            join_parts()
            print(f"recomposed {len(redo)} chunk(s) after {len(moved)} host edge fix(es); cut sheet: {out}.cuts.fixed.json")
            pairs = scan_windows(out, [(x["start"], x["end"]) for x in segs])
    for x in parts:
        os.remove(x)
    if pairs and c.get("flash_ok"):  # owner accepted edge flashes for this video (speed over pref #61): report only
        print(f"compose: WARNING single-frame flashes at {', '.join(ts(a) for a, _ in pairs)} (flash_ok in cuts.json)")
    elif pairs:
        sys.exit(f"compose: {out} has single-frame flashes at {', '.join(ts(a) + f' ({a:.3f})' for a, _ in pairs)} (pref #61)"
                 + ("" if fix else "; `compose ... --fix-flashes` moves the host edge onto the other cut and recomposes"))
    print(f"wrote {out} (flicker scan clean)")


def fix_flashes(c, pairs, joins, offs, bounds, short=0.4, max_trim=0.5):
    """Move host window edges so each flash (two picture cuts < short s apart, one of them a host in/out point)
    becomes one cut: the edge goes onto the other cut when that is inside the window (a host jump cut or gesture: end
    the window on it) or at most 2 frames outside it; otherwise the window is trimmed (<= max_trim s) to end short s
    before the other cut. Every change keeps whole frames, keeps picture() clean, stays inside its compose chunk and
    leaves >= 1 s of host. Returns [(segment index, (old start, end), (new start, end), reason)]; [] when any flash
    cannot be fixed this way (then nothing is changed)."""
    F = lambda t: round(t * FPS) / FPS
    segs, plan = c["segments"], {}
    for a, b in pairs:
        hit = None
        for n, s in enumerate(segs):
            for side in ("start", "end"):
                e = F(s[side])
                for cut, other in ((a, b), (b, a)):
                    if abs(cut - e) <= 1.5 / FPS and (hit is None or abs(cut - e) < hit[3]):
                        hit = (n, side, other, abs(cut - e))
        if hit is None:
            return []  # a flash inside the style video or between two host cuts: not an edge problem
        n, side, o = hit[:3]
        s0, s1 = plan[n][:2] if n in plan else (F(segs[n]["start"]), F(segs[n]["end"]))
        e = s0 if side == "start" else s1
        inside = s0 < o < s1
        if inside or abs(o - e) <= 2.5 / FPS:
            new, why = F(o), f"{side} onto the cut at {o:.3f}"
        else:
            new = F(o + short + 1 / FPS) if side == "start" else F(o - short - 1 / FPS)
            why = f"{side} trimmed {abs(new - e):.2f} s clear of the cut at {o:.3f}"
            if abs(new - e) > max_trim + 1e-6:
                return []
        s0, s1 = (new, s1) if side == "start" else (s0, new)
        if s1 - s0 < 1.0:
            return []
        plan[n] = (s0, s1, why if n not in plan else plan[n][2] + "; " + why)
    out = []
    for n, (s0, s1, why) in sorted(plan.items()):
        old = (segs[n]["start"], segs[n]["end"])
        k = next((i for i in range(len(bounds) - 1) if bounds[i] <= old[0] < bounds[i + 1]), None)
        if k is None or not (bounds[k] <= s0 and s1 <= bounds[k + 1]):
            return []
        if n > 0 and s0 < segs[n - 1]["end"] or n + 1 < len(segs) and s1 > segs[n + 1]["start"]:
            return []
        out.append((n, old, (s0, s1), why))
    trial = {"mode": c.get("mode", "full"), "segments": [dict(x) for x in segs]}
    for n, _, (s0, s1), _ in out:
        trial["segments"][n]["start"], trial["segments"][n]["end"] = s0, s1
    if picture(trial, joins, offs):
        return []
    for n, _, new, _ in out:
        segs[n]["start"], segs[n]["end"] = new
    return out


def filter_script(path):
    """A filter graph read from a file: -filter_complex_script (ffmpeg <= 8), or -/filter_complex (7+, the only form in 9)."""
    global _FCS
    if "_FCS" not in globals():
        h = subprocess.run(["ffmpeg", "-hide_banner", "-h", "long"], capture_output=True, text=True).stdout
        _FCS = "-filter_complex_script" in h
    return ["-filter_complex_script" if _FCS else "-/filter_complex", path]


def flicker_cuts(y, t, big=6.0):
    # a cut is a spike against its neighbours: continuous motion (pans, handheld real footage) changes every frame a
    # little and is no cut; a real cut into or out of moving footage still stands out several times over
    nb = lambda i: sorted(y[max(0, i - 3):i] + y[i + 1:i + 4])
    return [a for i, (a, d) in enumerate(zip(t, y)) if d > big and d > 2.5 * nb(i)[len(nb(i)) // 2]]


def frame_diffs(path, start=None, dur=None):
    """Mean absolute change into each frame (160x90 gray, exact pixel diffs of decoded frames: ffmpeg's tblend reported
    phantom changes on a cut), with the time of that frame."""
    import numpy as np
    seek = [] if start is None else ["-ss", f"{start:.4f}", "-t", f"{dur:.4f}"]
    raw = subprocess.run(["ffmpeg", "-v", "error", *seek, "-i", path, "-an", "-vf", f"fps={FPS},scale=160:90,format=gray", "-f", "rawvideo", "-"],
                         capture_output=True, check=True).stdout
    fr = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 90, 160).astype(np.int16)
    y = np.abs(np.diff(fr, axis=0)).mean(axis=(1, 2)).tolist()  # y[i]: change into frame i + 1
    t0 = 0.0 if start is None else round(start * FPS) / FPS
    return y, [t0 + (i + 1) / FPS for i in range(len(y))]


def flicker_pairs(path, windows=None, big=6.0, short=0.4):
    """flicker_scan as (cut, next cut) pairs."""
    y, t = frame_diffs(path)
    cuts = flicker_cuts(y, t, big)
    near = lambda x: windows is None or any(s - short <= x <= e + short for s, e in windows)
    return [(a, b) for a, b in zip(cuts, cuts[1:]) if b - a < short and (near(a) or near(b))]


def flicker_scan(path, windows=None, big=6.0, short=0.4):
    """Two picture cuts closer than `short` s (a flash, or a zoom and a jump cut stacked), around host windows
    when given (b-roll's own fast motion is not judged). Bare jump cuts change too little to see here: picture()
    prevents those by construction."""
    return [a for a, _ in flicker_pairs(path, windows, big, short)]


def scan_windows(path, windows, big=6.0, short=0.4, edges=False):
    """flicker_pairs decoding only the windows (+-1 s; in parallel): seconds instead of a whole-video decode. With
    edges=True (a host take before compose, host timeline = style timeline) a single cut within `short` s of a window
    edge, not on it, is reported too as (cut, edge): with the composite's own cut at that edge it would flash."""
    from concurrent.futures import ThreadPoolExecutor
    def one(w):
        s, e = w
        a0 = max(0.0, s - 1.0)
        y, t = frame_diffs(path, a0, e + 1.0 - a0)
        cuts = flicker_cuts(y, t, big)
        out = [(a, b) for a, b in zip(cuts, cuts[1:]) if b - a < short and (s - short <= a <= e + short or s - short <= b <= e + short)]
        if edges:
            F = lambda x: round(x * FPS) / FPS
            for x in cuts:
                for edge in (F(s), F(e)):
                    inside = F(s) <= x <= F(e)
                    if inside and 1.5 / FPS < abs(x - edge) < short:
                        out.append((x, edge))
        return out
    with ThreadPoolExecutor(max(1, min(len(windows), CPUS))) as ex:
        res = sorted({p for r in ex.map(one, windows) for p in r})
    return res

# ---------------------------------------------------------------- raw take clean-up (pauses + retakes)
PACING = {"tight": 0.18, "medium": 0.35, "loose": 0.6}  # longest pause kept, seconds



_NVENC = None


def venc(threads):
    """h264 encode args: libx264 veryfast crf 18. HOST_ENC=nvenc encodes on NVENC when the GPU has it (p6 + hq tune,
    constant quality HOST_CQ, AQ). Off by default (test 2026-12-09, 30-min take, 250 pieces): cq 27 matches x264's size
    but saved only 11 % on an A40 (41 % on an A5000), NVENC is missing on RTX 4090 hosts, and the CUDA-decoded pieces
    did not match x264 at several piece starts (x264 matches the source there): check frames before turning it on.
    Every piece of one video uses the same encoder: concat by stream copy needs matching streams."""
    global _NVENC
    if _NVENC is None:
        _NVENC = os.environ.get("HOST_ENC") == "nvenc" and subprocess.run(
            ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=s=256x256:r=30", "-frames:v", "5", "-c:v", "h264_nvenc", "-f", "null", "-"],
            capture_output=True).returncode == 0
        print("encoder:", "h264_nvenc (GPU)" if _NVENC else "libx264 (CPU)")
    if _NVENC:
        return ["-c:v", "h264_nvenc", "-preset", "p6", "-tune", "hq", "-rc", "vbr", "-cq", os.environ.get("HOST_CQ", "19"), "-b:v", "0",
                "-spatial_aq", "1", "-temporal_aq", "1", "-bf", "3", "-pix_fmt", "yuv420p"]
    return ["-c:v", "libx264", "-preset", os.environ.get("HOST_PRESET", "veryfast"), "-crf", "18", "-pix_fmt", "yuv420p", "-threads", str(threads)]


def encode(args, tries=3):
    """ffmpeg with retries: a consumer GPU caps NVENC sessions, so a piece that finds none free waits and tries again."""
    import time
    for t in range(tries):
        r = subprocess.run(args, capture_output=True, text=True)
        if r.returncode == 0:
            return
        if t == tries - 1 or not _NVENC:
            sys.exit(f"ffmpeg failed: {r.stderr[-1500:]}")
        time.sleep(2 + 3 * t)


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
    # Same model, same settings, same per-chunk transcripts: the chunks only run in parallel workers (each short chunk
    # is padded to whisper's 30 s window, so one sequential process over ~200 chunks took ~45 min of a 15 min take).
    from concurrent.futures import ThreadPoolExecutor
    cpus = CPUS
    nw = max(1, min(int(os.environ.get("WHISPER_WORKERS", 0)) or cpus // 4, len(files), 4))  # <= 4: each worker holds the model (VRAM)
    # -ml 1 -sow: one segment per word (its own times) for the word-level retake scan; DTW (turbo model, needs -nfa)
    # makes those times tight enough to cut between two words of one breath
    dtw = ["--dtw", "large.v3.turbo", "-nfa"] if "large-v3-turbo" in os.path.basename(model) else []
    def run(group):
        args = ["whisper-cli", "-m", model, "-mc", "0", "-ojf", "-np", "-ml", "1", "-sow", *dtw, "-t", str(max(2, cpus // nw))]
        for f in group:
            args += ["-f", f]
        subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    with ThreadPoolExecutor(nw) as ex:
        list(ex.map(run, [files[k::nw] for k in range(nw)]))
    out = []
    for f in files:
        segs = [x for x in json.load(open(f + ".json"))["transcription"] if x["text"].strip()]
        # -ojf: each word's token probabilities; the word's = its least sure token (review.md flags the unsure words)
        ps = [min([t["p"] for t in x.get("tokens", []) if t.get("text", "").strip() and not t["text"].startswith("[_")] or [1.0]) for x in segs]
        out.append((" ".join(x["text"].strip() for x in segs).strip(),
                    [[x["offsets"]["from"] / 1000, x["offsets"]["to"] / 1000, x["text"].strip()] for x in segs], ps))
    return out


def words(tx):
    """Spoken words of a whisper chunk; [BLANK_AUDIO], (coughs) and other bracketed tags are not words."""
    import re
    return [w for w in (norm(x) for x in re.sub(r"[\[(][^\])]*[\])]", " ", tx).split()) if w]


def retake_of(ws, edges, n):
    """The chunk that retakes chunk n (a later one within 20 s and <= 4 chunks on), else None. A retake starts with the
    same first words (3, or all of a 2-word try) AND mostly says the same thing, or is the very next chunk restarting a
    short false start (2-4 words) with its first two words ("And what action?" -> "And what happens when...").
    Chunks between the try and the retake are dropped too, so they may only be short asides ("sorry, again")."""
    import difflib
    a = ws[n]
    if len(a) < 2:
        return None
    for m in range(n + 1, min(n + 5, len(edges))):
        if edges[m][0] - edges[n][1] > 20:
            break
        b, k = ws[m], min(3, len(a))
        same = b[:k] == a[:k] and difflib.SequenceMatcher(None, a, b[:len(a)]).ratio() >= 0.7
        false_start = m == n + 1 and len(a) <= 4 and b[:2] == a[:2]
        if same or false_start:
            return m
        if len(b) > 4:  # real speech in between: whatever comes later is not a retake of chunk n
            return None
    return None


def word_retakes(W, n=3, span=40, secs=25.0, ratio=0.6):
    """Retakes said without a pause before the retry (inside one speech chunk, so retake_of never sees them):
    W = [(start, end, word)] of the kept speech in order. A stretch W[i:j] (>= 3 words, not one word repeated) followed within `span` words
    and `secs` s by W[j:] that starts with the same n words and mostly repeats it is a first try (n=3 found 11 of the 19 retakes wv-skincare's clean missed;
    the rest were reworded, which the plan-only review catches before the one cut): (i, j) = drop
    W[i:j], keep from W[j]. The kept take may itself be retried again."""
    import difflib
    ws, out, i = [w for _, _, w in W], [], 0
    while i < len(W) - n:
        hit = None
        for j in range(i + 3, min(i + span, len(W) - n + 1)):
            if W[j][0] - W[i][0] > secs:
                break
            if ws[i:i + n] == ws[j:j + n] and len(set(ws[i:j])) > 1 and difflib.SequenceMatcher(None, ws[i:j], ws[j:2 * j - i]).ratio() >= ratio:
                hit = j
                break
        if hit is None:
            i += 1
            continue
        out.append((i, hit))
        i = hit
    return out



# Retake review (owner 2026-12-09: a retake left in the video is a headache, and reading every chunk is slow): after
# plan, review.md lists only the suspicious spans, each with its neighbour chunks, so the reviewer reads those and no
# others. A span is flagged by ANY of the signals below, plus every span the auto scan cut (a wrong cut of an
# intentional repeat gets looked at too). Loose on purpose: a false flag costs a few seconds of reading.
SELF_FIX = re.compile(r"\b(sorry|let me|again|no wait|wait|i mean|actually|start over|scratch that|one more time|let's try|redo)\b", re.I)
FILLER = {"um", "uh", "er", "ah", "erm", "hmm", "like", "so", "and", "but", "or", "the", "a", "an", "to", "of", "that", "because",
          "with", "is", "in", "for", "if", "when", "which", "who", "it's", "its", "this", "these", "my", "your", "their", "our"}
STOP = FILLER | {"i", "you", "we", "they", "he", "she", "it", "was", "are", "be", "been", "on", "at", "by", "from", "as", "not",
                 "no", "do", "does", "did", "have", "has", "had", "just", "what", "there", "here", "then", "than", "them", "me", "s"}
MONTHS = "january february march april may june july august september october november december".split()
ORD = "first second third fourth fifth sixth seventh eighth ninth tenth".split()
LOWP = 0.3  # whisper word probability below this = a low-confidence word (0.4 flagged 176 chunks on gs-amazon-1209, 0.3: 147, all slips still caught)


def nums(ws):
    return {w for w in ws if re.match(r"^\d", w) or w in ORD}


def flags(e):
    """{chunk index: [reasons]} for e = an edl.json dict (chunks, keep, retakes, optional lowconf)."""
    import difflib
    C = e["chunks"]
    ws = [words(c[2]) for c in C]
    cw = [{w for w in x if w not in STOP and len(w) > 1} for x in ws]
    out = {}
    add = lambda n, why: out.setdefault(n, []).append(why) if why not in out.get(n, []) else None
    for n, c in enumerate(C):
        a, text = ws[n], c[2].strip()
        if not a:
            continue
        for m in range(n + 1, min(n + 5, len(C))):
            b = ws[m]
            if not b or C[m][0] - c[1] > 30:
                break
            k = min(len(a), len(b))
            why = None
            if k >= 2 and a[:2] == b[:2]:
                why = f"same opening as {m}"
            elif min(len(cw[n]), len(cw[m])) >= 2 and len(cw[n] & cw[m]) / min(len(cw[n]), len(cw[m])) >= 0.6:
                why = f"says much the same as {m}"
            elif k >= 3 and difflib.SequenceMatcher(None, a, b).ratio() >= 0.6:
                why = f"close match with {m}"
            elif len(a) <= 3 and m == n + 1 and set(a) <= set(b + (ws[n - 1][-4:] if n else [])):
                why = f"short piece repeated by a neighbour"
            elif len(a) <= 3 and m <= n + 2 and a[0] == b[0] and a[0] not in FILLER:
                why = f"short piece, {m} starts the same"
            if why:
                add(n, why), add(m, f"look-alike of {n}")
        if n and len(a) <= 3 and set(a) <= set(ws[n - 1][-4:]):
            add(n, f"repeats the end of {n - 1}")
        # a sentence dropped half-way: a short piece with no end mark, or one ending on a filler word
        if not re.search(r"[.?!][\"')]*$", text) and (len(a) <= 4 or a[-1] in FILLER):
            add(n, "cut off mid-sentence")
        hit = SELF_FIX.search(text)
        if hit and (len(words(text[:hit.start()])) <= 2 or len(words(text[hit.end():])) <= 1):  # at the start or end of a chunk
            add(n, f"self-correction word ({hit.group(0)})")
        if n and c[0] - C[n - 1][1] >= 1.0 and len(cw[n] & set().union(*cw[max(0, n - 3):n])) >= 2:
            add(n, f"after a {c[0] - C[n - 1][1]:.1f} s pause, repeats words of the chunks before")
        if nums(a):
            for m in range(n + 1, min(n + 3, len(C))):
                if C[m][0] - c[1] > 6:
                    break
                b = ws[m]
                if nums(b) and nums(b) != nums(a) and (min(len(a), len(b)) <= 3 or set(MONTHS) & (set(a) | set(b)) or (cw[n] & cw[m]) - nums(a) - nums(b)):
                    add(n, f"number said twice differently ({m})"), add(m, f"number said twice differently ({n})")
    for t, w, pr in e.get("lowconf", []):
        n = next((k for k, c in enumerate(C) if c[0] - 0.05 <= t <= c[1] + 0.05), None)
        if n is not None:
            add(n, f"whisper unsure of '{w}' (p {pr:.2f})")
    for r in e.get("retakes", []):  # every auto cut, so a wrong one is seen
        a, b = r["cut"]
        for k, c in enumerate(C):
            if c[0] < b + 0.05 and c[1] > a - 0.05:
                add(k, f"auto-cut {a:.2f}-{b:.2f}")
    return out


def review(e, path):
    """Write review.md (the flagged spans with their neighbours); returns (spans, flagged chunks)."""
    C, f = e["chunks"], flags(e)
    keep = e["keep"]
    state = lambda c: "kept" if any(a <= (c[0] + c[1]) / 2 <= b for a, b in keep) else ("part" if any(a < c[1] and b > c[0] for a, b in keep) else "CUT")
    spans, cur = [], []
    for n in sorted(f):
        if cur and n - cur[-1] > 2:
            spans.append(cur)
            cur = []
        cur.append(n)
    if cur:
        spans.append(cur)
    L = [f"# Retake review: {len(spans)} spans ({len(f)} of {len(C)} chunks flagged)", "",
         "Read each span. A slip or retry that is still `kept`: drop it from `keep` in edl.json. An intentional repeat",
         "marked `CUT`: put it back. Then cut once (`vf stage clean ... --edl edl.json`). Unflagged chunks need no reading.", ""]
    for i, sp in enumerate(spans, 1):
        lo, hi = max(0, sp[0] - 1), min(len(C) - 1, sp[-1] + 1)
        L.append(f"## {i}. {ts(C[sp[0]][0])}-{ts(C[sp[-1]][1])}  ({C[sp[0]][0]:.2f}-{C[sp[-1]][1]:.2f} s)")
        for k in range(lo, hi + 1):
            mark = ">" if k in f else " "
            why = f"   <- {'; '.join(f[k])}" if k in f else ""
            L.append(f"    {mark} {k:4d} {C[k][0]:8.2f}-{C[k][1]:<8.2f} {state(C[k]):4s} {C[k][2]}{why}")
        L.append("")
    open(path, "w").write("\n".join(L))
    return spans, f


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
    if [[round(a, 2), round(b, 2)] for a, b in edges] == [c[:2] for c in prev] and all(len(c) > 3 for c in prev):
        tx = [(c[2], c[3], None) for c in prev]  # same take, same chunks: reuse the transcripts (re-plan after a rule change)
        lowconf = json.load(open(edl)).get("lowconf", [])
    else:
        tx = transcribe_chunks(raw, edges, work)
        lowconf = [[round(edges[k][0] + w[0], 2), w[2], round(p, 3)] for k, (_, ws_, ps) in enumerate(tx) for w, p in zip(ws_, ps) if p < LOWP]
    texts, wtimes = [t for t, _, _ in tx], [w for _, w, _ in tx]
    ws = [words(tx) for tx in texts]
    cuts, log, n, dropped = [], [], 0, set()
    while n < len(edges):
        hit = retake_of(ws, edges, n)
        if hit is None:
            n += 1
            continue
        # cut from the middle of the pause before the first try to just before the kept take (its lead-in kept), so
        # the pause cuts on either side merge into it: the join keeps the pacing's pause, no 2 s gap, no clipped onset
        lead = min(keep_pause / 2, (edges[n][0] - (edges[n - 1][1] if n else 0.0)) / 2)
        tail = min(keep_pause / 2, (edges[hit][0] - edges[hit - 1][1]) / 2)
        cuts.append([edges[n][0] - lead, edges[hit][0] - tail, "retake"])
        log.append({"cut": [round(edges[n][0], 2), round(edges[hit][0], 2)], "dropped": " / ".join(texts[n:hit]), "kept": texts[hit]})
        dropped.update(range(n, hit))
        n = hit  # the kept take may itself be retried again
    # one pass over every word of the kept chunks: retakes with no pause before the retry (wv-skincare missed 16 of
    # these, each found only after the video was cut, and each meant cutting the 1440p video again)
    W = [(edges[k][0] + a, edges[k][0] + b, w) for k in range(len(edges)) if k not in dropped
         for a, b, t in wtimes[k] for w in words(t)]
    for i, j in word_retakes(W):
        a = (W[i - 1][1] + W[i][0]) / 2 if i and W[i][0] - W[i - 1][1] < 1 else W[i][0] - 0.1
        b = (W[j - 1][1] + W[j][0]) / 2 if W[j][0] - W[j - 1][1] < 1 else W[j][0] - 0.1
        cuts.append([a, b, "retake"])
        log.append({"cut": [round(a, 2), round(b, 2)], "dropped": " ".join(w for _, _, w in W[i:j]), "kept": " ".join(w for _, _, w in W[j:j + 12])})
    log.sort(key=lambda r: r["cut"][0])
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
    e = {"pacing": pacing, "keep": keep, "retakes": log, "lowconf": lowconf,
         "chunks": [[round(a, 2), round(b, 2), t, [[round(x, 3), round(y, 3), w] for x, y, w in wt]] for (a, b), t, wt in zip(edges, texts, wtimes)]}
    json.dump(e, open(edl, "w"), indent=1)
    spans, fl = review(e, os.path.join(os.path.dirname(os.path.abspath(edl)), "review.md"))
    new = sum(b - a for a, b in keep)
    print(f"pacing {pacing} (pauses <= {keep_pause} s): {dur:.1f} s raw -> {new:.1f} s clean, {len(keep)} pieces, {len(log)} retakes")
    for r in log:
        print(f"  cut {r['cut'][0]:.2f}-{r['cut'][1]:.2f}  dropped: {r['dropped'][:70]}  | kept: {r['kept'][:50]}")
    print(f"wrote {edl} and review.md: {len(spans)} spans to read ({len(fl)} of {len(edges)} chunks flagged); fix 'keep' where one is wrong, then cut once")


def jumps(path, joins):
    """How visible each jump cut is: the frame change across the join over the median frame-to-frame change in the
    second around it (talking head: ~1 for a seamless join, several times more for a head that jumps)."""
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-an", "-vf", f"fps={FPS},scale=96:54,format=gray", "-f", "rawvideo", "-"],
                         capture_output=True, check=True).stdout
    fr = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 54, 96).astype(np.float32)
    d = np.abs(np.diff(fr, axis=0)).mean(axis=(1, 2))  # d[i]: change from frame i to i + 1
    out = []
    for j in joins:
        k = round(j * FPS) - 1  # last frame of the piece before the join
        if not 0 <= k < len(d):
            out.append(9.9)
            continue
        near = np.concatenate([d[max(0, k - 15):k - 1], d[k + 2:k + 17]])
        out.append(round(float(d[k] / max(0.3, np.median(near) if len(near) else 1.0)), 2))
    return out


def cut(raw, edl, out):
    """Clean host video: the kept pieces hard-cut together (whole frames, so audio, video and tags agree). Tags the
    joins, how visible each jump is (jumps) and the sentence starts. Each piece is cut by its own seeking ffmpeg in
    parallel (one filter graph of every piece decoded the whole take per piece: ~7 h for 500 pieces) and the audio is
    sliced with numpy on the same frame-rounded bounds (6 ms fades: no clicks at the joins)."""
    import shutil, tempfile, numpy as np
    from concurrent.futures import ThreadPoolExecutor
    e = json.load(open(edl))
    e["keep"] = keep = [[a, a + round((b - a) * FPS) / FPS] for a, b in e["keep"]]
    tmpd = tempfile.mkdtemp(prefix="hostcut", dir=os.path.dirname(os.path.abspath(out)))

    def piece(n):
        a, b = keep[n]
        k, s0 = round((b - a) * FPS), max(0, a - 2)
        # HOST_HEIGHT caps the height (a 4K take comes down to 1440p); a smaller take keeps its own size (upscaling a
        # 602-line take to 1440p made the cut 5x slower for no picture gain: compose scales to 1080p anyway)
        encode(["ffmpeg", "-v", "error", "-y", *(["-hwaccel", "cuda"] if _NVENC else []), "-ss", f"{s0:.4f}", "-i", raw, "-an",
                "-vf", f"trim=start={a - s0:.4f},setpts=PTS-STARTPTS,fps={FPS},trim=end_frame={k},setpts=PTS-STARTPTS"
                + (f",scale=-2:'min(ih,{os.environ['HOST_HEIGHT']})':flags=lanczos" if os.environ.get("HOST_HEIGHT") else ""),
                "-frames:v", str(k), *venc(2), f"{tmpd}/p{n:05d}.mp4"])
    venc(2)  # pick the encoder once, before the parallel pieces
    with ThreadPoolExecutor(max(2, CPUS // 2) if not _NVENC else int(os.environ.get("HOST_NVENC_JOBS", 6))) as ex:
        list(ex.map(piece, range(len(keep))))
    open(f"{tmpd}/list.txt", "w").write("".join(f"file 'p{n:05d}.mp4'\n" for n in range(len(keep))))
    SR = 48000
    x = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", raw, "-vn", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
                                     capture_output=True, check=True).stdout, np.int16).astype(np.float32)
    f = int(0.006 * SR)
    ramp, parts = np.linspace(0, 1, f, dtype=np.float32), []
    for a, b in keep:
        n, i = round((b - a) * FPS) * SR // FPS, int(round(a * SR))
        s = np.pad(x[i:i + n].copy(), (0, max(0, n - len(x[i:i + n]))))
        s[:f] *= ramp
        s[-f:] *= ramp[::-1]
        parts.append(s)
    import wave
    with wave.open(f"{tmpd}/a.wav", "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(SR)
        w.writeframes(np.concatenate(parts).clip(-32768, 32767).astype(np.int16).tobytes())
    tmp = out + ".tmp.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", f"{tmpd}/list.txt", "-i", f"{tmpd}/a.wav",
                    "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-movflags", "+faststart", tmp], check=True)
    shutil.rmtree(tmpd)
    joins = [round(j, 3) for j in keep_joins(keep)]
    jv = jumps(tmp, joins)
    tag = json.dumps({"joins": joins, "jumps": jv, "visible": [int(x >= JUMP) for x in jv], "beats": edl_beats(e)}, separators=(",", ":"))
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", tmp, "-c", "copy", "-metadata", "comment=" + tag,
                    "-movflags", "+faststart", out], check=True)
    os.remove(tmp)
    print(f"wrote {out} ({probe_dur(out):.1f} s); jump cuts (visible >= {JUMP}): " + ", ".join(f"{t:.2f}:{x}" for t, x in zip(joins, jv)))


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["check"] and len(a) >= 2:
        length = float(a[a.index("--length") + 1]) if "--length" in a else 0
        c = load(a[1])
        hp = a[a.index("--host") + 1] if "--host" in a else os.path.join(os.path.dirname(os.path.abspath(a[1])), "host.mp4")
        c["_tags"] = tags_of(hp) if os.path.exists(hp) else None
        problems = check(c, length)
        print("\n" + ("rules OK" if not problems else "RULE BREAKS:\n- " + "\n- ".join(problems)))
        sys.exit(1 if problems else 0)
    elif a[:1] == ["selftest"]:  # the flicker rules (pref #61)
        seg = lambda: {"mode": "full", "segments": [{"start": 0.0, "end": 30.0}]}
        assert picture(seg(), [9.6, 20.0, 30.0]) == [] and picture(seg(), [29.8]) and picture(seg(), [0.2])
        assert keep_joins([[0.0, 1.01], [2.0, 3.0], [4.0, 5.0]]) == [1.0, 2.0]
        e = {"keep": [[1.0, 5.0], [7.0, 9.0]], "chunks": [[1.2, 4.9, "So here we go."], [5.5, 6.5, "But wait"], [7.1, 8.9, "But wait, 3 things?"]]}
        assert edl_beats(e) == [[0.2, 0], [4.0, 1]], edl_beats(e)
        # the camera: locked off between smooth eased moves; visible jumps sit mid-move, invisible joins stay
        bt = [[0.0, 0], [3.1, 1], [6.4, 1], [10.2, 0], [14.0, 0], [17.5, 1], [21.0, 1], [26.0, 0]]
        jn = [[5.0, 1], [9.0, 0], [12.0, 1], [16.0, 0], [24.5, 1]]
        m = cam_plan(0.0, 30.0, jn, bt, [(14.5, 19.0)])
        zs = [zoom_at(m, t / FPS) for t in range(30 * FPS)]
        assert all(WIDE - 1e-6 <= z <= CLOSE + 1e-6 for z in zs), (min(zs), max(zs))
        assert all(b > a for a, b, _, _ in m), m  # no hard zoom cuts
        mids = [(a + b) / 2 for a, b, _, _ in m if b - a < 1.0]
        assert 5.0 in mids and 12.0 in mids and 9.0 not in mids, m  # visible joins move, the invisible one stays
        assert max(abs(b - a) for a, b in zip(zs, zs[1:])) < 0.02  # smooth: under 2 % per frame
        moving = sum(abs(b - a) > 1e-5 for a, b in zip(zs, zs[1:]))
        assert moving < 0.2 * len(zs), moving  # locked off most of the time
        pushes = [a for a, b, _, _ in m if b - a > 1.0]
        assert pushes and all(b - a >= PUSH_GAP for a, b in zip(pushes, pushes[1:])), m
        # retakes: same opening AND mostly the same line; a short false start; no match across real speech
        E = lambda k: [[i * 3.0, i * 3.0 + 2] for i in range(k)]
        W = lambda *t: [words(x) for x in t]
        assert retake_of(W("The market crashed in 2008", "The market crashed in two thousand eight"), E(2), 0) == 1
        assert retake_of(W("And what action?", "And what happens when banks fail"), E(2), 0) == 1
        assert retake_of(W("So.", "The market crashed.", "So what happened next?"), E(3), 0) is None
        assert retake_of(W("And this is why the banks failed", "And this is where it gets strange for everyone"), E(2), 0) is None
        assert retake_of(W("[BLANK_AUDIO]", "Banks failed overnight.", "[BLANK_AUDIO]"), E(3), 0) is None
        assert retake_of(W("The market crashed in 2008", "Banks failed overnight across the country", "The market crashed in 2008"), E(3), 0) is None
        assert retake_of(W("The market crashed in 2008", "sorry, again", "The market crashed in 2008"), E(3), 0) == 2
        # word scan: a retry with no pause before it; a line said once is left; a chained retry keeps the last
        T = lambda txt: [(k * 0.3, k * 0.3 + 0.25, w) for k, w in enumerate(words(txt))]
        assert word_retakes(T("Number 8 Kylie Skin is Number 8 Kylie Skin is owned by Coty")) == [(0, 5)]
        assert word_retakes(T("the market crashed in 2008 and banks failed across the country overnight")) == []
        assert word_retakes(T("this is how it works this is how it this is how it works for you")) == [(0, 5), (5, 9)]
        assert word_retakes(T("go go go go go go now")) == []  # a repeated word is not a retake (first try >= 3 words)
        # retake review: the gs-amazon-1209 slips the scan missed are flagged; plain distinct lines are not
        K = lambda *t: {"keep": [[0, 99]], "retakes": [], "chunks": [[i * 2.0, i * 2.0 + 1.5, x] for i, x in enumerate(t)]}
        fl = flags(K("It runs through tomorrow,", "November 1st.", "30th.", "So right now, millions of people are looking."))
        assert 1 in fl and 2 in fl, fl
        assert 1 in flags(K("You can see it on the product page.", "page.", "Possible means it can happen."))
        assert 0 in flags(K("first.", "Anna.", "First,", "Unadvertised discounts count as non-promotional."))
        assert 0 in flags(K("but that", "But here's what that graph can show you and it should make you stop."))
        assert flags(K("The market crashed in 2008.", "Banks failed overnight across the country.", "Nobody saw it coming.")) == {}
        # compose --fix-flashes: a host edge 1 frame off the style cut snaps onto it; a host cut inside the window ends
        # it there; a style cut 0.3 s after the out point trims the window clear; a flash away from any edge is left
        fx = lambda: {"mode": "full", "segments": [{"start": 0.0, "end": 3.0}, {"start": 10.0, "end": 14.0}]}
        c = fx(); r = fix_flashes(c, [(14.0, 14.0 + 1 / FPS)], [], [0, 0], [0.0, 6.5, 20.0])
        assert r and abs(c["segments"][1]["end"] - (14.0 + 1 / FPS)) < 1e-6, r
        c = fx(); r = fix_flashes(c, [(13.8, 14.0)], [], [0, 0], [0.0, 6.5, 20.0])
        assert r and abs(c["segments"][1]["end"] - 13.8) < 1e-6, r
        c = fx(); r = fix_flashes(c, [(14.0, 14.3)], [], [0, 0], [0.0, 6.5, 20.0])
        assert r and abs(c["segments"][1]["end"] - round((14.3 - 0.4 - 1 / FPS) * FPS) / FPS) < 1e-6 and c["segments"][1]["end"] < 14.0, r
        c = fx(); assert fix_flashes(c, [(7.0, 7.2)], [], [0, 0], [0.0, 6.5, 20.0]) == [] and c == fx()
        c = fx(); assert fix_flashes(c, [(14.0, 14.3)], [13.6], [0, 0], [0.0, 6.5, 20.0]) == [] and c == fx()  # trim would land near a jump cut
        print("selftest OK")
    elif a[:1] == ["scan"] and len(a) in (2, 3):  # a rendered video: flashes (around the host windows of cuts.json)
        f = flicker_scan(a[1], [(x["start"], x["end"]) for x in load(a[2])["segments"]] if len(a) == 3 else None)
        print("flicker scan clean" if not f else "FLASHES at " + ", ".join(f"{t:.3f}" for t in f))
        sys.exit(1 if f else 0)
    elif a[:1] == ["plan"] and len(a) >= 3:
        plan(a[1], a[2], a[a.index("--pacing") + 1] if "--pacing" in a else "medium")
    elif a[:1] == ["review"] and len(a) == 2:  # review.md for an existing edl.json (plan writes it by itself)
        sp, f = review(json.load(open(a[1])), os.path.join(os.path.dirname(os.path.abspath(a[1])), "review.md"))
        print(f"review.md: {len(sp)} spans, {len(f)} flagged chunks")
    elif a[:1] == ["cut"] and len(a) == 4:
        cut(*a[1:])
    elif a[:1] == ["compose"] and len([x for x in a if x != "--fix-flashes"]) == 5:
        compose(*[x for x in a[1:] if x != "--fix-flashes"], fix="--fix-flashes" in a)
    elif a[:1] == ["prescan"] and len(a) >= 2:  # before any render: the host take's own flashes inside / at the windows
        c = load(a[1])
        hp = a[a.index("--host") + 1] if "--host" in a else os.path.join(os.path.dirname(os.path.abspath(a[1])), "host.mp4")
        f = scan_windows(hp, [(x["start"], x["end"]) for x in c["segments"]], edges=True)
        print("host prescan clean" if not f else "HOST FLASHES (end the window before, or on, the flagged time): " +
              ", ".join(f"{ts(x)} ({x:.3f}, next {y:.3f})" for x, y in f))
        sys.exit(1 if f else 0)
    else:
        print(__doc__)
        sys.exit(2)
