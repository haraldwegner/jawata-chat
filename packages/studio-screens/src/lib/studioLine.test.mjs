// Run with `npm test`. The Screens page no longer shows the line that names the jawata-studio version and the runtime state.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const app = readFileSync(fileURLToPath(new URL("../App.svelte", import.meta.url)), "utf8");
const aboutModal = readFileSync(fileURLToPath(new URL("./components/AboutModal.svelte", import.meta.url)), "utf8");

test("App.svelte no longer holds the Screens line: its runtime text, its variable and its element", () => {
  for (const text of ["JAWATA runtime not downloaded", "runtimeSubtitle", 'title-subline muted" title=', "jawata-studio ${"]) {
    assert.equal(app.includes(text), false, `App.svelte still contains ${text}`);
  }
});

test("App.svelte no longer holds the manager version code that only the Screens line used", () => {
  for (const text of ["managerAppVersion", "getManagerAppVersion", "formatManagerVersionForUi"]) {
    assert.equal(app.includes(text), false, `App.svelte still contains ${text}`);
  }
});

test("App.svelte keeps the workspace line and the runtime source, so only the named line was removed", () => {
  assert.ok(app.includes("workspaceSubtitle"), "App.svelte lost workspaceSubtitle");
  assert.ok(app.includes("runtimeSource"), "App.svelte lost runtimeSource");
});

test("AboutModal.svelte still imports the version helpers for its own Version line", () => {
  assert.ok(aboutModal.includes("formatManagerVersionForUi"), "AboutModal.svelte lost formatManagerVersionForUi");
  assert.ok(aboutModal.includes("getManagerAppVersion"), "AboutModal.svelte lost getManagerAppVersion");
});
