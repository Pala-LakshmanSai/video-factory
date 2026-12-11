# 06 readiness: risks 3 and 10, skill side (2026-12-11)

Scope: `~/.claude/skills/*/style/source.json`, every stage `run.sh`, every `scripts/kie.mjs`.
Nothing committed (team key). The files are synced skill files, so `vf push` or the Stop hook sends them.
Not touched: vf-source (read only), vf-workflow (read only), doomsday/gta/paper-style/aviation render code, repo code, jobs/.
Backups of every file before the change: `C:\Users\palal\AppData\Local\Temp\claude\s\780181012227\scratchpad\bak\<skill>\...`.

## Risk 3: card cap checked at `ranges.py check`, not first at assemble (T+50)
How vf-source reads it (read only): `ranges.py pol()` takes `source.json` `ranges.caps`, merged over `{"ai": 0.10}`.
It has no default for `drawn`, so before this change `range` and `merge` checked no card cap at all, except for
good-steward and doomsday. vf-workflow `common.style_policy()` (used by assemble.py) defaults `drawn` to 0.10.
Format used, the same one good-steward and doomsday already use: `"ranges": {"caps": {"drawn": 0.10}}`.

- Added `ranges.caps.drawn: 0.10` to 13 existing files: aviation, coldfusion, englishman-in-new-york, gta,
  inside-the-ranks-usa, magnates-media, paper-style, steve-talks-food, the-ruling-room, toyautopsy, washington-minutes,
  wendover-productions, wonny.
  - wonny already had `caps.ai: 0.0`. That stays; `drawn` was added next to it.
  - These are text edits: line endings (CRLF/LF), 1-space indent and every other key are unchanged.
  - A script compares each file with its backup and finds no other change.
- Left as they were:
  - good-steward: 0.105 (its own value).
  - doomsday: already sets `drawn: 0.1` and `repeat_limit: 999` (#209).
- Created `style/source.json` for the 4 of the 13 "no source.json" styles whose SKILL.md sources footage through
  vf-source: meidastouch, tactical-genius, the-washington-chronicle, usa-counts.
  - Each file holds only `notes` and `ranges.caps.drawn: 0.10`.
  - source.py merges a file over its `DEFAULT_POLICY`, so licence, providers and YouTube rules stay the strict
    defaults, as before. `source.py policy` for meidastouch and usa-counts prints the same defaults (`cc_only`, 1-10 s).
- No source.json needed for the other 9: agent-flappy, atrium, born-in-lore, consumer-exposed, critical-latitude,
  fathom, neo, oversimplified, the-good-steward.
  - These are animation, code or AI-still styles. Their SKILL.md never calls vf-source, source.py or ranges.py, and
    their "footage" beats are AI stills or code.
  - critical-latitude may use public-domain drone footage, but its SKILL.md does not fetch it through vf-source.
- Coordinator add-on (pref #208): in each source.json touched here, `youtube.cc_label` "1-6 s transformed excerpt" now
  reads "1-6 s (up to 10 s when the beat needs it, pref #208) transformed excerpt".
  - Changed in 10 files: coldfusion, englishman-in-new-york, inside-the-ranks-usa, magnates-media, steve-talks-food,
    the-ruling-room, toyautopsy, washington-minutes, wendover-productions, wonny.
  - aviation, gta and paper-style have no `youtube` section.
  - Only the `cc_label` line was edited. The same old phrase is still in each file's `notes` text, and every other
    licence field is unchanged.
  - good-steward was not touched (its caps were kept), so its `cc_label` still has the old wording. Change it by hand
    if wanted.
- Check: `ranges.pol()` and `common.style_policy()` were run on every style that has a source.json. Both now give
  `drawn` 0.10 for all of them (good-steward 0.105; wonny ai 0.0). `ranges.py check` and assemble.py now agree.
- Note for usa-counts and tactical-genius (mostly drawn or code-built styles): assemble.py already held them to 10 %.
  Now `ranges.py` says so at sourcing time too. If the owner wants a higher share for them, set `caps.drawn` in their
  source.json (or `style/plan.json` `caps.drawn`, which only assemble reads).

## Risk 10: a failing stage names its cause
### run.sh (25 files: 17 `style/example/run.sh` + 8 `scripts/run.sh`, which bundle.sh copies to the bundle as-is)
- All 25 already had `set -euo pipefail`. The audit's "0/25" was about the ERR trap.
  - Unset-variable use was checked. The only optional variables are `${VF_THREADS:-...}` and wonny's `${SP:-}`, so
    `-u` is safe.
- Added on the line after `set -euo pipefail`: `trap 'echo "FAILED line $LINENO: $BASH_COMMAND" >&2' ERR`.
  - Not added: `set -E`. The DVIDS fetch subshell, wonny's background mix, and agent-flappy's `g()` report through the
    outer line, which names the failed step.
  - Not changed: other `.sh` (bundle, compare, sheet, refstudy, ...). They are local tools, not pod stages.
    atrium `engine/blender/render_all.sh` is reached through run.sh, so its failure is named by the run.sh trap.
- Tests, all passed:
  - `bash -n` on all 25 files: 0 failures.
  - Fixture runs (`scratchpad\runsh\run_case.sh`; results in `runsh\matrix.txt`):
    - Each case runs the old (backup) and the new run.sh in a temporary bundle, with stub npm, node, ffmpeg,
      python3 and sleep first on PATH.
    - 60 cases, old and new compared. 60/60 give the same exit code and the same final.mp4 result.
  - Covered:
    - pass, all 25: exit 0, no FAILED line.
    - render fails, all 25: exit 3, and the new file prints e.g. `FAILED line 6: node render.js final ...`.
    - flaky DVIDS fetch (2 FAIL rounds, then OK) on wendover, ruling-room and inside-the-ranks: the retry loop still
      works, exit 0 and no false FAILED line.
    - wonny: npm fails twice then works (retry loop), and the sound mix runs in the background when there is no mix
      (nomix): both exit 0.
    - npm fails every time: exit 1 and `FAILED line N: npm install ...`. Exception: wonny already prints its own
      reason and calls `exit 1`, so it shows no trap line.
  - First run note: a `C:/` path in PATH hid the stubs (exit 127 in old and new alike). The harness was fixed and
    rerun. The table above is from the rerun.

### kie.mjs (22 files; `call()` was identical in all of them)
- Before: `await r.json()` on an HTML page threw a SyntaxError. It was retried 4 times like a network error, then the
  script died with "Unexpected token '<'" and no HTTP status.
- Now `call()` reads the body as text and tries to parse it.
  - If the answer is not a JSON object (proxy/CDN HTML page, empty 503, ...), it retries 3 times with backoff
    (3, 6, 12 s).
  - Each retry prints `kie <path>: HTTP <status> <text>, not JSON: <first 160 chars> - retry n/3 in s`.
  - After the 3rd retry it fails with `kie <path>: HTTP <status> ..., not JSON: ... (still not JSON after 3 retries)`.
  - The error starts with "kie ", so the network-error retry does not repeat it.
  - Kie JSON errors now end with `(HTTP <status>)`.
  - Unchanged: 429/5xx JSON retries (4, 3*i s) and network-error retries (4).
- Tests (no Kie credits), all passed:
  - `node --check` on all 22 files: 0 failures.
  - A local mock of the factory proxy (`scratchpad\kiemock\mock.mjs`, pod mode: JOB_ID/JOB_TOKEN/CP_URL pointed at
    127.0.0.1) ran `kie.mjs credits`:

    | scenario | requests | exit | what happened |
    |---|---|---|---|
    | ok | 1 | 0 | answer printed |
    | 2 x HTML 502, then JSON | 3 | 0 | 2 retry lines with "HTTP 502 Bad Gateway", 10.1 s |
    | empty 503, then JSON | 2 | 0 | "(empty body)" retry line |
    | JSON code 500, then 200 | 2 | 0 | old path, unchanged |
    | JSON code 401 | 1 | 1 | "kie /chat/credit: 401 bad token (HTTP 401)" |
    | HTML 504 every time | 4 | 1 | 3 retry lines, then the error with "HTTP 504 Gateway Timeout", 22.9 s |

  - The `ok` scenario was also run through all 22 kie.mjs: 22/22 exit 0, 1 request each.
