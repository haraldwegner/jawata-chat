#!/usr/bin/env bash
# The screens record (F1, 28l S7): an isolated editor window opens the screens view against the REAL engine and the REAL studio door,
# which the studio's own row live-serve has started and described in the serve.json file. The window clicks every tab of the page and
# the recorder (JAWATA_SCREENS_RECORD) writes the answers; nothing is compared here beyond the tab count and the record count.
# Usage (repository root):  bash packages/vscode/screens-proof/screens-record.sh <serve.json path> <answers file path> [fixtures folder]
# Prints one PASS screens-record line or one FAIL screens-record line. Exit: 0 = PASS, 1 = FAIL (the window ran and the result says
# otherwise), 2 = could not run. It starts no engine and no door, and it never touches the engine, the studio or /tmp/c4-live: on exit it
# kills only the stand-in studio it started (the pid it wrote) and the editor processes found by its profile folder, then removes its
# own scratch folder. It prints no key.
set -uo pipefail

SERVE_ARG="${1:-}"
ANSWERS_ARG="${2:-}"
FIXTURES="${3:-}"                                  # optional: the fixtures folder; empty = no replay
STUDIO_ANSWERS="${JAWATA_SCREENS_STUDIO_ANSWERS:-/tmp/live-screens-answers.json}"
[ -n "$SERVE_ARG" ] && [ -n "$ANSWERS_ARG" ] || { echo "usage: bash packages/vscode/screens-proof/screens-record.sh <serve.json path> <answers file path> [fixtures folder] (exit 2)"; exit 2; }
[ -f "$SERVE_ARG" ] || { echo "serve.json is missing: $SERVE_ARG (exit 2)"; exit 2; }
SERVE="$(cd "$(dirname "$SERVE_ARG")" && pwd)/$(basename "$SERVE_ARG")"
mkdir -p "$(dirname "$ANSWERS_ARG")" || { echo "the folder of the answers file could not be made: $ANSWERS_ARG (exit 2)"; exit 2; }
ANSWERS="$(cd "$(dirname "$ANSWERS_ARG")" && pwd)/$(basename "$ANSWERS_ARG")"

HERE="$(cd "$(dirname "$0")" && pwd)"               # packages/vscode/screens-proof
VSC="$(cd "$HERE/.." && pwd)"                       # packages/vscode
REPO="$(cd "$HERE/../../.." && pwd)"                # the repository root
EDITOR="$VSC/.vscode-test/vscode-linux-x64-1.148.0"
CLI="$REPO/node_modules/@vscode/test-cli/out/bin.mjs"
NODE="$(command -v node || true)"
SERVE_STUDIO="$HERE/serveStudio.mjs"
T="/tmp/jawata-screens-record-$$"
OUT="$T/out"
WINDOW_LIMIT=330
WPID=""
EDITOR_PIDS=""

# the checks before anything is made
[ -d "$EDITOR" ] || { echo "the editor 1.148.0 is not cached under packages/vscode/.vscode-test (exit 2): nothing is downloaded"; exit 2; }
[ -f "$CLI" ] || { echo "missing: $CLI (exit 2)"; exit 2; }
[ -f "$VSC/out/test-visual/screens-record.test.js" ] || { echo "packages/vscode/out/test-visual/screens-record.test.js is missing: run the rows build first (exit 2)"; exit 2; }
[ -f "$SERVE_STUDIO" ] || { echo "missing: $SERVE_STUDIO (exit 2)"; exit 2; }
for tool in xvfb-run python3 pgrep; do command -v "$tool" >/dev/null || { echo "$tool is missing (exit 2)"; exit 2; }; done
[ -n "$NODE" ] || { echo "node is missing (exit 2)"; exit 2; }

ENGINE_URL="$(python3 -I - "$SERVE" <<'PY' 2>/dev/null
import json, sys
try:
    data = json.load(open(sys.argv[1]))
except Exception:
    sys.exit(2)
missing = [k for k in ("engineUrl", "engineToken", "doorUrl", "doorKey", "workspace") if k not in data]
if missing:
    sys.exit(2)
url = str(data["engineUrl"])
if url.endswith("/screens"):
    url = url[:-len("/screens")]
print(url + "/mcp")
PY
)" || { echo "serve.json does not parse or lacks a field: $SERVE (exit 2)"; exit 2; }
# the engine is tested by its address, not by a pid: serve.json carries the pids of the studio's own pid namespace. Any HTTP status
# (the engine answers a GET of /mcp with 405 before it looks for a token) is an answer; a refused or reset connection, or no answer in 10 s, is none.
python3 -I - "$ENGINE_URL" <<'PY' 2>/dev/null || { echo "the engine of serve.json did not answer at $ENGINE_URL (exit 2)"; exit 2; }
import sys, urllib.error, urllib.request
try:
    urllib.request.build_opener(urllib.request.ProxyHandler({})).open(sys.argv[1], timeout=10)
except urllib.error.HTTPError:
    pass
except Exception:
    sys.exit(1)
PY

mkdir -p "$T/handoff" "$T/user-data/User" "$T/extensions" "$T/home" "$T/window" "$OUT" || { echo "the scratch folder could not be made (exit 2)"; exit 2; }
rm -f "$ANSWERS"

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

# the window's setting: the extension starts serveStudio.mjs as its jawataChat.studio command, and it writes the handoff files
python3 -I - "$T/user-data/User/settings.json" "$NODE" "$SERVE_STUDIO" "$T/handoff" "$SERVE" <<'PY'
import json, sys
path, node, serve_studio, handoff, serve = sys.argv[1:]
settings = {
    "jawataChat.studio": {"command": node, "args": [serve_studio, handoff, serve], "handoffDir": handoff},
    "jawataChat.screens": True,
}
with open(path, "w") as f:
    json.dump(settings, f, indent=1)
PY
[ $? -eq 0 ] || { echo "the window settings could not be written (exit 2)"; exit 2; }

# the window: a virtual display, a clean environment, its own profile and extensions folder, the record's config
(
    cd "$VSC" && exec xvfb-run -a bash -c '
        env -i DISPLAY="$DISPLAY" XAUTHORITY="${XAUTHORITY:-}" HOME="$0" PATH="$1" LANG=C.UTF-8 \
            JAWATA_SCREENS_OUT="$2" SCREENS_USER_DATA="$3" SCREENS_EXTENSIONS="$4" SCREENS_FOLDER="$5" JAWATA_SCREENS_RECORD="$8" JAWATA_SCREENS_FIXTURES="$9" JAWATA_SCREENS_STUDIO_ANSWERS="${10}" \
            "$6" "$7" --config .vscode-test.screens-record.mjs --label screens-record
    ' "$T/home" "$PATH" "$OUT" "$T/user-data" "$T/extensions" "$T/window" "$NODE" "$CLI" "$ANSWERS" "$FIXTURES" "$STUDIO_ANSWERS"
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

RESULT="$OUT/screens-record.json"
[ -s "$RESULT" ] || { echo "the window left no result (exit 2); see $T/window.log before cleanup"; exit 2; }

read -r TABS COUNT < <(python3 -I -c '
import json, sys
data = json.load(open(sys.argv[1]))
print(len(data.get("tabsClicked", [])), int(data.get("recordedCount", 0)))
' "$RESULT") || { echo "the result at $RESULT could not be read (exit 2)"; exit 2; }

if [ "$TABS" = "7" ] && [ "$COUNT" -gt 0 ]; then
    echo "PASS screens-record $COUNT calls recorded"
    exit 0
fi
echo "FAIL screens-record tabsClicked=$TABS recordedCount=$COUNT"
exit 1
