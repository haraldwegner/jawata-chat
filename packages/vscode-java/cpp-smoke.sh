#!/usr/bin/env bash
# 35a S6 step 6, the D5 smoke for C++: one isolated editor window (its own profile under /tmp, its own virtual display) with this checkout's
# vscode-java extension, against a copy of the C++ sample and the real engine. Modelled on /tmp/35a-engine/build/s16-window-run.sh and
# packages/vscode/p2/p2-proof.sh. Not part of npm test or any suite: run once, in the background, its output in a file under /tmp.
#
#   1. checks the tools it needs and the engine jar; exit 2 with a plain message when one is missing,
#   2. copies the C++ sample into one work folder under /tmp and plants one compile error at the end of the copy of src/circle.cpp,
#   3. starts the real engine from the jar (PATH with /tmp/tools first, for ninja), records its pid, loads the copy as a project,
#   4. builds the extension when its output is missing (npm run compile, npm run compile-live),
#   5. runs `npx vscode-test --config .vscode-test.cpp.mjs` in a virtual display; the test writes the figures and <out>.ready; the script
#      takes the screenshot of the whole display into the S6 evidence folder and makes <out>.shot-taken; the test then ends,
#   6. stops only the pids it recorded (engine, window), prints one PASS or FAIL line with the exit code and the log path.
# The server setting carries --lsp, the Java form: the extension swaps it for --lsp-cpp itself for the C++ client (src/launch.ts cppLaunchOf).
#
# Usage: bash build/with-node.sh bash packages/vscode-java/cpp-smoke.sh      (from /tmp/35a-chat, in the background)
# Env:   JAWATA_SMOKE_JAR (default /tmp/35a-engine/build/dist/target/dist/jawata.jar), JAWATA_SMOKE_SAMPLE, JAWATA_SMOKE_PORT, JAWATA_CPP_EDITOR
# Exit:  0 = the test passed, the screenshot exists and is not empty · 1 = the window run did not pass · 2 = could not run

set -uo pipefail

EXT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$EXT_DIR/../.." && pwd)"
JAR="${JAWATA_SMOKE_JAR:-/tmp/35a-engine/build/dist/target/dist/jawata.jar}"
SAMPLE="${JAWATA_SMOKE_SAMPLE:-/tmp/35a-engine/org.jawata.cpp.tests/sample}"
EVID="/home/harald/CursorProjects/jawata-plans/sprint-35/mcp/35a-chat-evidence"
PNG="$EVID/S6-smoke-cpp.png"
PORT="${JAWATA_SMOKE_PORT:-8941}"
TOKEN="cpp-smoke-$$"

for tool in java xvfb-run import node npx python3; do
    command -v "$tool" >/dev/null 2>&1 || { echo "cpp-smoke: the tool $tool is not installed (exit 2)"; exit 2; }
done
[ -f "$JAR" ] || { echo "cpp-smoke: no engine jar at $JAR (exit 2)"; exit 2; }
[ -d "$SAMPLE" ] || { echo "cpp-smoke: no C++ sample at $SAMPLE (exit 2)"; exit 2; }

WS="$(mktemp -d /tmp/cpp-smoke-XXXXXX)"
OUT="$WS/figures.json"
ENGINE_LOG="$WS/engine.log"
WINDOW_LOG="$WS/window.log"
ENGINE_PID=""
WINDOW_PID=""

cleanup() {
    [ -n "$WINDOW_PID" ] && kill "$WINDOW_PID" 2>/dev/null
    [ -n "$ENGINE_PID" ] && kill "$ENGINE_PID" 2>/dev/null
}
trap cleanup EXIT INT TERM HUP

# the copies: the engine's dist, the sample, and the planted compile error at the end of the copy of circle.cpp
cp -r "$(dirname "$JAR")" "$WS/dist" || { echo "cpp-smoke: could not copy the engine dist (exit 2)"; exit 2; }
cp -r "$SAMPLE" "$WS/tree" || { echo "cpp-smoke: could not copy the sample (exit 2)"; exit 2; }
printf '\nint planted_error = undeclared_identifier;\n' >> "$WS/tree/src/circle.cpp"

# the CMake configure of the copy, as the engine's SampleCopy does it (-S <copy> -B <copy>/build, compile database exported); Ninja when ninja is on the PATH (/tmp/tools first), else Unix Makefiles
command -v cmake >/dev/null 2>&1 || { echo "cpp-smoke: the tool cmake is not installed (exit 2)"; exit 2; }
GENERATOR="Unix Makefiles"
PATH="/tmp/tools:$PATH" command -v ninja >/dev/null 2>&1 && GENERATOR="Ninja"
PATH="/tmp/tools:$PATH" cmake -S "$WS/tree" -B "$WS/tree/build" -G "$GENERATOR" -DCMAKE_EXPORT_COMPILE_COMMANDS=ON > "$WS/cmake.log" 2>&1 \
    || { echo "cpp-smoke: the cmake configure failed, see $WS/cmake.log (exit 2)"; exit 2; }

# the extension, built when its output is missing
if [ ! -f "$EXT_DIR/dist/extension.js" ] || [ ! -f "$EXT_DIR/out/test-live/cpp.test.js" ]; then
    (cd "$EXT_DIR" && npm run compile && npm run compile-live) > "$WS/build.log" 2>&1 \
        || { echo "cpp-smoke: the extension did not build, see $WS/build.log (exit 2)"; exit 2; }
fi

# the engine: started with the path of ninja first, recorded, and waited for until it prints READY
VECTOR=""
java --add-modules jdk.incubator.vector -version >/dev/null 2>&1 && VECTOR="--add-modules jdk.incubator.vector"
# shellcheck disable=SC2086
PATH="/tmp/tools:$PATH" java $VECTOR -Djawata.experience.shared.dir="$WS/store" -jar "$WS/dist/jawata.jar" \
    -data "$WS/ws" -port "$PORT" -token "$TOKEN" > "$ENGINE_LOG" 2>&1 &
ENGINE_PID=$!
READY=0
for _ in $(seq 1 120); do
    grep -q "READY" "$ENGINE_LOG" 2>/dev/null && { READY=1; break; }
    kill -0 "$ENGINE_PID" 2>/dev/null || { echo "cpp-smoke: the engine died on startup (exit 2), log $ENGINE_LOG"; exit 2; }
    sleep 1
done
[ "$READY" -eq 1 ] || { echo "cpp-smoke: the engine never printed READY in 120 s (exit 2), log $ENGINE_LOG"; exit 2; }

# the copy loaded as a project through the engine's MCP door, as s16-window-run.sh does
PROBE_PORT="$PORT" PROBE_TOKEN="$TOKEN" PROBE_PATH="$WS/tree" python3 -I - <<'PY' || { echo "cpp-smoke: could not load the sample into the engine (exit 2)"; exit 2; }
import json, os, urllib.request

def call(name, arguments):
    request = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments}}
    r = urllib.request.Request("http://127.0.0.1:%s/mcp" % os.environ["PROBE_PORT"], data=json.dumps(request).encode(),
        headers={"Authorization": "Bearer " + os.environ["PROBE_TOKEN"], "Mcp-Session-Id": "cpp-smoke", "Content-Type": "application/json"})
    body = json.loads(urllib.request.urlopen(r, timeout=180).read().decode())
    text = json.loads(body["result"]["content"][0]["text"])
    if not text.get("success"):
        raise SystemExit("%s failed: %s" % (name, text))

call("project", {"action": "add", "projectPath": os.environ["PROBE_PATH"]})
PY

SERVER="$(python3 -I -c 'import json,sys; print(json.dumps({"command":"java","args":["-jar",sys.argv[1],"--lsp","--url","http://127.0.0.1:"+sys.argv[2],"--key",sys.argv[3]]}))' "$WS/dist/jawata.jar" "$PORT" "$TOKEN")"
mkdir -p "$WS/profile/extensions" "$EVID"

# the window: one virtual display; the test and the screenshot run inside it
export JAWATA_LIVE_WORKSPACE="$WS/tree" JAWATA_LIVE_SERVER="$SERVER" JAWATA_LIVE_FILE="src/circle.cpp" JAWATA_LIVE_OUT="$OUT" \
       JAWATA_LIVE_USER_DATA="$WS/profile" JAWATA_CPP_EDITOR="${JAWATA_CPP_EDITOR:-/tmp/35a-chat/packages/vscode/.vscode-test/vscode-linux-x64-1.148.0/code}" \
       SMOKE_PNG="$PNG" SMOKE_OUT="$OUT"
(cd "$EXT_DIR" && exec xvfb-run -a bash -c '
    npx vscode-test --config .vscode-test.cpp.mjs & TEST=$!
    for _ in $(seq 1 240); do
        [ -f "$SMOKE_OUT.ready" ] && break
        kill -0 "$TEST" 2>/dev/null || break
        sleep 1
    done
    import -window root "$SMOKE_PNG" && [ -s "$SMOKE_PNG" ] && : > "$SMOKE_OUT.shot-taken"
    wait "$TEST"
') > "$WINDOW_LOG" 2>&1 &
WINDOW_PID=$!
wait "$WINDOW_PID"
STATUS=$?
WINDOW_PID=""

cleanup
[ -n "$ENGINE_PID" ] && wait "$ENGINE_PID" 2>/dev/null
ENGINE_PID=""

if [ "$STATUS" -eq 0 ] && [ -s "$PNG" ]; then
    echo "PASS cpp-smoke exit=$STATUS png=$PNG figures=$OUT window-log=$WINDOW_LOG engine-log=$ENGINE_LOG"
    exit 0
fi
echo "FAIL cpp-smoke exit=$STATUS png=$([ -s "$PNG" ] && echo present || echo missing) figures=$OUT window-log=$WINDOW_LOG engine-log=$ENGINE_LOG"
exit 1
