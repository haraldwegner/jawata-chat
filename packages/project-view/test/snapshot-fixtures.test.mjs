// The engine's five snapshot fixtures (format 1) pass the page's guard; a snapshot of another format, or one missing a key, or a bar that is not counted, is refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatOf, isProjectSnapshot } from '../dist/index.js';
import { importedState } from './imported-state.mjs';

const FIXTURES = ['empty.json', 'stages-28h-bugfixes.json', 'marked-two.json', 'marked-three.json', 'release-waiting.json', 'single-paused.json', 'findings.json'];
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const importFound = () => importedState();
const typesSource = () => readFileSync(new URL('../src/types.ts', import.meta.url), 'utf8');

test('each of the seven engine fixtures passes the guard, and its format is 2', () => {
  for (const name of FIXTURES) {
    const value = fixture(name);
    assert.equal(isProjectSnapshot(value), true, `${name} passes`);
    assert.equal(formatOf(value), 2, `${name} is format 2`);
  }
});

test('the import-found fixture passes the guard, and its format is 2', () => {
  const value = fixture('import-found.json');
  assert.equal(isProjectSnapshot(value), true, 'import-found.json passes');
  assert.equal(formatOf(value), 2, 'import-found.json is format 2');
  assert.equal(value.notInTheRecordYet.sprints.length, 1, 'one found sprint');
  assert.equal(value.notInTheRecordYet.sprints[0].name, '28k', 'the found sprint is 28k');
  assert.equal(value.notInTheRecordYet.sprints[0].phases.length, 2, 'two phases');
  assert.equal(value.notInTheRecordYet.sprints[0].unplaced.length, 2, 'two unplaced headings');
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

test('a snapshot of format 1 is refused', () => {
  const value = { ...fixture('empty.json'), format: 1 };
  assert.equal(formatOf(value), 1);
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
  const value = { ...fixture('marked-two.json'), releaseWordBindsTo: null };
  assert.equal(isProjectSnapshot(value), true);
});

test('a snapshot with releaseWordBindsTo naming a sprint and a stage is accepted', () => {
  const value = { ...fixture('marked-two.json'), releaseWordBindsTo: { sprint: '28j', stage: '1' } };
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

test('PersonCommand names the three commands that stay and the arguments of add_audit_from_file, and no longer sign_import (R1.3 D5)', () => {
  const source = typesSource();
  for (const name of ['import_sprint', 'close_sprint', 'add_audit_from_file']) {
    assert.ok(source.includes(name), `types.ts names ${name}`);
  }
  assert.ok(!source.includes('sign_import'), 'types.ts no longer names sign_import: the engine dropped it');
  for (const arg of ['sprint', 'gate', 'checkpoint', 'file', 'round']) {
    assert.ok(source.includes(arg), `types.ts names the argument ${arg}`);
  }
  for (const name of ['use_plans_folder', 'start_sprint', 'give_order', 'withdraw_order']) {
    assert.ok(source.includes(`'${name}'`), `types.ts names the command ${name}`);
  }
  const line = (command) => source.split('\n').find(row => row.includes(`name: '${command}'`)) ?? '';
  assert.match(line('use_plans_folder'), /arguments: \{ path: string \}/, 'use_plans_folder takes path');
  assert.match(line('start_sprint'), /arguments: \{ document: string \}/, 'start_sprint takes document');
  assert.match(line('withdraw_order'), /arguments: \{ order: string \}/, 'withdraw_order takes order');
  assert.match(line('give_order'), /arguments: \{ kind: OrderKind; subject: string \}/, 'give_order takes kind and subject');
  for (const kind of ['RELEASE', 'IMPORT', 'STARTUP_DOCUMENT', 'PHASES']) {
    assert.ok(source.includes(`'${kind}'`), `types.ts names the order kind ${kind}`);
  }
  assert.match(line('sign_off'), /arguments: \{ sprint: string; documentStep: DocumentStepName \}/, 'sign_off takes sprint and documentStep');
  assert.doesNotMatch(line('sign_off'), /phase/, 'sign_off takes no phase');
  assert.match(line('approve_plan'), /arguments: \{ sprint: string; phase\?: string \}/, 'approve_plan takes sprint and an optional phase');
  assert.match(source, /\{ sprint: string; stage: string \} \| \{ sprint: string; phase: string \} \| \{ sprint: string \}/, 'mark and unmark take a stage, a phase or the sprint');
});

test('format 2 lacking documentSteps on a sprint is refused', () => {
  const value = fixture('marked-two.json');
  assert.equal(isProjectSnapshot(value), true);
  delete value.sprints[0].documentSteps;
  assert.equal(isProjectSnapshot(value), false);
});

test('format 2 lacking orders at top level is refused', () => {
  const value = fixture('marked-two.json');
  delete value.orders;
  assert.equal(isProjectSnapshot(value), false);
});

test('format 2 lacking fileNote at top level is refused', () => {
  const value = fixture('marked-two.json');
  delete value.fileNote;
  assert.equal(isProjectSnapshot(value), false);
});

test('format 2 lacking deliverables, unplaced or phases on a sprint is refused', () => {
  for (const key of ['deliverables', 'unplaced', 'phases']) {
    const value = fixture('marked-two.json');
    delete value.sprints[0][key];
    assert.equal(isProjectSnapshot(value), false, `a sprint without ${key} is refused`);
  }
});

test('a document step row whose documentStep is no text is refused', () => {
  const value = fixture('marked-two.json');
  value.sprints[0].documentSteps[0].documentStep = 7;
  assert.equal(isProjectSnapshot(value), false);
});

test('a stage with no phase is refused', () => {
  const value = fixture('stages-28h-bugfixes.json');
  delete value.sprints.flatMap(s => s.stages)[0].phase;
  assert.equal(isProjectSnapshot(value), false);
});

test('an order row whose withdrawable is no boolean is refused', () => {
  const order = { id: 'o1', kind: 'RELEASE', state: 'WAITING', words: 'release 1', waits: '', withdrawable: true };
  const good = { ...fixture('marked-two.json'), orders: [order] };
  assert.equal(isProjectSnapshot(good), true);
  const bad = { ...fixture('marked-two.json'), orders: [{ ...order, withdrawable: 'yes' }] };
  assert.equal(isProjectSnapshot(bad), false);
});

test('a his-phases row holds name, plan and approved, and a row without them is refused', () => {
  const phase = { name: 'P1', plan: '', approved: false };
  const good = fixture('marked-two.json');
  good.sprints[0].phases = [phase];
  assert.equal(isProjectSnapshot(good), true);
  const bad = fixture('marked-two.json');
  bad.sprints[0].phases = [{ name: 'P1', plan: '' }];
  assert.equal(isProjectSnapshot(bad), false);
});

test('a waiting signOff row of format 2 holds documentStep, and one without it is refused', () => {
  const row = { kind: 'signOff', sprint: '28j', documentStep: 'SPEC' };
  const good = { ...fixture('marked-two.json'), waitingForYou: [row] };
  assert.equal(isProjectSnapshot(good), true);
  const bad = { ...fixture('marked-two.json'), waitingForYou: [{ kind: 'signOff', sprint: '28j', phase: 'SPEC' }] };
  assert.equal(isProjectSnapshot(bad), false);
});

test('a waiting approvePlan row of format 2 holds documentStep, and phase and reason when it names a phase', () => {
  const row = { kind: 'approvePlan', sprint: '28j', documentStep: 'PLAN', phase: 'P1', reason: 'its plan is not signed' };
  const good = { ...fixture('marked-two.json'), waitingForYou: [row, { kind: 'approvePlan', sprint: '28j', documentStep: 'PLAN' }] };
  assert.equal(isProjectSnapshot(good), true);
  const bad = { ...fixture('marked-two.json'), waitingForYou: [{ kind: 'approvePlan', sprint: '28j' }] };
  assert.equal(isProjectSnapshot(bad), false);
});

test('a found sprint of format 2 holds phases, deliverables and unplaced', () => {
  const found = { name: '28k', documents: { raw: '', brainstorm: '', spec: '', plan: '', design: '' }, stageCount: 0,
    progress: { passed: 0, entered: 0 }, unread: [], unplaced: [], phases: [{ name: 'P1', plan: '' }], deliverables: [] };
  const good = fixture('marked-two.json');
  good.notInTheRecordYet.sprints = [found];
  assert.equal(isProjectSnapshot(good), true);
  const bad = fixture('marked-two.json');
  const { deliverables, ...lacking } = found;
  bad.notInTheRecordYet.sprints = [lacking];
  assert.equal(isProjectSnapshot(bad), false);
});

test('the seven fixtures hold an empty marks array', () => {
  for (const name of FIXTURES) {
    assert.deepEqual(fixture(name).marks, [], `${name} holds no mark row`);
  }
});

test('a snapshot lacking marks is refused', () => {
  const value = fixture('marked-two.json');
  delete value.marks;
  assert.equal(isProjectSnapshot(value), false);
});

test('a mark row whose mark is GREEN is refused', () => {
  const value = fixture('marked-two.json');
  value.marks = [{ path: 'plans/28j', mark: 'GREEN', meaning: 'x', propagate: false }];
  assert.equal(isProjectSnapshot(value), false);
});

test('a mark row whose propagate is the text "true" is refused', () => {
  const value = fixture('marked-two.json');
  value.marks = [{ path: 'plans/28j', mark: 'WAITS', meaning: 'x', propagate: 'true' }];
  assert.equal(isProjectSnapshot(value), false);
});

test('a snapshot with two valid mark rows passes', () => {
  const value = fixture('marked-two.json');
  value.marks = [
    { path: 'plans/28j', mark: 'WAITS', meaning: 'waits for a sign-off', propagate: true },
    { path: 'plans/28j/stage-1', mark: 'DONE', meaning: 'passed', propagate: false },
  ];
  assert.equal(isProjectSnapshot(value), true);
});

test('a pushState whose retry is the text "true" is refused, and retry true, false and no retry key are accepted', () => {
  const withRetry = (retry) => {
    const value = fixture('empty.json');
    delete value.pushState.retry;
    if (retry !== undefined) { value.pushState.retry = retry; }
    return value;
  };
  assert.equal(isProjectSnapshot(withRetry('true')), false, 'retry as text is refused');
  assert.equal(isProjectSnapshot(withRetry(true)), true, 'retry true is accepted');
  assert.equal(isProjectSnapshot(withRetry(false)), true, 'retry false is accepted');
  assert.equal(isProjectSnapshot(withRetry(undefined)), true, 'no retry key is accepted');
});

test('the built declarations export PathMark', () => {
  const declarations = readFileSync(new URL('../dist/index.d.ts', import.meta.url), 'utf8');
  assert.match(declarations, /PathMark\b/, 'dist/index.d.ts names PathMark');
});

test('the findings fixture passes the guard', () => {
  assert.equal(isProjectSnapshot(fixture('findings.json')), true, 'findings.json passes');
});

test('a finding whose state is "DONE" makes the snapshot refused', () => {
  const value = fixture('findings.json');
  value.sprints[0].stages[0].recordFindings[0].state = 'DONE';
  assert.equal(isProjectSnapshot(value), false);
});

test('a finding with no text makes the snapshot refused', () => {
  const value = fixture('findings.json');
  delete value.sprints[0].stages[0].recordFindings[0].text;
  assert.equal(isProjectSnapshot(value), false);
});

test('a findingsBar whose done is the text "1" makes the snapshot refused', () => {
  const value = fixture('findings.json');
  value.sprints[0].stages[0].findingsBar.done = '1';
  assert.equal(isProjectSnapshot(value), false);
});

test('a seeLive waiting row with no text is refused, and one with sprint, stage, finding and text is accepted', () => {
  const good = { kind: 'seeLive', sprint: '28j', stage: '1', finding: 'f2', text: 'the label is wrong' };
  const accepted = { ...fixture('findings.json'), waitingForYou: [good] };
  assert.equal(isProjectSnapshot(accepted), true, 'a complete seeLive row passes');
  const { text, ...lacking } = good;
  const refused = { ...fixture('findings.json'), waitingForYou: [lacking] };
  assert.equal(isProjectSnapshot(refused), false, 'a seeLive row with no text is refused');
});
