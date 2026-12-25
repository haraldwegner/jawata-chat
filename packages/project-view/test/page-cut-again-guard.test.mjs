// B1 (28i R1.2-3 round 5): the guard takes orderWords.CUT_AGAIN as text, and refuses it when it is not text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { isProjectSnapshot } = await import('../dist/index.js');
const fixture = (name) => structuredClone(JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')));

const FIXTURES = [
  'closed-startup-missing.json',
  'cut-again.json',
  'deliverables-fixes-additions.json',
  'dogfood-row.json',
  'empty.json',
  'findings-ledger.json',
  'import-found.json',
  'marked-three.json',
  'marked-two.json',
  'release-states.json',
  'release-waiting.json',
  'single-paused.json',
  'stages-28h-bugfixes.json',
];

test('every one of the 13 fixtures passes the guard and holds orderWords.CUT_AGAIN as non-empty text', () => {
  assert.equal(FIXTURES.length, 13);
  for (const name of FIXTURES) {
    const snap = fixture(name);
    assert.equal(isProjectSnapshot(snap), true, `${name} passes the guard`);
    assert.equal(typeof snap.orderWords?.CUT_AGAIN, 'string', `${name} holds CUT_AGAIN as text`);
    assert.ok(snap.orderWords.CUT_AGAIN.length > 0, `${name} holds a non-empty CUT_AGAIN`);
  }
});

test('the guard accepts a snapshot whose orderWords holds CUT_AGAIN as text', () => {
  const snap = fixture('empty.json');
  snap.orderWords = { ...(snap.orderWords ?? {}), CUT_AGAIN: 'Cut the start-up document into sprints again with me' };
  assert.equal(isProjectSnapshot(snap), true, 'CUT_AGAIN as text is accepted');
});

test('the guard refuses a snapshot whose orderWords holds CUT_AGAIN as a number', () => {
  const snap = fixture('empty.json');
  snap.orderWords = { ...(snap.orderWords ?? {}), CUT_AGAIN: 3 };
  assert.equal(isProjectSnapshot(snap), false, 'CUT_AGAIN as a number is refused');
});

test('cut-again.json holds two sprints, 28p and 28q, both cut from /plans/startup-28p.md, and no orders', () => {
  const snap = fixture('cut-again.json');
  assert.deepEqual(snap.sprints.map((s) => s.name), ['28p', '28q']);
  for (const s of snap.sprints) {
    assert.equal(s.cutFrom, '/plans/startup-28p.md', `${s.name} is cut from the start-up document`);
  }
  assert.deepEqual(snap.orders, [], 'no orders');
});
