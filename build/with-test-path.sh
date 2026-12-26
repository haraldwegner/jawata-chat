#!/usr/bin/env bash
# Runs a command with a stand-in folder of links on the PATH, so that a test run never reaches a real agent program.
#
# WHY IT EXISTS (main's rule, 2026-12-26). A test run started from a person's login shell finds the person's own agent programs
# in ~/.local/bin and the nvm folders; HostProcesses refuses to start a known agent program found outside /tmp, and a test
# run must never start one. This launcher gives the command a PATH of the stand-in folder and the system folders only.
#
# What it does. It builds the stand-in folder (default /tmp/jawata-chat-test-path, or JAWATA_TEST_PATH_FOLDER) with symbolic
# links ONLY to node, npm, npx, java, python3 and git: each is looked up once with `command -v` after the Node of .nvmrc has
# been put first (build/with-node.sh does that), and a program that is not found is skipped. Then it runs the command with
# PATH exactly `<stand-in folder>:/usr/bin:/bin` and JAWATA_TEST_RUN=1 in the environment. It also sets NODE_OPTIONS to the
# existing value (when set) followed by `--require <absolute path of build/test-agent-guard.cjs>`, so every node process the
# command starts loads the guard.
#
# Usage:  build/with-test-path.sh <command> [arguments...]      e.g.  build/with-test-path.sh node --test test/x.test.mjs
# Exit:   the command's own; 2 with no command, or when no Node of the wanted version is found.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FOLDER="${JAWATA_TEST_PATH_FOLDER:-/tmp/jawata-chat-test-path}"
[ "$#" -gt 0 ] || { echo "usage: build/with-test-path.sh <command> [arguments...]"; exit 2; }

mkdir -p "$FOLDER" || { echo "with-test-path: cannot make $FOLDER"; exit 2; }
for prog in node npm npx java python3 git; do
    # The lookup runs under with-node.sh, so the Node of .nvmrc is the one linked as node.
    target="$(bash "$ROOT/build/with-node.sh" bash -c 'command -v "$1" || true' _ "$prog" 2>/dev/null)" || { echo "with-test-path: Node of .nvmrc is not on the machine; no stand-in folder is made"; exit 2; }
    if [ -n "$target" ]; then
        ln -sfn "$target" "$FOLDER/$prog"
    fi
done

PATH="$FOLDER:/usr/bin:/bin"
export PATH
JAWATA_TEST_RUN=1
export JAWATA_TEST_RUN
# Every node process the command starts loads the test-side guard, which refuses a known agent program outside /tmp.
NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--require $ROOT/build/test-agent-guard.cjs"
export NODE_OPTIONS
exec "$@"
