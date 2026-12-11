// C3 (28h-z42, instruction 3): a hire the engine refused, or that never started, whose lead stands in a Done group of the latest team, counts as an
// attempt in that lead's Done line ("N attempted"). It is not an ended agent and not a failed one.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

const post = (v, update) => act(async () => { v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update }); });
const card = (planId, seat, state, extra = {}) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
  _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state, elapsedMs: 1000, tokens: 10, ...extra } } });

async function ready(v) {
  await v.connect();
  await v.settle();
  await act(async () => { v.port.post({ type: 'promptStart' }); });
}

/** The summary texts of the folded Done lines, in the order the panel draws them. */
const doneLines = (v) => v.$$('.agents-done-lead > summary').map(s => s.textContent);

test('(h) a lead with two ended hires and one refused hire shows the Done line with `1 attempted`', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'done', { costUsd: 0.2 }));
    await post(v, card('d1', 'dev', 'done', { parentPlanId: 'pm', costUsd: 0.24 }));
    await post(v, card('d2', 'dev', 'done', { parentPlanId: 'pm', costUsd: 0.1 }));
    await post(v, card('d3', 'dev', 'refused', { parentPlanId: 'pm', refusal: 'no brain' }));
    assert.ok(doneLines(v).includes('pm · pm · 2 hires · 0 failed · 1 attempted · $0.34'),
      `THE CLAIM: the refused hire is not counted as an attempt in its lead's Done line; lines: ${JSON.stringify(doneLines(v))}`);
  } finally { v.dispose(); }
});

test('(i) the same lead without the refused hire shows the old Done line, unchanged', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'done', { costUsd: 0.2 }));
    await post(v, card('d1', 'dev', 'done', { parentPlanId: 'pm', costUsd: 0.24 }));
    await post(v, card('d2', 'dev', 'done', { parentPlanId: 'pm', costUsd: 0.1 }));
    assert.ok(doneLines(v).includes('pm · pm · 2 hires · 0 failed · $0.34'),
      `CONTROL: the old line changed; lines: ${JSON.stringify(doneLines(v))}`);
    assert.ok(!doneLines(v).some(l => l.includes('attempted')), 'CONTROL: a line says attempted with no attempt in it');
  } finally { v.dispose(); }
});

test('(j) a refused hire adds to neither the lead\'s ended count nor its failed count', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'done', { costUsd: 0.2 }));
    await post(v, card('d1', 'dev', 'done', { parentPlanId: 'pm', costUsd: 0.24 }));
    await post(v, card('d3', 'dev', 'refused', { parentPlanId: 'pm', refusal: 'no brain' }));
    const line = doneLines(v).find(l => l.startsWith('pm · pm ·'));
    assert.ok(line, `THE CLAIM: no Done line for the lead; lines: ${JSON.stringify(doneLines(v))}`);
    assert.ok(line.includes(' · 1 hire · 0 failed'), `the refused hire was counted as an ended hire or a failed one: ${line}`);
  } finally { v.dispose(); }
});
