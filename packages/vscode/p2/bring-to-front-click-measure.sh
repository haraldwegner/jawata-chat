#!/usr/bin/env bash
# Row bring-to-front-click (28i-C2-arch-6): when the person clicks a row of the extension's Workspaces view, does the click's call
# (jawataChat.workspaceBringToFront with the row's name) bring the window that holds the row's workspace to the front, or does it open
# in the current window? The click runs in W1 (the real chat extension, --extensionDevelopmentPath, on folder c); the window that holds
# the workspace is W2 (the probe only). The studio's list is a stand-in workspaces.json in the scratch handoff folder.
# Usage (repository root):  bash packages/vscode/p2/bring-to-front-click-measure.sh case-a|case-b|case-b-nokey
#   case-a       W2 on folder a alone; the row ws-a holds folders [a], no workspaceFile: the click runs vscode.openFolder(a)
#   case-b       W2 on ws.code-workspace (folders a, b); the row ws-b carries workspaceFile: the click runs vscode.openFolder(file)
#   case-b-nokey the control: exactly case-b without the workspaceFile key: the click looks for a temp file that does not exist
# Nothing of the person's is touched: an isolated profile and extensions folder under /tmp, a virtual display of the script's own.
# Exit: 0 verdict is not cannot-tell, 1 cannot-tell, 2 could not run. Its analysis: /tmp/28i-s2-chat-measure/<case>/analysis.txt.
set -uo pipefail

CASE="${1:-}"
case "$CASE" in case-a|case-b|case-b-nokey) ;; *) echo "usage: bash packages/vscode/p2/bring-to-front-click-measure.sh case-a|case-b|case-b-nokey (got '$CASE'): stopped (exit 2)"; exit 2 ;; esac

HERE="$(cd "$(dirname "$0")" && pwd)"            # packages/vscode/p2
VSC="$(cd "$HERE/.." && pwd)"                    # packages/vscode
REPO="$(cd "$HERE/../../.." && pwd)"             # the repository root (the worktree)
PROBE="$HERE/bringfront-probe"
STUB="$VSC/test-markers/stub-studio.mjs"
EDITOR_DIR="${BF_EDITOR_DIR:-/home/harald/CursorProjects/jawata-chat/packages/vscode/.vscode-test/vscode-linux-x64-1.147.0}"
CODE="$EDITOR_DIR/code"
NODE="$(command -v node 2>/dev/null)"
OUT="/tmp/28i-s2-chat-measure/$CASE"
ROOT="/tmp/jawata-bfc-$$"
BF="$ROOT/bf"
HANDOFF="$ROOT/handoff"
XVFB_PID=""; W1PID=""; W2PID=""; DN=""

[ -x "$CODE" ] || { echo "the editor is missing: $CODE (exit 2); nothing is downloaded"; exit 2; }
[ -f "$PROBE/main.js" ] || { echo "the probe is missing: $PROBE/main.js (exit 2)"; exit 2; }
[ -f "$PROBE/package.json" ] || { echo "the probe is missing: $PROBE/package.json (exit 2)"; exit 2; }
[ -f "$STUB" ] || { echo "the stub studio is missing: $STUB (exit 2)"; exit 2; }
[ -n "$NODE" ] || { echo "node is missing on the PATH (exit 2); run it through build/with-node.sh"; exit 2; }
command -v Xvfb >/dev/null || { echo "Xvfb is missing (exit 2)"; exit 2; }
command -v python3 >/dev/null || { echo "python3 is missing (exit 2)"; exit 2; }
MAIN="$(python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))['main'])" "$VSC/package.json" 2>/dev/null)"
[ -n "$MAIN" ] && [ -f "$VSC/$MAIN" ] || { echo "the extension is not built: $VSC/$MAIN is missing; run the row package-build first (exit 2)"; exit 2; }

cleanup() {
    rc=$?
    for p in $W1PID $W2PID $XVFB_PID; do kill "$p" 2>/dev/null; done
    pkill -f -- "$ROOT" 2>/dev/null
    sleep 2
    for p in $W1PID $W2PID $XVFB_PID; do kill -9 "$p" 2>/dev/null; done
    pkill -9 -f -- "$ROOT" 2>/dev/null
    mkdir -p "$OUT"
    for f in "$BF/state.log" "$ROOT/editor.out" "$ROOT/editor2.out" "$ROOT/studio.log" "$ROOT/xvfb.out" "$OUT/analysis.txt"; do
        [ -f "$f" ] && cp "$f" "$OUT/" 2>/dev/null
    done
    rm -rf "$ROOT"
    exit "$rc"
}

rm -rf "$OUT"; mkdir -p "$OUT"
mkdir -p "$ROOT/a" "$ROOT/b" "$ROOT/c" "$ROOT/profile/User" "$ROOT/ext" "$ROOT/home" "$BF" "$HANDOFF" "$ROOT/build"
trap cleanup EXIT INT TERM HUP
echo "a" > "$ROOT/a/a.txt"; echo "b" > "$ROOT/b/b.txt"; echo "c" > "$ROOT/c/c.txt"
WS="$ROOT/ws.code-workspace"
cat > "$WS" <<JSON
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

# (b) the probe folder and extensions.json, written into the scratch extensions folder (the probe of bring-to-front-measure.sh)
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

# (c) the isolated profile: no restore of windows (a second launch must not reopen the workspace file), no updates, and the
# studio setting of the chat with the stub studio, which answers at once and writes nothing into workspaces.json
cat > "$ROOT/profile/User/settings.json" <<JSON
{
  "window.restoreWindows": "none",
  "workbench.startupEditor": "none",
  "update.mode": "none",
  "extensions.autoCheckUpdates": false,
  "telemetry.telemetryLevel": "off",
  "jawataChat.studio": {"command": "$NODE", "args": ["$STUB", "$ROOT/studio.log", "$HANDOFF", "http://127.0.0.1:9"], "handoffDir": "$HANDOFF"}
}
JSON

# (d) the stand-in studio's list: the row of this case, held by another window (an id that is not the acting window's)
python3 -I - "$CASE" "$HANDOFF" "$ROOT/a" "$ROOT/b" "$WS" <<'PY'
import json, sys
case, handoff, a, b, ws = sys.argv[1:]
row = {"name": "ws-a" if case == "case-a" else "ws-b", "running": True, "windows": ["other-window"], "agents": None,
       "folders": [a] if case == "case-a" else [a, b]}
if case == "case-b":
    row["workspaceFile"] = ws
json.dump({"version": 1, "workspaces": [row]}, open(handoff + "/workspaces.json", "w"))
print("ROW " + json.dumps(row, sort_keys=True))
PY

cat > "$ROOT/build/check.py" <<'PY'
import json, sys
mode, log, key = sys.argv[1:4]
rows = []
try:
    rows = [json.loads(l) for l in open(log) if l.strip()]
except FileNotFoundError:
    pass
sids = {r["sid"] for r in rows}
if mode == "w2":
    # the holder of the workspace: its workspace file is the key, or it holds the key as its only folder with no workspace file
    print(1 if any(r["workspaceFile"] == key or (r["workspaceFile"] is None and r["folders"] == [key]) for r in rows) else 0)
elif mode == "w1":
    print(1 if len(sids) >= 2 and any(r["workspaceFile"] is None and key in r["folders"] for r in rows) else 0)
PY

ARGS=(--user-data-dir "$ROOT/profile" --extensions-dir "$ROOT/ext" --no-sandbox --disable-gpu --disable-workspace-trust \
      --skip-release-notes --skip-welcome --new-window)
if [ "$CASE" = "case-a" ]; then HOLD="$ROOT/a"; else HOLD="$WS"; fi

# W2: the window that holds the workspace (the probe only), the first launch
env -i "${EV[@]}" "$CODE" "${ARGS[@]}" "$HOLD" > "$ROOT/editor.out" 2>&1 &
W2PID=$!
ok=""
for _ in $(seq 1 90); do
    [ "$(python3 -I "$ROOT/build/check.py" w2 "$BF/state.log" "$HOLD")" = 1 ] && { ok=1; break; }
    sleep 1
done
[ -n "$ok" ] || { echo "COULD-NOT-RUN: W2 (the window that holds the workspace) did not log its state within 90 s (exit 2)"; tail -5 "$ROOT/editor.out"; exit 2; }

# W1: the clicking window on folder c, with the real chat extension of this worktree, a second launch in the same instance
env -i "${EV[@]}" "$CODE" "${ARGS[@]}" --extensionDevelopmentPath="$VSC" "$ROOT/c" > "$ROOT/editor2.out" 2>&1 &
W1PID=$!
w1=""
for _ in $(seq 1 90); do
    [ "$(python3 -I "$ROOT/build/check.py" w1 "$BF/state.log" "$ROOT/c")" = 1 ] && { w1=1; break; }
    sleep 1
done
if [ -z "$w1" ]; then
    echo "COULD-NOT-RUN: no window on folder c without a workspace file appeared within 90 s (exit 2)"
    tail -5 "$ROOT/editor2.out"
    exit 2
fi

# the click: the probe of W1 (the window with no workspace file that holds folder c) runs the command once, when it is registered
if [ "$CASE" = "case-a" ]; then TARGET="$ROOT/a"; else TARGET="$WS"; fi
if [ "$CASE" = "case-a" ]; then NAME="ws-a"; else NAME="ws-b"; fi
python3 -I - "$BF/act.json.tmp" "$ROOT/c" "$TARGET" "$NAME" <<'PY'
import json, sys
out, actor, target, name = sys.argv[1:]
json.dump({"command": "jawataChat.workspaceBringToFront", "arguments": [name], "actorFolder": actor, "target": target}, open(out, "w"))
PY
mv "$BF/act.json.tmp" "$BF/act.json"
for _ in $(seq 1 60); do
    grep -q '"tag":"ACT"' "$BF/state.log" 2>/dev/null && break
    sleep 1
done
sleep 15

# the analysis: the last state line of each session, the ACT and ERR lines, and the verdict (the rules of bring-to-front-measure.sh)
python3 -I - "$BF/state.log" "$TARGET" "$WS" "$HOLD" "$CASE" <<'PY' | tee "$OUT/analysis.txt"
import json, sys
path, target, wsfile, hold, case = sys.argv[1:]
rows = [json.loads(l) for l in open(path) if l.strip()] if __import__("os").path.exists(path) else []
sids = []
for r in rows:
    if r["sid"] not in sids: sids.append(r["sid"])
state = [r for r in rows if r["tag"] not in ("ACT", "ERR")]
last = {}
for r in state: last[r["sid"]] = r
for sid in sids:
    if sid in last: print("LAST", sid, json.dumps(last[sid], sort_keys=True))
acts = [i for i, r in enumerate(rows) if r["tag"] == "ACT"]
for i in acts: print("ACTLINE", json.dumps(rows[i], sort_keys=True))
for r in rows:
    if r["tag"] == "ERR": print("ERRLINE", json.dumps(r, sort_keys=True))
if not acts:
    print("VERDICT cannot-tell: the acting window logged no ACT line"); sys.exit(0)
ai = acts[0]
actor = rows[ai]["sid"]
before = {}
for r in rows[:ai]:
    if r["tag"] not in ("ACT", "ERR"): before[r["sid"]] = r
after = [r for r in rows[ai + 1:] if r["tag"] not in ("ACT", "ERR")]
seen_after = []
for r in after:
    if r["sid"] not in seen_after: seen_after.append(r["sid"])
print("SIDS_AFTER", len(set(sids)), "distinct sessions in total;", len(seen_after), "logged after the act")
def holds(r):
    return r["workspaceFile"] == wsfile if case != "case-a" else (r["workspaceFile"] is None and r["folders"] == [hold])
w2 = [sid for sid in sids if sid in before and sid != actor and holds(before[sid])]
if not w2:
    print("VERDICT cannot-tell: no window of the workspace (" + ("folder a" if case == "case-a" else "the workspace file") + ") before the act"); sys.exit(0)
w2 = w2[0]
w2_before, w2_now = before[w2], last.get(w2)
w2_unchanged = w2_now is not None and w2_now["folders"] == w2_before["folders"] and w2_now["workspaceFile"] == w2_before["workspaceFile"]
actor_now = last.get(actor)
actor_before = before.get(actor)
actor_changed = actor_now is not None and actor_before is not None and (actor_now["folders"] != actor_before["folders"] or actor_now["workspaceFile"] != actor_before["workspaceFile"])
actor_target = actor_now is not None and (actor_now["workspaceFile"] == target or target in (actor_now["folders"] or []))
new_sid = [sid for sid in seen_after if sid != actor and sid not in before]
new_target = any(last[s]["workspaceFile"] == target or target in (last[s]["folders"] or []) for s in new_sid if s in last)
third = [sid for sid in sids if sid not in before and sid != actor and sid not in new_sid]
w2_focus_after = [r for r in after if r["sid"] == w2 and r["focused"] is True]
if (actor_changed and actor_target and w2_unchanged) or (new_target and w2_unchanged):
    print("VERDICT opens-in-current-window")
elif w2_focus_after and w2_unchanged and not actor_changed and not third:
    print("VERDICT brings-window-to-front")
else:
    why = []
    if not w2_unchanged: why.append("the window of the workspace changed")
    if not w2_focus_after: why.append("no focus=true was logged for that window after the act")
    if actor_changed: why.append("the acting window's folders changed")
    if third: why.append("a third session was logged")
    print("VERDICT cannot-tell: " + ("; ".join(why) or "no rule matched"))
PY
VERDICT="$(grep '^VERDICT' "$OUT/analysis.txt" | tail -1)"
case "$VERDICT" in
    "VERDICT cannot-tell"*) echo "$VERDICT"; exit 1 ;;
    "VERDICT "*) echo "$VERDICT"; exit 0 ;;
    *) echo "COULD-NOT-RUN: no verdict line from the analysis (exit 2)"; exit 2 ;;
esac
