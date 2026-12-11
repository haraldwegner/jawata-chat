// 28hb-235 (chat half): an ended hire says what is left in words a person reads as an outcome, not the word "failed" where the chat's own
// fields tell which outcome it is. Only the fields the chat already reads: state, changedFileCount, endedBecause.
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

test('28hb-235: an ended hire whose engine check did not pass and that changed files says "not proven, work kept", not "failed"', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('np', 'dev', 'failed', { changedFileCount: 2, endedBecause: 'checks: 1 of 3 passed' }));
    assert.equal(v.$('.hire[data-plan-id="np"] .hire-state')?.textContent, 'not proven, work kept', 'THE CLAIM: the row still says "failed" for a hire that left work behind');
  } finally { v.dispose(); }
});

test('28hb-235 Done line: four ended hires that did not pass their checks and left work are counted "4 not proven", and no "failed" appears for them', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'done', { changedFileCount: 0 }));
    await post(v, card('h1', 'dev', 'failed', { parentPlanId: 'pm', changedFileCount: 1, endedBecause: 'checks: 0 of 2 passed' }));
    await post(v, card('h2', 'qa', 'failed', { parentPlanId: 'pm', changedFileCount: 3, endedBecause: 'checks: 1 of 2 passed' }));
    await post(v, card('h3', 'ce', 'failed', { parentPlanId: 'pm', changedFileCount: 1, endedBecause: 'checks: 0 of 1 passed' }));
    await post(v, card('h4', 'tm', 'failed', { parentPlanId: 'pm', changedFileCount: 2, endedBecause: 'checks: 2 of 4 passed' }));
    // the pm's own lead line (the principal's line holds only the pm itself)
    const line = v.$$('.agents-done-lead > summary').map(s => s.textContent).find(t => t.startsWith('pm · pm')) ?? '';
    assert.match(line, /· 4 not proven ·/, 'THE CLAIM: the Done line does not count four "not proven" hires');
    assert.doesNotMatch(line, /failed/, 'THE CLAIM: the word failed still appears in the Done line for these hires');
  } finally { v.dispose(); }
});

test('28hb-235 control: a failed hire that changed no files, and one whose end the chat cannot tell from a check, keep the old word "failed"', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    // the chat cannot tell a context-limit end from a failed check, because the engine's reasons carry no limit field: the old word stays
    await post(v, card('zero', 'dev', 'failed', { changedFileCount: 0, endedBecause: 'checks: 0 of 2 passed' }));
    await post(v, card('nocount', 'qa', 'failed', { endedBecause: 'checks: 0 of 2 passed' }));
    assert.equal(v.$('.hire[data-plan-id="zero"] .hire-state')?.textContent, 'failed', 'CONTROL: a no-files failed hire changed its word');
    assert.equal(v.$('.hire[data-plan-id="nocount"] .hire-state')?.textContent, 'failed', 'CONTROL: a failed hire with no count changed its word');
  } finally { v.dispose(); }
});
