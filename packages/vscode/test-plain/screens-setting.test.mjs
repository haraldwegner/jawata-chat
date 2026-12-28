// The Jawata Screens view shows only when the setting jawataChat.screens is on. The default is off, so
// with the default VS Code shows no screens view. Plain node test: reads packages/vscode/package.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
const WHEN = 'config.jawataChat.screens';

test('the manifest holds the boolean setting jawataChat.screens, default false, with a description', () => {
  const setting = pkg.contributes?.configuration?.properties?.['jawataChat.screens'];
  assert.ok(setting, 'jawataChat.screens is not a configuration property');
  assert.equal(setting.type, 'boolean');
  assert.equal(setting.default, false);
  assert.equal(typeof setting.description, 'string');
  assert.ok(setting.description.trim().length > 0, 'the setting has no description');
});

test('the view jawataChat.screens under views explorer carries a when that names config.jawataChat.screens', () => {
  const view = (pkg.contributes?.views?.explorer ?? []).find((v) => v.id === 'jawataChat.screens');
  assert.ok(view, 'jawataChat.screens is not under views explorer');
  assert.equal(typeof view.when, 'string', 'the view has no when');
  assert.ok(view.when.includes(WHEN), `the when of the view does not name ${WHEN}`);
});

test('the view is contributed exactly once, and its when is exactly config.jawataChat.screens', () => {
  const all = Object.values(pkg.contributes?.views ?? {}).flat().filter((v) => v.id === 'jawataChat.screens');
  assert.equal(all.length, 1, 'jawataChat.screens is not contributed exactly once');
  assert.equal(all[0].when, WHEN, 'the when of the view is not exactly config.jawataChat.screens');
});
