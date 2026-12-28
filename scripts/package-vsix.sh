#!/usr/bin/env bash
# Packages the two extensions of the checked-out commit into one folder under /tmp:
# jawata-chat-<version>.vsix (packages/vscode) and jawata-java-<version>.vsix (packages/vscode-java).
# Usage: scripts/package-vsix.sh <out-dir>
# The workspace root is JAWATA_CHAT_ROOT when set, else the folder above this script.
# HOME is set to /tmp/28l-chat-package-home so npm and vsce write under /tmp only.
# npx runs with --no-install, so nothing is downloaded. vsce builds each bundle itself (vscode:prepublish).
# On success it prints the sha256sum of each file, chat first, and nothing else on stdout.
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "usage: package-vsix.sh <out-dir>" >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="${JAWATA_CHAT_ROOT:-$(cd "$SCRIPT_DIR/.." && pwd)}"

OUT="$(realpath -m "$1")"
case "$OUT" in
  /tmp/*) ;;
  *)
    echo "refused: out-dir $OUT is not under /tmp" >&2
    exit 2
    ;;
esac

version_of() {
  sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$1" | head -n 1
}

CHAT_VERSION="$(version_of "$ROOT/packages/vscode/package.json")"
JAVA_VERSION="$(version_of "$ROOT/packages/vscode-java/package.json")"
if [ "$CHAT_VERSION" != "$JAVA_VERSION" ]; then
  echo "version mismatch: packages/vscode is $CHAT_VERSION, packages/vscode-java is $JAVA_VERSION" >&2
  exit 1
fi
VERSION="$CHAT_VERSION"

export HOME=/tmp/28l-chat-package-home
mkdir -p "$HOME" "$OUT"

(cd "$ROOT/packages/vscode" && npx --no-install vsce package --no-dependencies --out "$OUT/jawata-chat-$VERSION.vsix")
(cd "$ROOT/packages/vscode-java" && npx --no-install vsce package --no-dependencies --out "$OUT/jawata-java-$VERSION.vsix")

sha256sum "$OUT/jawata-chat-$VERSION.vsix" "$OUT/jawata-java-$VERSION.vsix"
