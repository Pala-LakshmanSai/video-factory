#!/bin/bash
# End-to-end check of scripts/vf against the live sync service with two simulated machines (A = this repo,
# B = a temp copy). Uses a throwaway root under .vf/local/, untracked at the end. Run: scripts/vf-selftest.sh
set -euo pipefail
A="$(cd "$(dirname "$0")/.." && pwd)"
# synced @repo folders live in the main checkout even when this runs from a git worktree (scripts/vf.mjs MAIN)
M="$(cd "$(git -C "$A" rev-parse --path-format=absolute --git-common-dir 2>/dev/null)/.." 2>/dev/null && pwd)"; [ -d "$M/.vf" ] || M="$A"
B="$(mktemp -d)"
ROOT="selftest-$(date +%s)"
DIR="vf-selftest-tmp/$ROOT" # no dot segment: sync refuses roots under .git, .claude, .vf ...
fail() { echo "FAIL: $*"; node "$A/scripts/vf.mjs" untrack "$ROOT" >/dev/null 2>&1 || true; exit 1; }
trap 'node "$A/scripts/vf.mjs" untrack "$ROOT" >/dev/null 2>&1 || true; rm -rf "$B" "$M/$DIR" "$M/.vf/local/conflicts/$ROOT"; rmdir "$M/vf-selftest-tmp" 2>/dev/null || true' EXIT
mkdir -p "$B/scripts" "$B/.vf" && cp "$A"/scripts/*.mjs "$B/scripts/" && cp "$A/.vf/config.json" "$B/.vf/"
vfA() { node "$A/scripts/vf.mjs" "$@"; }
vfB() { node "$B/scripts/vf.mjs" "$@"; }

mkdir -p "$M/$DIR/sub" "$M/$DIR/node_modules"
echo hello > "$M/$DIR/a.txt"; printf '#!/bin/sh\necho hi\n' > "$M/$DIR/sub/run.sh"; chmod +x "$M/$DIR/sub/run.sh"
: > "$M/$DIR/empty"; head -c 9000000 /dev/urandom > "$M/$DIR/big.bin"; echo skip > "$M/$DIR/node_modules/x"
vfA track "$ROOT" "@repo/$DIR" >/dev/null

vfB pull >/dev/null
cmp -s "$M/$DIR/big.bin" "$B/$DIR/big.bin" || fail "big file differs on B"
[ "$(cat "$B/$DIR/a.txt")" = hello ] || fail "packed small file differs on B"
[ -x "$B/$DIR/sub/run.sh" ] || fail "exec bit lost"
[ -f "$B/$DIR/empty" ] || fail "empty file missing"
[ ! -e "$B/$DIR/node_modules" ] || fail "excluded folder synced"

echo fromB > "$B/$DIR/a.txt"; rm "$B/$DIR/empty"; echo new > "$B/$DIR/sub/new.md"
vfB push >/dev/null; vfA pull >/dev/null
[ "$(cat "$M/$DIR/a.txt")" = fromB ] && [ ! -e "$M/$DIR/empty" ] && [ -f "$M/$DIR/sub/new.md" ] || fail "B's edit/delete/add not on A"

echo A2 > "$M/$DIR/a.txt"; echo B2 > "$B/$DIR/a.txt"
vfB push >/dev/null; vfA push >/dev/null 2>&1 || true
vfA status | grep -q "CONFLICT $ROOT:a.txt" || fail "conflict not detected"
[ "$(cat "$M/$DIR/a.txt")" = A2 ] || fail "local file overwritten during conflict"
vfA resolve "$ROOT:a.txt" --keep local >/dev/null; vfA push >/dev/null; vfB pull >/dev/null
[ "$(cat "$B/$DIR/a.txt")" = A2 ] || fail "resolved version did not reach B"

# a fresh machine (no state) with a stale copy of a file deleted elsewhere: held as a conflict, never resurrected
echo stale > "$M/$DIR/gone.txt"; vfA push >/dev/null; vfB pull >/dev/null
rm "$M/$DIR/gone.txt"; vfA push >/dev/null
rm -f "$B"/.vf/local/state*.json; vfB push >/dev/null 2>&1 || true
vfB status | grep -q "CONFLICT $ROOT:gone.txt" || fail "stale copy of a deleted file not held as a conflict"
vfA pull >/dev/null; [ ! -e "$M/$DIR/gone.txt" ] || fail "deleted file resurrected"
vfB resolve "$ROOT:gone.txt" --keep remote >/dev/null; [ ! -e "$B/$DIR/gone.txt" ] || fail "resolve --keep remote kept a deleted file"

# a fresh machine (project folder deleted, ~/.claude/skills kept) with an outdated copy of a changed file: the shared
# version wins, the old copy is backed up, no conflict
echo old > "$M/$DIR/kept.txt"; vfA push >/dev/null; vfB pull >/dev/null
echo new > "$M/$DIR/kept.txt"; vfA push >/dev/null
rm -f "$B"/.vf/local/state*.json; vfB pull >/dev/null
[ "$(cat "$B/$DIR/kept.txt")" = new ] || fail "fresh machine kept an outdated copy"
[ "$(cat "$B/.vf/local/replaced/$ROOT/kept.txt")" = old ] || fail "outdated copy not backed up"
vfB status | grep -q "CONFLICT $ROOT:kept.txt" && fail "outdated copy on a fresh machine reported as a conflict"

# a conflict held for a file this machine never synced (left by an older vf) clears itself on the next pull
echo older > "$B/$DIR/kept.txt"
node -e 'const f=process.argv[1],k=process.argv[2]+"\u0000kept.txt",s=JSON.parse(require("fs").readFileSync(f));s.conflicts[k]=s.files[k].sha;delete s.files[k];require("fs").writeFileSync(f,JSON.stringify(s))' "$(ls "$B"/.vf/local/state*.json)" "$ROOT"
vfB pull >/dev/null
[ "$(cat "$B/$DIR/kept.txt")" = new ] || fail "old unsynced conflict not cleared by pull"
vfB status | grep -q "CONFLICT $ROOT:kept.txt" && fail "old unsynced conflict still listed"

# state that missed a commit (server already has the local content) + a new file in the same commit: no false
# conflict, and the stale entry does not block the new file
node -e 'const f=process.argv[1],s=JSON.parse(require("fs").readFileSync(f));s.files[process.argv[2]+"\u0000a.txt"].sha="0".repeat(64);require("fs").writeFileSync(f,JSON.stringify(s))' "$(ls "$B"/.vf/local/state*.json)" "$ROOT"
echo c > "$B/$DIR/c.txt"; vfB push >/dev/null 2>&1 || true
vfB status | grep -q CONFLICT && fail "false conflict for content the server already has"
vfA pull >/dev/null; [ -f "$M/$DIR/c.txt" ] || fail "new file blocked by a stale entry in the same commit"

# a rename that only changes letter case (one commit: add A.txt + delete a.txt) keeps the file on every machine
mv "$M/$DIR/a.txt" "$M/$DIR/tmp.txt"; mv "$M/$DIR/tmp.txt" "$M/$DIR/A.txt"; vfA push >/dev/null; vfB pull >/dev/null
[ "$(cat "$B/$DIR/A.txt")" = A2 ] || fail "case-only rename lost the file on B"
ls "$B/$DIR" | grep -qx A.txt || fail "case-only rename: B kept the old name"
vfB push >/dev/null 2>&1; vfA pull >/dev/null; [ "$(cat "$M/$DIR/A.txt")" = A2 ] || fail "case-only rename bounced back to A as a delete"

mv "$M/$DIR" "$M/$DIR.away"; vfA push 2>&1 | grep -q "is missing" || { mv "$M/$DIR.away" "$M/$DIR"; fail "missing folder not guarded"; }
mv "$M/$DIR.away" "$M/$DIR"
vfA untrack "$ROOT" >/dev/null
echo "PASS: vf two-machine selftest ($ROOT)"
