// TASK 1 (28i R1.2 ruling 7): the guard takes orderWords.SETUP as text, and refuses it when it is not text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { isProjectSnapshot } = await import('../dist/index.js');
const fixture = (name) => structuredClone(JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')));

test('the guard accepts a snapshot whose orderWords holds SETUP as text', () => {
  const snap = fixture('empty.json');
  snap.orderWords = { ...(snap.orderWords ?? {}), SETUP: 'Asks jawata in the chat to establish what this project is' };
  assert.equal(isProjectSnapshot(snap), true, 'SETUP as text is accepted');
});

test('the guard refuses a snapshot whose orderWords holds SETUP as a number', () => {
  const snap = fixture('empty.json');
  snap.orderWords = { ...(snap.orderWords ?? {}), SETUP: 3 };
  assert.equal(isProjectSnapshot(snap), false, 'SETUP as a number is refused');
});
