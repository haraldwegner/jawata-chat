import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const { treeOf, outcomeOf } = createRequire(import.meta.url)('../out/testing.js');

// The engine's own answers, recorded from a scratch project by test/support/record-tests.cjs (see test/fixtures/engine-recording/provenance.txt).
const recordingFolder = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'engine-recording');
const recorded = name => readFileSync(join(recordingFolder, name), 'utf8');
const listed = JSON.parse(recorded('list.json'));
const greenRun = JSON.parse(recorded('run-green.json'));
const redRun = JSON.parse(recorded('run-red.json'));

// The scratch project's classes, by their qualified names as the recording holds them.
const GREEN_CLASS = 'com.example.RecordGreenTest';
const RED_CLASS = 'com.example.RecordRedTest';
const tree = treeOf(listed);
const greenNode = tree.filter(node => node.id === GREEN_CLASS);
const redNode = tree.filter(node => node.id === RED_CLASS);

test('(a) the Testing tree has one item per recorded class, named by its qualified name, with its recorded methods inside it', () => {
  assert.deepEqual(tree.map(node => node.id), ['com.example.RecordGreenTest', 'com.example.RecordRedTest', 'com.example.SampleTest']);
  assert.equal(redNode[0].label, 'RecordRedTest');
  assert.deepEqual(redNode[0].children.map(c => [c.id, c.label, c.line]), [['com.example.RecordRedTest#fails', 'fails', 9]]);
  assert.deepEqual(greenNode[0].children.map(c => [c.id, c.label, c.line]), [['com.example.RecordGreenTest#adds', 'adds', 9]]);
});

test('(b) the red run\'s failure is on the failing method\'s id, with the recorded message and line, and nothing else is failed', () => {
  const outcome = outcomeOf(redNode, redRun);
  assert.deepEqual([...outcome.failed], [[
    'com.example.RecordRedTest#fails',
    { message: 'org.opentest4j.AssertionFailedError: expected 1 but was 2 ==> expected: <1> but was: <2>', line: 10 },
  ]]);
  assert.deepEqual([...outcome.failed.keys()], ['com.example.RecordRedTest#fails']);
});

test('(c) the green run has no failure and no doubt', () => {
  const outcome = outcomeOf(greenNode, greenRun);
  assert.equal(outcome.failed.size, 0);
  assert.equal(outcome.doubt, undefined);
  assert.equal(outcome.cancelled, false);
  assert.deepEqual(outcome.ranIds, ['com.example.RecordGreenTest', 'com.example.RecordGreenTest#adds']);
});

test('(d) the recorded provenance names the jar, its modification time, and a 40-character git revision', () => {
  const provenance = recorded('provenance.txt');
  assert.match(provenance, /^jar: .*jawata\.jar$/m);
  assert.match(provenance, /^jarModified: \d{4}-\d{2}-\d{2}T[\d:.]+Z$/m);
  assert.match(provenance, /^gitHead: [0-9a-f]{40}$/m);
});

// The behaviours a recording cannot show: each variant is the RECORDED answer with one field changed, so the rest stays what the engine said.

test('a failure is put on its method with the message and line, and what did not fail is left for the host to mark passed', () => {
  const failing = { ...redRun, failures: [{ ...redRun.failures[0], message: 'expected 4', line: 41 }] };
  const outcome = outcomeOf(tree, failing);
  assert.deepEqual([...outcome.failed], [['com.example.RecordRedTest#fails', { message: 'expected 4', line: 41 }]]);
  assert.ok(outcome.ranIds.includes('com.example.SampleTest#testAddition'), 'a listed method that did not fail is ran, to be marked passed');
  assert.equal(outcome.cancelled, false);
});

test('a parameterized test\'s method name loses its parameter types, so the failure lands on the method\'s item', () => {
  // variant: the recorded method name with parameter types added, as a parameterized test reports it
  const parameterized = { ...redRun, failures: [{ ...redRun.failures[0], testMethod: 'fails(int, int)[2]' }] };
  assert.deepEqual([...outcomeOf(redNode, parameterized).failed.keys()], ['com.example.RecordRedTest#fails']);
});

test('a failure that names no listed method turns the class red, so a class that failed to start is not shown green', () => {
  // variant: the recorded failure with an empty method name, as a class that failed to start reports it
  const notStarted = { ...redRun, failures: [{ ...redRun.failures[0], testMethod: '', message: 'could not start' }] };
  assert.deepEqual([...outcomeOf(redNode, notStarted).failed.keys()], ['com.example.RecordRedTest']);
});

test('a failure in a method the list does not hold, such as a dynamic test, is put on its class rather than lost', () => {
  // variant: the recorded failure with a method the list does not hold
  const dynamic = { ...redRun, failures: [{ ...redRun.failures[0], testMethod: 'generatedCase' }] };
  assert.deepEqual([...outcomeOf(redNode, dynamic).failed.keys()], ['com.example.RecordRedTest']);
});

test('a run that ran no tests, timed out or did not end as finished carries a doubt, so it is not shown green', () => {
  // variants: the recorded green answer with its total, time limit or state changed
  assert.match(outcomeOf(greenNode, { ...greenRun, summary: { ...greenRun.summary, total: 0 } }).doubt, /no tests/);
  assert.match(outcomeOf(greenNode, { ...greenRun, summary: { ...greenRun.summary, timedOut: true } }).doubt, /time limit/);
  assert.match(outcomeOf(greenNode, { ...greenRun, state: 'ERROR' }).doubt, /ERROR/);
  assert.equal(outcomeOf(greenNode, greenRun).doubt, undefined, 'a finished run with tests and no failure has no doubt');
});

test('a cancelled run says so and has no doubt, which is not the same as a passing one', () => {
  // variant: the recorded green answer as the engine answers a cancelled run
  const cancelled = outcomeOf(greenNode, { ...greenRun, state: 'CANCELLED', summary: { ...greenRun.summary, cancelled: true } });
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.doubt, undefined, 'a cancelled run is skipped, not errored');
});

test('a failure whose class the list does not hold lands on the item the run was started for instead of being dropped', () => {
  // variant: the recorded failure with its class named by its simple name only
  const simpleName = { ...redRun, failures: [{ ...redRun.failures[0], testClass: 'RecordRedTest' }] };
  assert.deepEqual([...outcomeOf(redNode, simpleName).failed.keys()], ['com.example.RecordRedTest']);
});
