#!/usr/bin/env bash
# The screens row (28l S7 e3): an isolated editor window opens the screens view against a stand-in studio, a stand-in door and a
# stand-in engine (screens-proof/standInStudio.mjs), and the test reads one answer from the page (out/test-visual/screens-reach.test.js).
# Usage (repository root, through the row screens-reach-locked of jawata-commands.md):  bash packages/vscode/screens-proof/screens-proof.sh <break>
#   none           the real run: both stand-ins run; expected PASS
#   door-refuses   the door refuses every key; expected FAIL
#   engine-off     the answer file names a closed port and no engine runs; expected FAIL
#   default-setting  the setting jawataChat.screens is left out; the window must find no screens view; expected PASS
# Prints one PASS screens-reach <break> or FAIL screens-reach <break> line. Exit: 0 = PASS, 1 = FAIL (the window did not read both
# answers), 2 = could not run (a check failed before the window ran, or the window left no result). It starts no real agent and no real
# studio. On exit it kills the stand-in studio by the pid it wrote and the editor processes it started, and nothing else, then removes
# its scratch folder.
set -uo pipefail

BREAK="${1:-}"
case "$BREAK" in none|door-refuses|engine-off|default-setting) ;; *) echo "usage: bash packages/vscode/screens-proof/screens-proof.sh none|door-refuses|engine-off|default-setting (got '$BREAK'): stopped (exit 2)"; exit 2 ;; esac
# the setting is written for the other modes and left out for default-setting; the window must see the view only when it is written
if [ "$BREAK" = "default-setting" ]; then SCREENS_SETTING="absent"; EXPECT="absent"; STAND_BREAK="none"; else SCREENS_SETTING="true"; EXPECT="shown"; STAND_BREAK="$BREAK"; fi

HERE="$(cd "$(dirname "$0")" && pwd)"           # packages/vscode/screens-proof
VSC="$(cd "$HERE/.." && pwd)"                   # packages/vscode
REPO="$(cd "$HERE/../../.." && pwd)"            # the repository root
EDITOR="$VSC/.vscode-test/vscode-linux-x64-1.148.0"
CLI="$REPO/node_modules/@vscode/test-cli/out/bin.mjs"
NODE="$(command -v node || true)"
STAND_IN="$HERE/standInStudio.mjs"
OUT="${JAWATA_SCREENS_OUT:-/tmp/jawata-screens-proof-out}"
T="/tmp/jawata-screens-proof-$$"
WINDOW_LIMIT=330
WPID=""
EDITOR_PIDS=""

# the checks before anything is made
[ -d "$EDITOR" ] || { echo "the editor 1.148.0 is not cached under packages/vscode/.vscode-test (exit 2): nothing is downloaded"; exit 2; }
[ -f "$CLI" ] || { echo "missing: $CLI (exit 2)"; exit 2; }
[ -f "$VSC/out/test-visual/screens-reach.test.js" ] || { echo "packages/vscode/out/test-visual/screens-reach.test.js is missing: run the rows build first (exit 2)"; exit 2; }
[ -f "$STAND_IN" ] || { echo "missing: $STAND_IN (exit 2)"; exit 2; }
for tool in xvfb-run python3 pgrep; do command -v "$tool" >/dev/null || { echo "$tool is missing (exit 2)"; exit 2; }; done
[ -n "$NODE" ] || { echo "node is missing (exit 2)"; exit 2; }

mkdir -p "$T/handoff" "$T/user-data/User" "$T/extensions" "$T/home" "$T/window" "$OUT" || { echo "the scratch folder could not be made (exit 2)"; exit 2; }
rm -f "$OUT/screens-reach.json"

cleanup() {
    rc=$?
    if [ -f "$T/handoff/stand-in.pid" ]; then
        sp="$(cat "$T/handoff/stand-in.pid" 2>/dev/null)"
        [ -n "$sp" ] && kill "$sp" 2>/dev/null
    fi
    [ -n "$WPID" ] && kill "$WPID" 2>/dev/null
    for p in $EDITOR_PIDS; do kill "$p" 2>/dev/null; done
    sleep 1
    for p in $EDITOR_PIDS; do kill -9 "$p" 2>/dev/null; done
    rm -rf "$T"
    exit "$rc"
}
trap cleanup EXIT INT TERM HUP

# the window's setting: the extension starts this stand-in studio as its jawataChat.studio command
python3 -I - "$T/user-data/User/settings.json" "$NODE" "$STAND_IN" "$T/handoff" "$STAND_BREAK" "$SCREENS_SETTING" <<'PY'
import json, sys
path, node, stand_in, handoff, brk, screens = sys.argv[1:]
settings = {"jawataChat.studio": {"command": node, "args": [stand_in, handoff, brk], "handoffDir": handoff}}
if screens == "true":
    settings["jawataChat.screens"] = True
with open(path, "w") as f:
    json.dump(settings, f, indent=1)
PY
[ $? -eq 0 ] || { echo "the window settings could not be written (exit 2)"; exit 2; }

# the window: a virtual display, a clean environment, its own profile and extensions folder, the test's config
(
    cd "$VSC" && exec xvfb-run -a bash -c '
        env -i DISPLAY="$DISPLAY" XAUTHORITY="${XAUTHORITY:-}" HOME="$0" PATH="$1" LANG=C.UTF-8 \
            JAWATA_SCREENS_OUT="$2" SCREENS_USER_DATA="$3" SCREENS_EXTENSIONS="$4" SCREENS_FOLDER="$5" JAWATA_SCREENS_EXPECT="$8" \
            "$6" "$7" --config .vscode-test.screens-reach.mjs --label screens-reach
    ' "$T/home" "$PATH" "$OUT" "$T/user-data" "$T/extensions" "$T/window" "$NODE" "$CLI" "$EXPECT"
) > "$T/window.log" 2>&1 &
WPID=$!

# the editor processes of this window, by the profile folder in their command line
for _ in $(seq 1 60); do
    found="$(pgrep -f -- "$T/user-data" 2>/dev/null | tr '\n' ' ')"
    [ -n "$found" ] && { EDITOR_PIDS="$found"; break; }
    kill -0 "$WPID" 2>/dev/null || break
    sleep 1
done

waited=0
while kill -0 "$WPID" 2>/dev/null && [ "$waited" -lt "$WINDOW_LIMIT" ]; do
    sleep 1
    waited=$((waited + 1))
done
kill -0 "$WPID" 2>/dev/null && { echo "the window did not end within ${WINDOW_LIMIT} s (exit 2)"; exit 2; }
wait "$WPID" 2>/dev/null
WPID=""

RESULT="$OUT/screens-reach.json"
[ -s "$RESULT" ] || { echo "the window left no result at $RESULT (exit 2); see $T/window.log before cleanup" ; exit 2; }

if [ "$BREAK" = "default-setting" ]; then
    read -r VIEW_ABSENT < <(python3 -I -c '
import json, sys
data = json.load(open(sys.argv[1]))
print("true" if data.get("viewAbsent") is True else "false")
' "$RESULT") || { echo "the result at $RESULT could not be read (exit 2)"; exit 2; }
    echo "screens view absent: $VIEW_ABSENT"
    if [ "$VIEW_ABSENT" = "true" ]; then
        echo "PASS screens-reach default-setting"
        exit 0
    fi
    echo "FAIL screens-reach default-setting"
    exit 1
fi

read -r DOOR ENGINE < <(python3 -I -c '
import json, sys
data = json.load(open(sys.argv[1]))
print("true" if data.get("doorAnswerShown") is True else "false", "true" if data.get("engineAnswerShown") is True else "false")
' "$RESULT") || { echo "the result at $RESULT could not be read (exit 2)"; exit 2; }

echo "door answer on the page: $DOOR; engine answer on the Seats tab: $ENGINE"
if [ "$DOOR" = "true" ] && [ "$ENGINE" = "true" ]; then
    echo "PASS screens-reach $BREAK"
    exit 0
fi
echo "FAIL screens-reach $BREAK"
exit 1
