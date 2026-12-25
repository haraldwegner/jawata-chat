#!/usr/bin/env bash
# Packs one workspace package with its workspace closure, dependencies first.
# Usage: scripts/pack-closure.sh <package-name> <out-dir>
# The workspace root is JAWATA_CHAT_ROOT when set, else the folder above this script.
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "usage: pack-closure.sh <package-name> <out-dir>" >&2
  exit 2
fi
PKG="$1"
OUT="$2"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="${JAWATA_CHAT_ROOT:-$(cd "$SCRIPT_DIR/.." && pwd)}"

# Prints the closure of the named package, dependencies first, one name per line.
# Follows dependencies, peerDependencies and optionalDependencies; not devDependencies.
CLOSURE_JS='
const fs = require("fs");
const path = require("path");
const pkgs = new Map();
const pdir = path.join(process.cwd(), "packages");
for (const d of fs.readdirSync(pdir)) {
  const f = path.join(pdir, d, "package.json");
  if (!fs.existsSync(f)) continue;
  const p = JSON.parse(fs.readFileSync(f, "utf8"));
  pkgs.set(p.name, p);
}
const depsOf = (name) => {
  const p = pkgs.get(name);
  const out = [];
  for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
    for (const dep of Object.keys((p && p[field]) || {})) {
      if (pkgs.has(dep) && !out.includes(dep)) out.push(dep);
    }
  }
  return out;
};
const target = process.argv[1];
if (!pkgs.has(target)) {
  console.error("pack-closure: unknown workspace package " + target);
  process.exit(1);
}
const seen = new Set();
const order = [];
const visit = (n) => {
  if (seen.has(n)) return;
  seen.add(n);
  for (const d of depsOf(n)) visit(d);
  order.push(n);
};
visit(target);
console.log(order.join("\n"));
'

# Refused before anything is built or packed when the name is unknown.
ORDER="$(cd "$ROOT" && node -e "$CLOSURE_JS" "$PKG")"

mkdir -p "$OUT"
OUT_ABS="$(cd "$OUT" && pwd)"

TARBALLS=()
while IFS= read -r name; do
  [ -n "$name" ] || continue
  (cd "$ROOT" && npm run build --workspace "$name" --if-present) >&2
  file="$(cd "$ROOT" && npm pack --workspace "$name" --pack-destination "$OUT_ABS" | tail -n 1)"
  TARBALLS+=("$file")
done <<< "$ORDER"

for f in "${TARBALLS[@]}"; do
  echo "$f"
done
