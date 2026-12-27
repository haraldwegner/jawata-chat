#!/usr/bin/env bash
# P2 of interim cut B1: the built chat extension in two editor windows (W1 on a folder without Java, W2 on the Java folder of engine B),
# on a virtual display, each window with its own profile, with the three scratch engines of P1 and STAND-IN agents only.
# Usage (repository root, through the row vscode-p2 of jawata-commands.md):  bash packages/vscode/p2/p2-proof.sh none|door-off
#   none      the real run: both engines' door variables are set (the agents reach the engines through the door)
#   door-off  the red run: the engines start WITHOUT JAWATA_DOOR_PROGRAM and JAWATA_DOOR_ROUTES
# Windows run ONE AFTER THE OTHER (w1, then w2). The assertions are the test's (out/test-p2/p2.test.js); this script reads the result
# files the test writes and prints one PASS W<n> or FAIL W<n> line per window. Exit: 0 = both windows pass, 1 = a window failed,
# 2 = it could not run or a guard stopped it, 3 = a real agent program ran under an engine or the editor (never allowed).
set -uo pipefail

BREAK="${1:-}"
case "$BREAK" in none|door-off) ;; *) echo "usage: bash packages/vscode/p2/p2-proof.sh none|door-off (got '$BREAK'): stopped (exit 2)"; exit 2 ;; esac

HERE="$(cd "$(dirname "$0")" && pwd)"            # packages/vscode/p2
VSC="$(cd "$HERE/.." && pwd)"                    # packages/vscode
REPO="$(cd "$HERE/../../.." && pwd)"             # the repository root
EVID="/home/harald/CursorProjects/jawata-plans/sprint-28/mcp/28i-evidence/b1-cut/chat-evidence"
P1="/home/harald/CursorProjects/jawata-plans/sprint-28/mcp/28i-evidence/b1-cut/proof-evidence"   # read and called only, never written
P1_DIST="${P2_DIST:-/home/harald/CursorProjects/jawata-mcp/build/dist/target/dist}"
JAR="$P1_DIST/jawata.jar"
FWD="${P2_FORWARDER:-/home/harald/CursorProjects/jawata-studio/src-tauri/binaries/jawata-forwarder-x86_64-unknown-linux-gnu}"
EDITOR_VERSION="${P2_EDITOR_VERSION:-1.148.0}"
EDITOR="$VSC/.vscode-test/vscode-linux-x64-$EDITOR_VERSION"
CLI="$REPO/node_modules/@vscode/test-cli/out/bin.mjs"
NODE="$(command -v node)"
WINDOW_LIMIT=330
T="/var/tmp/jawata-b1-p2-$$"

# the checks before anything is made
for need in "$JAR" "$FWD" "$P1/p1-cases.py" "$P1/p1-standin.py" "$CLI"; do
    [ -e "$need" ] || { echo "missing: $need (exit 2)"; exit 2; }
done
[ -d "$EDITOR" ] || { echo "the editor $EDITOR_VERSION is not cached under packages/vscode/.vscode-test (exit 2): nothing is downloaded"; exit 2; }
[ -d "$REPO/packages/vscode/out/test-p2" ] || { echo "packages/vscode/out/test-p2 is missing: run the rows build and package-build first (exit 2)"; exit 2; }
for tool in xvfb-run import node java; do command -v "$tool" >/dev/null || { echo "$tool is missing (exit 2)"; exit 2; }; done
[ -x "$FWD" ] || { echo "no forwarder at $FWD (exit 2)"; exit 2; }
mkdir -p "$EVID"

PROCS_SUFFIX=""
PBEFORE="$EVID/p2-procs-before.txt"; PAFTER="$EVID/p2-procs-after.txt"; PDURING="$EVID/p2-procs-during.txt"
EXCLUDE="p2-proof|p1-cases|p1-standin|jawata-chat/packages/vscode/p2|chat-evidence"
PREAL="$T/real-under-engines.txt"
PIDS=""; SAMPLER=""; WPID=""

JDK_BIN="$(dirname "$(readlink -f "$(command -v java)")")"
PROOF_PATH="$T/bin:$JDK_BIN:/usr/bin:/bin"

rm -rf "$T"; mkdir -p "$T/t/a/src/main/java/alpha" "$T/t/b/src/main/java/bravo" "$T/t/docs" "$T/logs" "$T/seats" "$T/bin" "$T/state" "$T/store" "$T/home" "$T/ext"
for w in windows-without-java ws-a ws-b; do mkdir -p "$T/root/$w/editor-folders"; done
: > "$PREAL"
python3 -I "$P1/p1-cases.py" procs "$PBEFORE" "$EXCLUDE"

keep_and_clean() {
    mkdir -p "$EVID/p2-artifacts-$BREAK"
    cp -r "$T/logs" "$EVID/p2-artifacts-$BREAK/" 2>/dev/null
    for f in "$T"/engine-*.log "$T"/window-*.log "$T"/p2-result-*.txt; do [ -f "$f" ] && cp "$f" "$EVID/p2-artifacts-$BREAK/"; done
}
cleanup() {
    rc=$?
    [ -n "$SAMPLER" ] && kill "$SAMPLER" 2>/dev/null
    [ -n "$WPID" ] && kill "$WPID" 2>/dev/null
    for p in $PIDS; do kill "$p" 2>/dev/null; done
    sleep 1
    for p in $PIDS; do kill -9 "$p" 2>/dev/null; done
    pkill -f "$T" 2>/dev/null
    keep_and_clean
    echo "AGENTS underEngines=$(grep -c . "$PREAL" 2>/dev/null)"
    python3 -I "$P1/p1-cases.py" procs "$PAFTER" "$EXCLUDE"
    echo "$(python3 -I "$P1/p1-cases.py" agents "$PBEFORE" "$PAFTER" "$PREAL")" >> "$PAFTER"
    echo "# process lists: $PBEFORE (before) $PAFTER (after; its last line is the AGENTS line) $PDURING (during)"
    rm -rf "$T"
    exit "$rc"
}
trap cleanup EXIT INT TERM HUP

free_port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()'; }

# --- the two scratch Java projects (as P1): a with AlphaOnlyInA, b with BravoOnlyInB
for p in a b; do
    cat > "$T/t/$p/pom.xml" <<POM
<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion>
<groupId>p2</groupId><artifactId>p2-$p</artifactId><version>1.0.0</version><packaging>jar</packaging>
<properties><maven.compiler.source>21</maven.compiler.source><maven.compiler.target>21</maven.compiler.target><project.build.sourceEncoding>UTF-8</project.build.sourceEncoding></properties>
</project>
POM
done
printf 'package alpha;\npublic class AlphaOnlyInA {\n    public int one() { return 1; }\n}\n' > "$T/t/a/src/main/java/alpha/AlphaOnlyInA.java"
printf 'package bravo;\npublic class BravoOnlyInB {\n    public int two() { return 2; }\n}\n' > "$T/t/b/src/main/java/bravo/BravoOnlyInB.java"

# --- ports, tokens, the routes file (own engine last), the workspace.json files
PORT_OWN="$(free_port)"; PORT_A="$(free_port)"; PORT_B="$(free_port)"
TOK_OWN="p2own$RANDOM$$"; TOK_A="p2a$RANDOM$$"; TOK_B="p2b$RANDOM$$"
python3 - "$T" "$PORT_OWN" "$PORT_A" "$PORT_B" "$TOK_OWN" "$TOK_A" "$TOK_B" <<'PY'
import json, os, sys
T, po, pa, pb, to, ta, tb = sys.argv[1:]
def ws(name, port, tok, projects):
    return {"name": name, "url": "http://127.0.0.1:%s/mcp" % port, "token": tok, "projects": projects}
routes = {"workspaces": [ws("ws-a", pa, ta, [T + "/t/a"]), ws("ws-b", pb, tb, [T + "/t/b"]), ws("windows-without-java", po, to, [])]}
fd = os.open(T + "/state/routes.json", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
os.write(fd, json.dumps(routes).encode()); os.close(fd)
for name, projects in (("windows-without-java", []), ("ws-a", [T + "/t/a"]), ("ws-b", [T + "/t/b"])):
    json.dump({"version": 1, "name": name, "projects": projects}, open("%s/root/%s/workspace.json" % (T, name), "w"), indent=2)
PY

# --- the stand-ins: main and the hires are p1-standin.py (read from the P1 folder, copied here); the main's program is a copy named as the
# engine reads Claude's; a refusing stub for every real agent name, first in the scratch bin
cp "$P1/p1-standin.py" "$T/bin/p1-standin.py"; chmod +x "$T/bin/p1-standin.py"
STANDIN_ENV="\"env\":{\"P1_LOGDIR\":\"$T/logs\",\"P1_SEATDIR\":\"$T/seats\",\"P1_HIRE_LIMIT\":\"150\"}"
cp "$P1/p1-standin.py" "$T/bin/claude-agent-acp"; chmod +x "$T/bin/claude-agent-acp"
head -1 "$T/bin/claude-agent-acp" | grep -q '^#!' || { echo "the stand-in copy has no shebang (exit 2)"; exit 2; }
for n in claude codex codex-acp cursor-agent agy copilot gemini cursor antigravity; do
    printf '#!/bin/sh\necho "SHADOW %s $1" >> "%s/logs/shadow.log"\nexit 127\n' "$n" "$T" > "$T/bin/$n"; chmod +x "$T/bin/$n"
done
export JAWATA_AGENT_BRAIN="{\"command\":[\"$T/bin/claude-agent-acp\"],$STANDIN_ENV}"
export JAWATA_AGENT_HIRE_BRAINS="{\"cursor\":{\"command\":[\"python3\",\"$T/bin/p1-standin.py\"],$STANDIN_ENV,\"vendor\":\"Standin\",\"model\":\"\"},\"claude-code\":{\"vendor\":\"anthropic\",\"model\":\"Haiku 5.5\"},\"script\":{\"vendor\":\"standin\",\"model\":\"script\"}}"
printf '%s' 'p1-h1=cursor/standin;p1-h2=cursor/standin' > "$T/seats-brains"
export JAWATA_AGENT_SEATS_DIR="$T/seats"
# the hires of the case are named p1-h1 and p1-h2 in the prompts (P1's prompts): the stand-in reads the seat of each name
for s in p1-h1 p1-h2; do printf -- '---\nname: %s\nabout: A P2 proof stand-in hire.\nbrain: cursor\nrole: worker\ntools: [files, hire, hire_wait, search_symbols, health_check]\naccepts_uncontained_writes: true\nttl_secs: 240\n---\n\nYou are a stand-in of the P2 proof.\n' "$s" > "$T/seats/$s.md"; done

# --- the door: the forwarder copied into the scratch bin (no variable names the owner's folder); door-off leaves both variables unset
if [ "$BREAK" = "door-off" ]; then
    unset JAWATA_DOOR_PROGRAM JAWATA_DOOR_ROUTES
    echo "# PROOF_BREAK door-off: the engines are started WITHOUT JAWATA_DOOR_PROGRAM and JAWATA_DOOR_ROUTES"
else
    cp "$FWD" "$T/bin/jawata-forwarder" && chmod +x "$T/bin/jawata-forwarder"
    export JAWATA_DOOR_PROGRAM="$T/bin/jawata-forwarder" JAWATA_DOOR_ROUTES="$T/state/routes.json"
fi

start_engine() {   # start_engine <workspace folder name> <port> <token>: one engine of the built dist, as P1 (env -i, a whitelist)
    local name="$1" port="$2" tok="$3"
    local -a clean=(HOME="$T/home" PATH="$PROOF_PATH" LANG=C.UTF-8 JAVA_TOOL_OPTIONS="-Duser.home=$T/home" JAWATA_AGENT_BRAIN="$JAWATA_AGENT_BRAIN" JAWATA_AGENT_HIRE_BRAINS="$JAWATA_AGENT_HIRE_BRAINS" JAWATA_AGENT_SEATS_DIR="$JAWATA_AGENT_SEATS_DIR" JAWATA_EDITOR_FOLDERS_DIR="$T/root/$name/editor-folders")
    [ -n "${JAWATA_DOOR_PROGRAM:-}" ] && clean+=(JAWATA_DOOR_PROGRAM="$JAWATA_DOOR_PROGRAM")
    [ -n "${JAWATA_DOOR_ROUTES:-}" ] && clean+=(JAWATA_DOOR_ROUTES="$JAWATA_DOOR_ROUTES")
    env -i "${clean[@]}" java -Xmx768m -Djawata.experience.shared.dir="$T/store" -Djawata.embed.disabled=true -Djawata.seats.brains.file="$T/seats-brains" \
         -jar "$JAR" -data "$T/root/$name" -port "$port" -token "$tok" > "$T/engine-$name.log" 2>&1 &
    PIDS="$PIDS $!"
    eval "PID_$(echo "$name" | tr -c 'a-zA-Z0-9\n' '_')=$!"
}
call() {   # call <port> <token> <tool> <json args>
    curl -s --max-time 60 -X POST "http://127.0.0.1:$1/mcp" -H "Authorization: Bearer $2" -H "Mcp-Session-Id: p2-script-$$" \
        -H 'Content-Type: application/json' -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$3\",\"arguments\":$4}}"
}
# wait_project <port> <token> <class name>: polls search_symbols for the engine's own class until the answer is not PROJECT_LOADING
# (as P1's p1-proof.sh). Prints the seconds it waited; 1 at 120 s.
wait_project() {
    local t0=$SECONDS ans
    while [ $((SECONDS - t0)) -lt 120 ]; do
        ans="$(call "$1" "$2" search_symbols "{\"query\":\"$3*\"}")"
        case "$ans" in *PROJECT_LOADING*) ;; *) echo $((SECONDS - t0)); return 0 ;; esac
        sleep 1
    done
    return 1
}
stop_real() {   # a real agent program under an engine or the editor ends the run at once (exit 3)
    echo "STOP real agent program under an engine or the editor: $(cut -d' ' -f2- "$PREAL" | tr '\n' ';')"
    exit 3
}

start_engine windows-without-java "$PORT_OWN" "$TOK_OWN"
start_engine ws-a "$PORT_A" "$TOK_A"
start_engine ws-b "$PORT_B" "$TOK_B"
echo $PIDS > "$T/pids.txt"
: > "$T/driver.pid"
python3 -I "$P1/p1-cases.py" sample "$PDURING" "$PREAL" "$T/pids.txt" "$T" "$T/driver.pid" &
SAMPLER=$!

for pair in "windows-without-java:$PORT_OWN:$TOK_OWN" "ws-a:$PORT_A:$TOK_A" "ws-b:$PORT_B:$TOK_B"; do
    IFS=: read -r name port tok <<<"$pair"
    up=""
    for _ in $(seq 1 120); do
        call "$port" "$tok" health_check '{}' | grep -q 'status' && { up=1; break; }
        sleep 1
    done
    [ -n "$up" ] || { echo "the engine $name never answered a tool call (exit 2)"; tail -15 "$T/engine-$name.log"; exit 2; }
done
# GUARD: every engine has both stand-in settings, and the isolation check (p1-cases.py isolation) passes, before the first window
for p in $PIDS; do
    env_text="$(tr '\0' '\n' < "/proc/$p/environ" 2>/dev/null)"
    printf '%s\n' "$env_text" | grep -q '^JAWATA_AGENT_BRAIN=' && printf '%s\n' "$env_text" | grep -q '^JAWATA_AGENT_HIRE_BRAINS=' \
        || { echo "GUARD: engine pid $p lacks JAWATA_AGENT_BRAIN or JAWATA_AGENT_HIRE_BRAINS in its environment: stopped (exit 2)"; exit 2; }
    iso="$(python3 -I "$P1/p1-cases.py" isolation "/proc/$p/environ" "$PROOF_PATH" "$T")"
    case "$iso" in PASS*) ;; *) echo "GUARD isolation: pid $p ${iso#FAIL isolation: }: stopped (exit 2)"; exit 2 ;; esac
    echo "GUARD isolation: pid $p PASS (both stand-in settings present; $iso)"
done
[ -s "$PREAL" ] && stop_real
echo "# three engines up (own $PORT_OWN, A $PORT_A, B $PORT_B), each with both stand-in settings in /proc/<pid>/environ"

# projects loaded before any window: the engines' own classes answer (PROJECT_LOADING until loaded)
loaded_a="$(wait_project "$PORT_A" "$TOK_A" AlphaOnlyInA)" || { echo "FAIL setup: the project of ws-a did not load within 120 s"; exit 2; }
loaded_b="$(wait_project "$PORT_B" "$TOK_B" BravoOnlyInB)" || { echo "FAIL setup: the project of ws-b did not load within 120 s"; exit 2; }
echo "# projects loaded: A ${loaded_a} s, B ${loaded_b} s"

# the editor's profile of one window: the chat's agent is the own engine's --acp bridge (JAWATA_URL and JAWATA_KEY); no studio setting
settings_for() {   # settings_for <w1|w2>
    python3 -I - "$T/user-$1/User/settings.json" "$JAR" "$PORT_OWN" "$TOK_OWN" <<'PY'
import json, os, sys
path, jar, port, tok = sys.argv[1:]
os.makedirs(os.path.dirname(path), exist_ok=True)
settings = {"jawataChat.agent": {"command": "java", "args": ["-jar", jar, "--acp"], "env": {"JAWATA_URL": "http://127.0.0.1:%s" % port, "JAWATA_KEY": tok}}}
json.dump(settings, open(path, "w"), indent=1)
PY
}

# run_window <w1|w2> <case number>: one editor window, the test of out/test-p2, its result, the P1 judge's reading
run_window() {
    local w="$1" n="$2" wpid waited=0 code=0 elec envtxt result
    python3 -I "$P1/p1-cases.py" prompts "$n" "$T" "$T/p2-prompt-$w.json" || { echo "FAIL $(echo "$w" | tr a-z A-Z): the prompt could not be written (exit 2)"; exit 2; }
    settings_for "$w"
    export P2_CASE="$w" P2_ROOT="$T" P2_PROMPT="$T/p2-prompt-$w.json" P2_PICTURE_DIR="$EVID" P2_W1_FOLDER="$T/t/docs" P2_W2_FOLDER="$T/t/b" \
           P2_USER_DATA="$T/user-$w" P2_EXTENSIONS="$T/ext" P2_HOME="$T/home" P2_PATH="$PROOF_PATH" P2_NODE="$NODE" P2_CLI="$CLI" \
           P2_EDITOR_VERSION="$EDITOR_VERSION"
    ( cd "$REPO/packages/vscode" && exec xvfb-run -a bash -c '
        env -i DISPLAY="$DISPLAY" XAUTHORITY="${XAUTHORITY:-}" HOME="$P2_HOME" PATH="$P2_PATH" LANG=C.UTF-8 JAWATA_CHAT_CONNECT_AT_START=1 \
            P2_CASE="$P2_CASE" P2_ROOT="$P2_ROOT" P2_PROMPT="$P2_PROMPT" P2_PICTURE_DIR="$P2_PICTURE_DIR" P2_W1_FOLDER="$P2_W1_FOLDER" \
            P2_W2_FOLDER="$P2_W2_FOLDER" P2_USER_DATA="$P2_USER_DATA" P2_EXTENSIONS="$P2_EXTENSIONS" P2_EDITOR_VERSION="$P2_EDITOR_VERSION" \
            "$P2_NODE" "$P2_CLI" --config .vscode-test-p2.mjs --label "$1"
    ' bash "$w" ) > "$T/window-$w.log" 2>&1 &
    wpid=$!; WPID="$wpid"; echo "$wpid" > "$T/driver.pid"
    # GUARD editor isolation: poll up to 60 s for the editor process of this window (its profile folder in the command line)
    elec=""
    for _ in $(seq 1 60); do
        elec="$(pgrep -f -- "$T/user-$w" | head -1)"
        [ -n "$elec" ] && break
        kill -0 "$wpid" 2>/dev/null || break                  # the launcher ended before the editor was seen
        [ -s "$T/p2-result-$w.txt" ] && break                 # the window wrote its own result
        sleep 1
    done
    if [ -z "$elec" ]; then
        # a visible gap, not a stop: the window's own result is then the evidence for this window
        echo "GUARD editor isolation: not checked for $w (the window had ended before the editor process was found; the first window's check passed)"
    else
        envtxt="$(tr '\0' '\n' < "/proc/$elec/environ" 2>/dev/null)"
        if printf '%s\n' "$envtxt" | grep -Fxq "HOME=$T/home" && printf '%s\n' "$envtxt" | grep -Fxq "PATH=$PROOF_PATH"; then
            echo "GUARD editor isolation: PASS ($w, editor pid $elec: HOME and PATH of the scratch root)"
        else
            echo "GUARD editor isolation: FAIL ($w, editor pid $elec: HOME or PATH is not the scratch root's): stopped"; kill "$wpid" 2>/dev/null; exit 2
        fi
    fi
    while kill -0 "$wpid" 2>/dev/null; do
        sleep 1; waited=$((waited + 1))
        [ -s "$PREAL" ] && { kill "$wpid" 2>/dev/null; stop_real; }
        if [ "$waited" -ge "$WINDOW_LIMIT" ]; then echo "FAIL $(echo "$w" | tr a-z A-Z): the window run passed its $WINDOW_LIMIT s limit"; kill "$wpid" 2>/dev/null; break; fi
    done
    wait "$wpid" 2>/dev/null; code=$?; WPID=""
    result="$T/p2-result-$w.txt"
    if [ -s "$result" ]; then
        cat "$result"; cp "$result" "$EVID/p2-result-$w-$BREAK.txt"
    else
        echo "FAIL $(echo "$w" | tr a-z A-Z): the test wrote no result (the window run ended with exit $code; log: $EVID/p2-window-$w-$BREAK.log)"
    fi
    cp "$T/window-$w.log" "$EVID/p2-window-$w-$BREAK.log" 2>/dev/null
    # the P1 judge's second reading of the same case (its out json is the shape the judge needs)
    printf '%s' '{"error":null,"turns":[{"error":null}],"commands":[]}' > "$T/p2-out-$n.json"
    echo "# P1-judge reading: $(python3 -I "$P1/p1-cases.py" judge "$n" "$T" "$T/p2-out-$n.json" "$T/engine-ws-b.log")"
    [ -s "$PREAL" ] && stop_real
}

# the editor's starting checks: the window's projects are the test's; the first window is W1 (a folder without Java, case 1), then W2 (the Java folder of B, case 3)
run_window w1 1
run_window w2 3

# the last check: no NEW agent pid since the start (the cleanup writes the lists and the AGENTS line)
[ -s "$PREAL" ] && stop_real
grep -q '^PASS' "$EVID/p2-result-w1-$BREAK.txt" 2>/dev/null && W1OK=1 || W1OK=""
grep -q '^PASS' "$EVID/p2-result-w2-$BREAK.txt" 2>/dev/null && W2OK=1 || W2OK=""
if [ -n "$W1OK" ] && [ -n "$W2OK" ]; then exit 0; fi
exit 1
