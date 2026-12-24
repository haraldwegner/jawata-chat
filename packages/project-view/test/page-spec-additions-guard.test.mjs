// TASK 2 (28i R1.2 ruling 7): the guard takes a sprint's additions as a whole count, and refuses any other value.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { isProjectSnapshot } = await import('../dist/index.js');
const fixture = (name) => structuredClone(JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')));

function withAdditions(value) {
  const snapshot = fixture('marked-two.json');
  snapshot.sprints[0].additions = value;
  return snapshot;
}

test('(e) the guard accepts a sprint whose additions is 3', () => {
  assert.equal(isProjectSnapshot(withAdditions(3)), true, 'additions 3 is accepted');
});

test('(e) the guard refuses additions as text, as -1 and as 2.5', () => {
  assert.equal(isProjectSnapshot(withAdditions('three')), false, 'additions as text is refused');
  assert.equal(isProjectSnapshot(withAdditions(-1)), false, 'additions -1 is refused');
  assert.equal(isProjectSnapshot(withAdditions(2.5)), false, 'additions 2.5 is refused');
});
