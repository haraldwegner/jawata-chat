// 28l S11 R2 part A: the wizard view's height in the Explorer side bar, on its own: package.json read as JSON, no host.
// Theia takes a view's initialSize as its weight (plugin-view-registry.js lines 758-762); a view without one counts as 1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8'));
const explorer = pkg.contributes.views.explorer;
const wizard = explorer.find((v) => v.id === 'jawataChat.wizard');

test('the wizard view has a numeric initialSize of at least 4', () => {
  assert.ok(wizard, 'the wizard view is in contributes.views.explorer');
  assert.equal(typeof wizard.initialSize, 'number');
  assert.ok(wizard.initialSize >= 4, `initialSize ${wizard.initialSize} is below 4`);
});

test('the wizard view has a larger initialSize than every other explorer view (a view without one counts as 1)', () => {
  assert.ok(wizard, 'the wizard view is in contributes.views.explorer');
  for (const v of explorer.filter((other) => other.id !== 'jawataChat.wizard')) {
    const size = typeof v.initialSize === 'number' ? v.initialSize : 1;
    assert.ok(wizard.initialSize > size, `${v.id} has ${size}, not less than the wizard's ${wizard.initialSize}`);
  }
});

test('the wizard view keeps its when clause and its name', () => {
  assert.ok(wizard, 'the wizard view is in contributes.views.explorer');
  assert.equal(wizard.when, 'config.jawataChat.wizard');
  assert.equal(wizard.name, 'Agents and languages');
});
