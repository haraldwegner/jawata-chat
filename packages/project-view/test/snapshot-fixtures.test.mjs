// The engine's five snapshot fixtures (format 1) pass the page's guard; a snapshot of another format, or one missing a key, or a bar that is not counted, is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatOf, isProjectSnapshot } from '../dist/index.js';

const FIXTURES = ['empty.json', 'stages-28h-bugfixes.json', 'marked-two.json', 'marked-three.json', 'release-waiting.json'];
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const importFound = () => fixture('import-found.json');
const typesSource = () => readFileSync(new URL('../src/types.ts', import.meta.url), 'utf8');

test('each of the five engine fixtures passes the guard, and its format is 1', () => {
  for (const name of FIXTURES) {
    const value = fixture(name);
    assert.equal(isProjectSnapshot(value), true, `${name} passes`);
    assert.equal(formatOf(value), 1, `${name} is format 1`);
  }
});

test('the import-found fixture passes the guard, and its format is 1', () => {
  const value = importFound();
  assert.equal(isProjectSnapshot(value), true, 'import-found.json passes');
  assert.equal(formatOf(value), 1, 'import-found.json is format 1');
});

test('the import-found fixture holds the Part 5 shape', () => {
  const value = importFound();
  const imported = value.sprints.find(s => s.standing === 'imported');
  assert.ok(imported, 'an imported sprint');
  const importedAudit = imported.audits.find(a => a.kind === 'imported');
  assert.ok(importedAudit, 'an audit of kind imported');
  assert.equal(importedAudit.counts, false);
  assert.equal(importedAudit.signedAt, null);

  const open = value.sprints.find(s => s.standing === 'open');
  assert.ok(open, 'an open sprint');
  const hireAudit = open.audits.find(a => a.kind === 'hire');
  assert.ok(hireAudit, 'an audit of kind hire');
  assert.ok(typeof hireAudit.hireId === 'string' && hireAudit.hireId.length > 0, 'the hire audit has a hireId');

  const closed = value.sprints.find(s => s.standing === 'closed');
  assert.ok(closed, 'a closed sprint');
  assert.ok(!closed.audits || closed.audits.length === 0, 'a closed sprint carries no audits');

  assert.equal(value.notInTheRecordYet.sprints.length, value.notInTheRecordYet.count);
  assert.deepEqual(value.notInTheRecordYet.plans, []);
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

test('a sprint whose standing is "done" is refused', () => {
  const value = importFound();
  value.sprints[0].standing = 'done';
  assert.equal(isProjectSnapshot(value), false);
});

test('an audit whose kind is "other" is refused', () => {
  const value = importFound();
  value.sprints[0].audits[0].kind = 'other';
  assert.equal(isProjectSnapshot(value), false);
});

test('an audit whose counts is the text "yes" is refused', () => {
  const value = importFound();
  value.sprints[0].audits[0].counts = 'yes';
  assert.equal(isProjectSnapshot(value), false);
});

test('an audit of kind "hire" with no hireId is refused', () => {
  const value = importFound();
  const hire = value.sprints[0].audits.find(a => a.kind === 'hire');
  delete hire.hireId;
  assert.equal(isProjectSnapshot(value), false);
});

test('an audit of kind "imported" with no file is refused', () => {
  const value = importFound();
  const imported = value.sprints[0].audits.find(a => a.kind === 'imported');
  delete imported.file;
  assert.equal(isProjectSnapshot(value), false);
});

test('an audit whose gate is "OTHER" is refused', () => {
  const value = importFound();
  value.sprints[0].audits[0].gate = 'OTHER';
  assert.equal(isProjectSnapshot(value), false);
});

test('a found sprint with no stageCount is refused', () => {
  const value = importFound();
  delete value.notInTheRecordYet.sprints[0].stageCount;
  assert.equal(isProjectSnapshot(value), false);
});

test('a found sprint whose unread is a number is refused', () => {
  const value = importFound();
  value.notInTheRecordYet.sprints[0].unread = 3;
  assert.equal(isProjectSnapshot(value), false);
});

test('a sprint whose unread is a number is refused', () => {
  const value = importFound();
  value.sprints[0].unread = 3;
  assert.equal(isProjectSnapshot(value), false);
});

test('the guard still accepts each old snapshot with the optional fields absent', () => {
  for (const name of FIXTURES) {
    const value = fixture(name);
    for (const sprint of value.sprints) {
      delete sprint.standing;
      delete sprint.audits;
      delete sprint.cutFrom;
      delete sprint.unread;
    }
    assert.equal(isProjectSnapshot(value), true, `${name} without the optional fields passes`);
  }
});

test('a sprint with standing missing is accepted', () => {
  const value = importFound();
  delete value.sprints[0].standing;
  assert.equal(isProjectSnapshot(value), true);
});

test('PersonCommand names the four new commands and the arguments of add_audit_from_file', () => {
  const source = typesSource();
  for (const name of ['import_sprint', 'close_sprint', 'sign_import', 'add_audit_from_file']) {
    assert.ok(source.includes(name), `types.ts names ${name}`);
  }
  for (const arg of ['sprint', 'gate', 'checkpoint', 'file', 'round']) {
    assert.ok(source.includes(arg), `types.ts names the argument ${arg}`);
  }
});
