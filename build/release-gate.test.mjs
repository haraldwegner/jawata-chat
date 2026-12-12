// The chat's release gate lives in build/ (where the engine's publish action=gate looks for it). The test reads the script as text
// and never runs it: the gate is the full release check.
import { existsSync, readFileSync, statSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";

const GATE = fileURLToPath(new URL("./release-gate.sh", import.meta.url));
const OLD = fileURLToPath(new URL("../scripts/release-gate.sh", import.meta.url));

test("the release gate is in build/ and is executable by its owner", () => {
  assert.ok((statSync(GATE).mode & 0o100) !== 0, "build/release-gate.sh has no owner execute bit");
});

test("the gate's second line is its jawata-gate marker", () => {
  const lines = readFileSync(GATE, "utf8").split("\n");
  assert.equal(lines[1], "# jawata-gate: release");
});

test("the usage line names build/release-gate.sh and no line names the old scripts path", () => {
  const text = readFileSync(GATE, "utf8");
  const usage = text.split("\n").filter((line) => line.startsWith("# Usage:"));
  assert.deepEqual(usage, ["# Usage:  build/release-gate.sh [vX.Y.Z]"]);
  assert.ok(!text.split("\n").some((line) => line.includes("scripts/release-gate.sh")));
});

test("the old scripts/release-gate.sh is gone", () => {
  assert.equal(existsSync(OLD), false);
});

test("the gate still computes its root from its own folder", () => {
  assert.ok(readFileSync(GATE, "utf8").includes('ROOT="$(cd "$(dirname "$0")/.." && pwd)"'));
});
