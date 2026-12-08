# slipcut.py raw edl.json a b [a b ...]: drop each slip [a,b] (raw seconds) from edl keep, snapping both edges to the
# quietest 10 ms within +-0.12 s, so no word is clipped.
import json, subprocess, sys
import numpy as np
raw, edl, pts = sys.argv[1], sys.argv[2], list(map(float, sys.argv[3:]))
SR = 16000
def quiet(t):
    s0 = t - 0.12
    x = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{s0:.3f}", "-t", "0.24", "-i", raw, "-vn", "-ac", "1",
                      "-ar", str(SR), "-f", "s16le", "-"], capture_output=True, check=True).stdout, np.int16).astype(float)
    f = x[: len(x) // 160 * 160].reshape(-1, 160)
    return s0 + (np.argmin((f ** 2).mean(1)) + 0.5) * 0.01
e = json.load(open(edl))
for a, b in zip(pts[::2], pts[1::2]):
    a, b = quiet(a), quiet(b)
    out = []
    for p, q in e["keep"]:
        if q <= a or p >= b: out.append([p, q]); continue
        if p < a: out.append([p, round(a, 3)])
        if q > b: out.append([round(b, 3), q])
    e["keep"] = out
    e.setdefault("slips", []).append([round(a, 3), round(b, 3)])
    print(f"slip cut {a:.3f}-{b:.3f}")
json.dump(e, open(edl, "w"))
