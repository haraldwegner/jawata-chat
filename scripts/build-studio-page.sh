#!/usr/bin/env bash
# Sprint 28l S7r step 7: puts the studio's built page of its 16 screens into packages/vscode/dist/studio-page, for the
# Screens view. The screens are never built from source here and jawata-chat holds no Svelte: the page is the one the
# studio builds itself, at ONE jawata-studio commit, named by the file studio.ref at the repository root. This script
#   1. finds the studio checkout (JAWATA_STUDIO, default the folder jawata-studio beside this repository) and refuses it
#      when it is missing or when its HEAD is not the commit in studio.ref;
#   2. runs the studio's own scripts/build-webview-page.sh inside that checkout (its Svelte toolchain, its node_modules);
#   3. refuses when this checkout's port does not answer the port the page was built against (scripts/port-compat.mjs);
#   4. copies the page into packages/vscode/dist/studio-page.
# It is the mechanism jawata-eclipse uses with screens.ref for @jawata/screens (scripts/build-screens-page.sh there).
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
studio="${JAWATA_STUDIO:-$here/../jawata-studio}"
page="$here/packages/vscode/dist/studio-page"
scratch="${TMPDIR:-/tmp}/jawata-studio-page-$$"

die() { echo "build-studio-page: $*" >&2; exit 1; }
trap 'rm -rf "$scratch"' EXIT

[ -f "$here/studio.ref" ] || die "studio.ref is missing: it names the jawata-studio commit whose page the Screens view ships"
ref="$(tr -d '[:space:]' < "$here/studio.ref")"
[ -d "$studio" ] || die "no jawata-studio checkout at $studio (set JAWATA_STUDIO to a checkout at $ref)"
studio="$(cd "$studio" && pwd)"
[ -f "$studio/scripts/build-webview-page.sh" ] || die "$studio is not a jawata-studio checkout with scripts/build-webview-page.sh"
head="$(git -C "$studio" rev-parse HEAD 2>/dev/null)" || die "$studio is not a git checkout"
[ "$head" = "$ref" ] || die "$studio is at commit $head but studio.ref names $ref. Check out $ref there, or change studio.ref to the commit you mean."
if [ -n "$(git -C "$studio" status --porcelain --untracked-files=no)" ]; then
    die "$studio has uncommitted changes; the page is built from $ref alone"
fi

# 2. the page, built by the studio in its own checkout
if [ ! -d "$studio/node_modules" ]; then
    (cd "$studio" && npm ci --no-audit --no-fund) > "$scratch.ci.log" 2>&1 || { tail -20 "$scratch.ci.log" >&2; die "npm ci in $studio failed"; }
fi
bash "$studio/scripts/build-webview-page.sh" "$scratch" > /dev/null || die "the studio's page build failed"

# 3. the port the page was built against, against this checkout's port
(cd "$here" && npm run build --workspace @jawata/screens-port > /dev/null 2>&1) || die "building @jawata/screens-port failed"
node "$here/scripts/port-compat.mjs" "$studio/vendor/jawata-screens-port/dist" "$here/packages/screens-port/dist" > /dev/null

# 4. the page folder of the extension
rm -rf "$page"
mkdir -p "$page"
cp -r "$scratch/." "$page/"
if find "$page" -name '*.svelte' | grep -q .; then die "a .svelte file reached $page"; fi
echo "studio page: screens-page.js $(wc -c < "$page/screens-page.js" | tr -d ' ') B, jawata-studio ${head:0:10}"
