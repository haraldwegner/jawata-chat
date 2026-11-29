#!/usr/bin/env bash
# jawata-gate: release
# THE LOCAL RELEASE GATE OF jawata chat and jawata Java, run on this machine before the tag is pushed.
#
# WHY IT EXISTS (Sprint 28h-bugfixes D2, step 1.9). The release workflow (.github/workflows/release.yml) runs on a
# GitHub runner holding this repository alone, so it cannot start an engine or the studio's forwarder. The one-server
# check needs both: every client, the chat included, reaches jawata through ONE server that routes each call to its
# workspace's engine. That check is owned by jawata-studio and called here, so a chat release that would meet a
# broken one server is refused before the tag exists.
#
#   1. the two package versions are one version   seconds   (the same check the workflow runs first)
#   2. the one server reaches every workspace      minutes   (jawata-studio/build/one-server-gate.sh)
#
# Usage:  scripts/release-gate.sh [vX.Y.Z]
# Exit:   0 = every step passed; otherwise the step that stopped it is the last line (2 = it could not run).
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STUDIO="${JAWATA_STUDIO:-$(cd "$ROOT/.." && pwd)/jawata-studio}"
cd "$ROOT" || exit 2

step() {
    local name="$1"; shift
    echo
    echo "=== release gate: $name"
    "$@"
    local rc=$?
    if [ "$rc" -ne 0 ]; then
        echo "RELEASE GATE FAILED at: $name (exit $rc)"
        exit "$rc"
    fi
    echo "--- passed: $name"
}

step "the tag and the two package versions are one version" node scripts/release-versions.mjs ${1:+"$1"}
if [ ! -x "$STUDIO/build/one-server-gate.sh" ]; then
    echo "RELEASE GATE FAILED at: the one server (COULD NOT RUN: no $STUDIO/build/one-server-gate.sh; set JAWATA_STUDIO)"
    exit 2
fi
step "the one server reaches every workspace (jawata-studio/build/one-server-gate.sh)" "$STUDIO/build/one-server-gate.sh"

echo
echo "RELEASE GATE PASSED: the versions, the one server"
