// The engine's five snapshot fixtures (format 1) pass the page's guard; a snapshot of another format, or one missing a key, or a bar that is not counted, is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatOf, isProjectSnapshot } from '../dist/index.js';

const FIXTURES = ['empty.json', 'stages-28h-bugfixes.json', 'marked-two.json', 'marked-three.json', 'release-waiting.json'];
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

test('each of the five engine fixtures passes the guard, and its format is 1', () => {
  for (const name of FIXTURES) {
    const value = fixture(name);
    assert.equal(isProjectSnapshot(value), true, `${name} passes`);
    assert.equal(formatOf(value), 1, `${name} is format 1`);
  }
});

test('a snapshot of format 2 is refused', () => {
  const value = { ...fixture('empty.json'), format: 2 };
  assert.equal(formatOf(value), 2);
  assert.equal(isProjectSnapshot(value), false);
});

test('a snapshot with no sprints key is refused', () => {
  const value = fixture('empty.json');
  delete value.sprints;
  assert.equal(isProjectSnapshot(value), false);
});

test('a stage whose bar.entered is not a number is refused', () => {
  const value = fixture('stages-28h-bugfixes.json');
  const stage = value.sprints.flatMap(s => s.stages)[0];
  assert.ok(stage, 'the fixture holds a stage');
  stage.bar.entered = 'four';
  assert.equal(isProjectSnapshot(value), false);
});

test('a snapshot with releaseWordBindsTo null is accepted', () => {
  const value = { ...fixture('empty.json'), releaseWordBindsTo: null };
  assert.equal(isProjectSnapshot(value), true);
});

test('a snapshot with releaseWordBindsTo naming a sprint and a stage is accepted', () => {
  const value = { ...fixture('empty.json'), releaseWordBindsTo: { sprint: '28j', stage: '1' } };
  assert.equal(isProjectSnapshot(value), true);
});

test('a releaseWordBindsTo whose sprint is a number is refused', () => {
  const value = { ...fixture('empty.json'), releaseWordBindsTo: { sprint: 1, stage: '1' } };
  assert.equal(isProjectSnapshot(value), false);
});

test('a releaseWordBindsTo that is text is refused', () => {
  const value = { ...fixture('empty.json'), releaseWordBindsTo: 'x' };
  assert.equal(isProjectSnapshot(value), false);
});

test('a value that is no object has no format', () => {
  assert.equal(formatOf(null), null);
  assert.equal(formatOf('format 1'), null);
  assert.equal(isProjectSnapshot(null), false);
});
