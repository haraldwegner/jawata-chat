// 28hb-235 (chat half), FX-C5: an ended hire says how it ended in the engine's own words. A card with the engine's `outcome` shows its `words` on
// the row and is counted under its kind in the Done line; a card without `outcome` (an older engine) keeps the word of its state and its count.
import { existsSync, readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

// The six cards the engine wrote, one per outcome kind (FX-C5 golden file; absolute path on purpose).
const GOLDEN = '/home/harald/CursorProjects/jawata-plans/sprint-28/mcp/28h-bugfixes-evidence/hire-card-outcome.json';
const GOLDEN_MISSING = existsSync(GOLDEN) ? false : `golden file missing: ${GOLDEN}`;

const post = (v, update) => act(async () => { v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update }); });
const card = (planId, seat, state, extra = {}) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
  _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state, elapsedMs: 1000, tokens: 10, ...extra } } });

async function ready(v) {
  await v.connect();
  await v.settle();
  await act(async () => { v.port.post({ type: 'promptStart' }); });
}

/** The summary text of the Done line of the lead whose line starts with `start`; '' when there is none. */
const doneLineStarting = (v, start) => v.$$('.agents-done-lead > summary').map(s => s.textContent).find(t => t.startsWith(start)) ?? '';

test('28hb-235: an ended hire with the engine outcome NOT_PROVEN shows the engine words, "not proven, work kept", not "failed"', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    // no changedFileCount or endedBecause on the card: only the engine's outcome can give the words
    await post(v, card('np', 'dev', 'failed', { outcome: { kind: 'NOT_PROVEN', words: 'not proven, work kept', counted: 'not proven' } }));
    assert.equal(v.$('.hire[data-plan-id="np"] .hire-state')?.textContent, 'not proven, work kept', 'THE CLAIM: the row does not show the engine outcome words');
  } finally { v.dispose(); }
});

test('28hb-235 Done line: four ended hires with the engine outcome NOT_PROVEN are counted "4 not proven", and no "failed" is in the line', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    // no changedFileCount or endedBecause on the cards: only the engine's outcome can say "not proven"
    const np = { outcome: { kind: 'NOT_PROVEN', words: 'not proven, work kept', counted: 'not proven' } };
    await post(v, card('pm', 'pm', 'done', { changedFileCount: 0 }));
    await post(v, card('h1', 'dev', 'failed', { parentPlanId: 'pm', ...np }));
    await post(v, card('h2', 'qa', 'failed', { parentPlanId: 'pm', ...np }));
    await post(v, card('h3', 'ce', 'failed', { parentPlanId: 'pm', ...np }));
    await post(v, card('h4', 'tm', 'failed', { parentPlanId: 'pm', ...np }));
    const line = doneLineStarting(v, 'pm · pm');
    assert.match(line, /· 4 not proven ·/, 'THE CLAIM: the Done line does not count four "not proven" hires');
    assert.doesNotMatch(line, /failed/, 'THE CLAIM: the word failed still appears in the Done line for these hires');
  } finally { v.dispose(); }
});

test('28hb-235 control: a failed hire WITHOUT outcome keeps the word "failed" and its legacy count, even with changed files and a check reason', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    // an older engine's card: no outcome, so the chat must not guess "not proven, work kept" from the check reason
    await post(v, card('pm', 'pm', 'done', { changedFileCount: 0 }));
    await post(v, card('old', 'dev', 'failed', { parentPlanId: 'pm', changedFileCount: 2, endedBecause: 'checks: 1 of 3 passed' }));
    await post(v, card('ok', 'qa', 'done', { parentPlanId: 'pm', changedFileCount: 1 }));
    assert.equal(v.$('.hire[data-plan-id="old"] .hire-state')?.textContent, 'failed', 'CONTROL: a failed hire without outcome changed its word');
    assert.match(doneLineStarting(v, 'pm · pm'), /· 1 failed ·/, 'CONTROL: the legacy Done count "1 failed" is gone');
  } finally { v.dispose(); }
});

test('28hb-235 golden: the six cards the engine wrote give the principal\'s Done line exactly the outcome counts, with no "failed" and no "not known"', { skip: GOLDEN_MISSING }, async () => {
  const cards = JSON.parse(readFileSync(GOLDEN, 'utf8'));
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    for (const { planId, seat, state, ...rest } of cards) { await post(v, card(planId, seat, state, rest)); }
    // the sixth card (state running) is working, so it is not in Done
    const line = doneLineStarting(v, 'principal · main');
    assert.equal(line, 'principal · main · 5 hires · 1 done · 1 not proven · 2 ended at its limit · 1 nothing done · cost not reported',
      'THE CLAIM: the principal\'s Done line does not carry the engine outcome counts');
    assert.doesNotMatch(line, /failed/, 'THE CLAIM: the word failed is in the principal\'s Done line');
    assert.doesNotMatch(line, /not known/, 'THE CLAIM: the word "not known" is in the principal\'s Done line');
  } finally { v.dispose(); }
});
