// The audit rows of design D19 on the project snapshot (format 1, additive): a phase row carries `audit` and `lock`, a stage row `audit`.
// Each is optional and may be null; an old snapshot has none of them and still passes. A wrong-typed value is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isProjectSnapshot } from '../dist/index.js';

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const OLD = ['empty.json', 'stages-28h-bugfixes.json', 'marked-two.json', 'marked-three.json', 'release-waiting.json', 'import-found.json'];

const WORDS = ['signed', 'refused', 'missing', 'otherVersion', 'importedUnsigned', 'imported', 'overridden'];

/** A valid AuditState; `over` replaces keys. */
const audit = (over = {}) => ({
  state: 'signed',
  text: 'audited, SIGN-OFF, round 2',
  against: 'docs/raw.md at 0123456789ab',
  file: null,
  hireId: 'h1',
  round: 2,
  overridable: false,
  ...over,
});

/** The fixture with one SPEC phase row (added when absent) merged with `row`. */
function withPhase(row) {
  const value = fixture('marked-two.json');
  const sprint = value.sprints[0];
  const spec = sprint.documentSteps.find(p => p.documentStep === 'SPEC') ?? { documentStep: 'SPEC', state: 'DONE', document: 'spec.md', documentMissing: false };
  if (!sprint.documentSteps.includes(spec)) { sprint.documentSteps.push(spec); }
  Object.assign(spec, row);
  return value;
}

/** The fixture with its first stage merged with `over`. */
function withStage(over) {
  const value = fixture('marked-two.json');
  const stage = value.sprints.flatMap(s => s.stages)[0];
  assert.ok(stage, 'the fixture holds a stage');
  Object.assign(stage, over);
  return value;
}

test('the old fixtures, unchanged, still pass the guard', () => {
  for (const name of OLD) {
    assert.equal(isProjectSnapshot(fixture(name)), true, `${name} passes`);
  }
});

test('a SPEC phase row carrying an audit of each of the seven state words, and a lock text, is accepted', () => {
  for (const word of WORDS) {
    const value = withPhase({ audit: audit({ state: word }), lock: 'refused in his words' });
    assert.equal(isProjectSnapshot(value), true, `state ${word} passes`);
  }
});

test('a phase row with lock null and audit null is accepted', () => {
  const value = withPhase({ lock: null, audit: null });
  assert.equal(isProjectSnapshot(value), true);
});

test('a stage row with an audit is accepted, and with audit null too', () => {
  assert.equal(isProjectSnapshot(withStage({ audit: audit({ state: 'missing', hireId: null, round: null, text: 'not audited' }) })), true);
  assert.equal(isProjectSnapshot(withStage({ audit: null })), true);
});

test('an audit whose state is a word that is none of the seven is refused', () => {
  assert.equal(isProjectSnapshot(withPhase({ audit: audit({ state: 'bogus' }) })), false);
});

test('an audit with text missing is refused', () => {
  const row = audit();
  delete row.text;
  assert.equal(isProjectSnapshot(withPhase({ audit: row })), false);
});

test('an audit whose overridable is the text "yes" is refused', () => {
  assert.equal(isProjectSnapshot(withPhase({ audit: audit({ overridable: 'yes' }) })), false);
});

test('an audit whose round is the text "2" is refused, and a round of null is accepted', () => {
  assert.equal(isProjectSnapshot(withPhase({ audit: audit({ round: '2' }) })), false);
  assert.equal(isProjectSnapshot(withPhase({ audit: audit({ round: null }) })), true);
});

test('an audit whose file is a number is refused', () => {
  assert.equal(isProjectSnapshot(withPhase({ audit: audit({ file: 7 }) })), false);
});

test('a phase row whose lock is a number is refused', () => {
  assert.equal(isProjectSnapshot(withPhase({ lock: 3 })), false);
});

test('a stage row whose audit is invalid (a state word of none) is refused', () => {
  assert.equal(isProjectSnapshot(withStage({ audit: audit({ state: 'bogus' }) })), false);
});

test('a document step row that is not a record (the text "x") is refused in format 2', () => {
  const value = fixture('marked-two.json');
  value.sprints[0].documentSteps.push('x');
  assert.equal(isProjectSnapshot(value), false);
});

test('an audit whose against is a number is refused', () => {
  assert.equal(isProjectSnapshot(withPhase({ audit: audit({ against: 4 }) })), false);
});
