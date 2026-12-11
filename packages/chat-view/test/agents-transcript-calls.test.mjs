// A hire's transcript call that carries its status, diff or output is drawn like the principal's call: its mark, its line, its diff and its
// output opened under it. A call with none of them is drawn as before, and an engine-calls-first hire still draws the engine's calls.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';
import { ready, post } from './agents-shared.mjs';

after(closeDom);

const team = (v, running) => act(async () => { v.port.post({ type: 'teamTruth', running }); });
const row = (planId, name, seat, facts, extra = {}) => ({ planId, name, seat, task: 'task of ' + planId, brain: 'Claude Code', model: 'sonnet', parentPlanId: '',
  elapsedMs: 60_000, facts, calls: [], answers: [], ...extra });
const card = (planId, seat, extra = {}) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
  _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state: 'running', elapsedMs: 1000, tokens: 10, ...extra } } });

/** A working hire, opened, whose transcript the test posts. */
async function openedHire(v, extra = {}) {
  await ready(v);
  await post(v, card('plan-dev', 'developer', { name: 'Greta' }));
  await team(v, [row('plan-dev', 'Greta', 'developer', { state: 'working', sinceSeconds: 10 }, extra)]);
  await act(async () => { v.$('.hire[data-plan-id="plan-dev"] .hire-fold').click(); });
}

const postTurns = (v, turns) => act(async () => { v.port.post({ type: 'hireTranscript', planId: 'plan-dev', turns }); });
const callsOf = (v) => v.$$('.hire[data-plan-id="plan-dev"] .hire-transcript details.tool-call-inline');

test('a completed call with output: its mark is first in its line, and its output shows in the opened call', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await openedHire(v, { calls: [] });
    await postTurns(v, [{ role: 'tool', text: 'Read a.ts', status: 'completed', output: 'file read ok' }]);
    const calls = callsOf(v);
    assert.equal(calls.length, 1, 'one call is drawn');
    const marks = calls[0].querySelectorAll('summary .tc-icon');
    assert.equal(marks.length, 1, 'one mark on the line');
    assert.ok(marks[0].className.includes('completed'), 'the mark is the completed one');
    assert.equal(calls[0].querySelector('summary').firstElementChild, marks[0], 'the mark comes first on the line');
    assert.equal(calls[0].querySelector('pre.tc-output')?.textContent, 'file read ok', 'the output is in the opened call');
  } finally { v.dispose(); }
});

test('a failed call shows the failed mark', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await openedHire(v, { calls: [] });
    await postTurns(v, [{ role: 'tool', text: 'Edit b.ts', status: 'failed', output: 'refused' }]);
    assert.ok(callsOf(v)[0].querySelector('summary .tc-icon.failed'), 'the failed mark is drawn');
  } finally { v.dispose(); }
});

test('a call with a diff shows the diff path and the added line', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await openedHire(v, { calls: [] });
    await postTurns(v, [{ role: 'tool', text: 'Edit c.ts', status: 'completed', diff: { path: 'src/c.ts', oldText: 'a', newText: 'an added line' } }]);
    const text = callsOf(v)[0].textContent;
    assert.ok(text.includes('src/c.ts'), 'the diff path is drawn');
    assert.ok(text.includes('an added line'), 'the added line is drawn');
  } finally { v.dispose(); }
});

test('a transcript whose calls carry none of the three is drawn as before, with no mark', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await openedHire(v, { calls: [] });
    await postTurns(v, [{ role: 'tool', text: 'Read d.ts' }]);
    assert.equal(v.$$('.hire[data-plan-id="plan-dev"] .hire-turn.tool').length, 1, 'the call is a plain turn line');
    assert.equal(v.$$('.hire[data-plan-id="plan-dev"] .tc-icon').length, 0, 'no mark is drawn');
  } finally { v.dispose(); }
});

test('an engine-calls-first hire with a plain transcript still draws the engine calls', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await openedHire(v, { calls: ['search_symbols HireRegistry'] });
    await postTurns(v, [{ role: 'tool', text: 'Read e.ts' }]);
    const section = v.$('.hire[data-plan-id="plan-dev"] .hire-transcript')?.textContent ?? '';
    assert.ok(section.includes('search_symbols HireRegistry'), 'the engine call is drawn');
    assert.ok(!section.includes('Read e.ts'), 'the plain transcript turn is not drawn in its place');
  } finally { v.dispose(); }
});
