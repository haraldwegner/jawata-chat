#!/usr/bin/env bash
# Row 4 (28i-C2-arch-4): does vscode.openFolder of a workspace's FIRST folder, from a window with no workspace, focus the window that
# holds the .code-workspace file, or does it open the folder in the current window?
# Usage (repository root, row 4 of jawata-commands.md):  bash packages/vscode/p2/bring-to-front-measure.sh folder0|workspace-file
#   folder0         acts on folder a (the first folder of the workspace): the call the extension makes today
#   workspace-file  acts on the path of ws.code-workspace itself: the call the fix would make
# Editor folder: $BF_EDITOR_DIR, default the cached 1.147.0 of the main checkout. Nothing is downloaded. The script starts its own
# virtual display (Xvfb) and places the probe in the scratch extensions folder (no .vsix, no install). Exit: 0 verdict is not cannot-tell,
# 1 cannot-tell, 2 could not run.
set -uo pipefail

MODE="${1:-}"
case "$MODE" in folder0|workspace-file) ;; *) echo "usage: bash packages/vscode/p2/bring-to-front-measure.sh folder0|workspace-file (got '$MODE'): stopped (exit 2)"; exit 2 ;; esac

HERE="$(cd "$(dirname "$0")" && pwd)"
PROBE="$HERE/bringfront-probe"
EDITOR_DIR="${BF_EDITOR_DIR:-/home/harald/CursorProjects/jawata-chat/packages/vscode/.vscode-test/vscode-linux-x64-1.147.0}"
CODE="$EDITOR_DIR/code"
OUT="/tmp/28i-c2-chat/bf-$MODE"
ROOT="/tmp/jawata-bf-$$"
BF="$ROOT/bf"
XVFB_PID=""; W1PID=""; W2PID=""; DN=""

[ -x "$CODE" ] || { echo "the editor is missing: $CODE (exit 2); nothing is downloaded"; exit 2; }
[ -f "$PROBE/main.js" ] || { echo "the probe is missing: $PROBE/main.js (exit 2)"; exit 2; }
[ -f "$PROBE/package.json" ] || { echo "the probe is missing: $PROBE/package.json (exit 2)"; exit 2; }
command -v Xvfb >/dev/null || { echo "Xvfb is missing (exit 2)"; exit 2; }
command -v python3 >/dev/null || { echo "python3 is missing (exit 2)"; exit 2; }

cleanup() {
    rc=$?
    for p in $W1PID $W2PID $XVFB_PID; do kill "$p" 2>/dev/null; done
    pkill -f -- "$ROOT" 2>/dev/null
    sleep 2
    for p in $W1PID $W2PID $XVFB_PID; do kill -9 "$p" 2>/dev/null; done
    pkill -9 -f -- "$ROOT" 2>/dev/null
    mkdir -p "$OUT"
    for f in "$BF/state.log" "$ROOT/editor.out" "$ROOT/editor2.out" "$ROOT/install.out" "$ROOT/xvfb.out"; do
        [ -f "$f" ] && cp "$f" "$OUT/" 2>/dev/null
    done
    rm -rf "$ROOT"
    exit "$rc"
}

rm -rf "$OUT"; mkdir -p "$OUT"
mkdir -p "$ROOT/a" "$ROOT/b" "$ROOT/c" "$ROOT/profile" "$ROOT/ext" "$ROOT/home" "$BF" "$ROOT/build"
trap cleanup EXIT INT TERM HUP
echo "a" > "$ROOT/a/a.txt"; echo "b" > "$ROOT/b/b.txt"; echo "c" > "$ROOT/c/c.txt"
cat > "$ROOT/ws.code-workspace" <<JSON
{"folders":[{"path":"$ROOT/a"},{"path":"$ROOT/b"}]}
JSON

# (a) one virtual display of the script's own, on a display number that is free
for n in $(seq 99 140); do
    if [ ! -e "/tmp/.X11-unix/X$n" ] && [ ! -e "/tmp/.X$n-lock" ]; then DN="$n"; break; fi
done
[ -n "$DN" ] || { echo "no free display number between 99 and 140 (exit 2)"; exit 2; }
Xvfb ":$DN" -screen 0 1280x800x24 -nolisten tcp > "$ROOT/xvfb.out" 2>&1 &
XVFB_PID=$!
sleep 2
kill -0 "$XVFB_PID" 2>/dev/null || { echo "Xvfb did not start on :$DN (exit 2)"; cat "$ROOT/xvfb.out"; exit 2; }
EV=(DISPLAY=":$DN" HOME="$ROOT/home" PATH="$PATH" LANG=C.UTF-8 BF_DIR="$BF")

# (b) the probe is not installed: its folder <publisher>.<name>-<version>/ is written into the scratch extensions folder with
# package.json and main.js of the probe, and extensions.json holds one entry for it in the shape VS Code writes (recalled, not checked
# against a file). Neither editor launch takes --extensionDevelopmentPath or --disable-extensions; the probe activates at start.
cat > "$ROOT/build/mkext.py" <<'PY'
import json, os, shutil, sys
probe, ext = sys.argv[1:]
pkg = json.load(open(probe + "/package.json"))
ident = "%s.%s" % (pkg["publisher"], pkg["name"])
folder_name = "%s-%s" % (ident, pkg["version"])
dest = os.path.join(ext, folder_name)
os.makedirs(dest, exist_ok=True)
shutil.copy(probe + "/package.json", os.path.join(dest, "package.json"))
shutil.copy(probe + "/main.js", os.path.join(dest, "main.js"))
entries = [{"identifier": {"id": ident}, "version": pkg["version"],
    "location": {"$mid": 1, "path": dest, "scheme": "file"}, "relativeLocation": folder_name,
    "metadata": {"installedTimestamp": 0, "pinned": False, "source": "vsix"}}]
json.dump(entries, open(os.path.join(ext, "extensions.json"), "w"))
print("PROBE " + folder_name)
PY
python3 -I "$ROOT/build/mkext.py" "$PROBE" "$ROOT/ext" || { echo "the probe folder could not be written into the extensions folder (exit 2)"; exit 2; }
ARGS=(--user-data-dir "$ROOT/profile" --extensions-dir "$ROOT/ext" --no-sandbox --disable-gpu --disable-workspace-trust \
      --skip-release-notes --skip-welcome --new-window)

# the checks of the two windows, read from state.log
cat > "$ROOT/build/check.py" <<'PY'
import json, sys
mode, log, folder = sys.argv[1:4]
rows = []
try:
    rows = [json.loads(l) for l in open(log) if l.strip()]
except FileNotFoundError:
    pass
if mode == "w1":
    print(1 if any(r["workspaceFile"] is None and folder in r["folders"] for r in rows) else 0)
elif mode == "sids":
    print(len({r["sid"] for r in rows}))
elif mode == "last":
    last = {}
    for r in rows:
        if r["tag"] != "ACT": last[r["sid"]] = r
    for sid, r in last.items(): print("LAST", json.dumps(r, sort_keys=True))
PY

# W2: the workspace window, the first launch
env -i "${EV[@]}" "$CODE" "${ARGS[@]}" "$ROOT/ws.code-workspace" > "$ROOT/editor.out" 2>&1 &
W2PID=$!
ok=""
for _ in $(seq 1 90); do
    if [ -f "$BF/state.log" ] && grep -q 'ws.code-workspace"' "$BF/state.log"; then ok=1; break; fi
    sleep 1
done
[ -n "$ok" ] || { echo "COULD-NOT-RUN: W2 (the workspace window) did not log its state within 90 s (exit 2)"; tail -5 "$ROOT/editor.out"; exit 2; }
# what the editor found in the extensions folder, and the probe's own log: a run that finds no probe says why
{ echo "EXTENSIONS FOLDER $ROOT/ext:"; ls -RA "$ROOT/ext"; echo "PROBE LOG, first 20 lines of $BF/state.log:"; head -20 "$BF/state.log"; } > "$OUT/probe-after-w2.txt" 2>&1

# (c) W1: a second launch with folder c; wait for a state line with no workspace file and folder c (not for any second session)
env -i "${EV[@]}" "$CODE" "${ARGS[@]}" "$ROOT/c" > "$ROOT/editor2.out" 2>&1 &
W1PID=$!
w1=""
for _ in $(seq 1 90); do
    [ "$(python3 -I "$ROOT/build/check.py" w1 "$BF/state.log" "$ROOT/c")" = 1 ] && { w1=1; break; }
    sleep 1
done
if [ -z "$w1" ]; then
    echo "COULD-NOT-RUN: no window on folder c appeared (exit 2); the sessions seen:"
    python3 -I "$ROOT/build/check.py" last "$BF/state.log" "$ROOT/c"
    tail -5 "$ROOT/editor2.out"
    exit 2
fi

# the act: the window with no workspace file (W1) runs one openFolder call
if [ "$MODE" = "folder0" ]; then TARGET="$ROOT/a"; else TARGET="$ROOT/ws.code-workspace"; fi
printf '{"onlyWindowWithNoWorkspaceFile": true, "folder": "%s", "forceNewWindow": false}\n' "$TARGET" > "$BF/act.json.tmp"
mv "$BF/act.json.tmp" "$BF/act.json"
sleep 20

# the analysis: the last state line of each session, every ACT line, the sessions seen after the act, and the verdict
python3 -I - "$BF/state.log" "$TARGET" "$ROOT/ws.code-workspace" <<'PY' | tee "$OUT/analysis.txt"
import json, sys
path, target, wsfile = sys.argv[1:]
rows = [json.loads(l) for l in open(path) if l.strip()]
sids = []
for r in rows:
    if r["sid"] not in sids: sids.append(r["sid"])
last = {}
for r in rows:
    if r["tag"] != "ACT": last[r["sid"]] = r
for sid in sids:
    if sid in last: print("LAST", sid, json.dumps(last[sid], sort_keys=True))
acts = [i for i, r in enumerate(rows) if r["tag"] == "ACT"]
for i in acts: print("ACTLINE", json.dumps(rows[i], sort_keys=True))
if not acts:
    print("VERDICT cannot-tell: the acting window logged no ACT line"); sys.exit(0)
ai = acts[0]
actor = rows[ai]["sid"]
before = {}
for r in rows[:ai]: before[r["sid"]] = r
after = rows[ai + 1:]
seen_after = []
for r in after:
    if r["sid"] not in seen_after: seen_after.append(r["sid"])
print("SIDS_AFTER", len(set(sids)), "distinct sessions in total;", len(seen_after), "logged after the act")
w2 = [sid for sid in sids if sid in before and before[sid]["workspaceFile"] and before[sid]["workspaceFile"].endswith("ws.code-workspace")]
if not w2:
    print("VERDICT cannot-tell: no window of ws.code-workspace before the act"); sys.exit(0)
w2 = w2[0]
w2_before, w2_now = before[w2], last.get(w2)
w2_unchanged = w2_now is not None and w2_now["folders"] == w2_before["folders"] and w2_now["workspaceFile"] == w2_before["workspaceFile"]
actor_now = last.get(actor)
actor_changed = actor_now is not None and actor_now["folders"] != before[actor]["folders"]
new_sid = [sid for sid in seen_after if sid != actor and sid not in before]
new_target = any(target in (last[s]["folders"] or []) or last[s]["workspaceFile"] == target for s in new_sid if s in last)
third = [sid for sid in sids if sid not in before and sid != actor and sid not in new_sid]
w2_focus_after = [r for r in after if r["sid"] == w2 and r["focused"] is True]
w1_folders_same = actor_now is not None and not actor_changed
if (actor_changed and actor_now is not None and target in actor_now["folders"] and w2_unchanged) or (new_target and w2_unchanged):
    print("VERDICT opens-in-current-window")
elif w2_focus_after and w2_unchanged and w1_folders_same and not third:
    print("VERDICT brings-window-to-front")
else:
    why = []
    if not w2_unchanged: why.append("the window of ws.code-workspace changed")
    if not w2_focus_after: why.append("no focus=true was logged for that window after the act")
    if not (actor_changed or new_target): why.append("the acting window did not report the act's target")
    print("VERDICT cannot-tell: " + ("; ".join(why) or "no rule matched"))
PY
VERDICT="$(grep '^VERDICT' "$OUT/analysis.txt" | tail -1)"
case "$VERDICT" in
    "VERDICT cannot-tell"*) echo "$VERDICT"; exit 1 ;;
    "VERDICT "*) echo "$VERDICT"; exit 0 ;;
    *) echo "COULD-NOT-RUN: no verdict line from the analysis (exit 2)"; exit 2 ;;
esac
