// C216 (ledger row 28hb-216): every hire stands under the lead that hired it in the Agent Control tree; only ended hires fold into Done and Earlier.
// Stand-in agents only: the card and the engine's list rows are built here with the field shapes the engine sends (HireWatch#entryOf, HireRegistry#teamOf).
// The panel numbers its depths from a base (the first rows show data-depth 2), so every assertion compares depths one below the lead, not absolute values.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';
import { card, row, depthsIn, openEarlier } from './hierarchy-shared.mjs';

after(closeDom);

const post = (v, update) => act(async () => { v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update }); });
const said = (text) => ({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text } });

/** Prints each row the panel drew in a section: planId and data-depth. */
function printRows(testName, v, section) {
  const rows = v.$$(`${section} .hire[data-plan-id]`).map(r => `${r.getAttribute('data-plan-id')}@${r.getAttribute('data-depth')}`);
  console.log(`[${testName}] ${section} rows: ${rows.join(' ')}`);
}

async function ready(v) {
  await v.connect();
  await v.settle();
  await act(async () => { v.port.post({ type: 'promptStart' }); });
}

async function teamList(v, running, ended = []) {
  await act(async () => { v.port.post({ type: 'teamTruth', running, ended }); });
}

test('(a) a new session chain as HireWatch sends it: each hire stands one level below the lead that hired it', async () => {
  const name = 'a';
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('call-pm', 'pm', 'running', { name: 'Anton 2' }));
    await post(v, card('call-pm', 'pm', 'running', { name: 'Anton 2', enginePlan: 'plan-pm' }));
    await post(v, card('plan-noor', 'chief-engineer', 'running', { name: 'Noor 2', parentPlanId: 'call-pm' }));
    await post(v, card('plan-dev', 'developer', 'running', { name: 'Greta 2', parentPlanId: 'plan-noor' }));
    printRows(name, v, '.agents-hires');
    const d = depthsIn(v, '.agents-hires');
    assert.ok(d.has('call-pm') && d.has('plan-noor') && d.has('plan-dev'), 'every hire of the chain is in Hires');
    assert.equal(d.get('plan-noor'), d.get('call-pm') + 1, 'THE CLAIM: Noor 2 stands one level below the pm that hired it');
    assert.equal(d.get('plan-dev'), d.get('plan-noor') + 1, 'THE CLAIM: Greta 2 stands one level below Noor 2 that hired it');
  } finally { v.dispose(); }
});

test('(b) the same chain through the engine list: the pm keyed by its tool call id, the chief engineer and developer as teamTruth rows', async () => {
  const name = 'b';
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('call-pm', 'pm', 'running', { name: 'Anton 2', enginePlan: 'plan-pm' }));
    await teamList(v, [
      row('plan-pm', 'Anton 2', 'pm'),
      row('plan-noor', 'Noor 2', 'chief-engineer', { parentPlanId: 'plan-pm' }),
      row('plan-dev', 'Greta 2', 'developer', { parentPlanId: 'plan-noor' }),
    ]);
    printRows(name, v, '.agents-hires');
    const d = depthsIn(v, '.agents-hires');
    assert.ok(d.has('call-pm') && d.has('plan-noor') && d.has('plan-dev'), 'every hire of the chain is in Hires');
    assert.equal(d.get('plan-noor'), d.get('call-pm') + 1, 'THE CLAIM: Noor 2 stands one level below the pm that hired it');
    assert.equal(d.get('plan-dev'), d.get('plan-noor') + 1, 'THE CLAIM: Greta 2 stands one level below Noor 2 that hired it');
  } finally { v.dispose(); }
});

test('(c) a continued agent: Noor 2 hired again under the new pm, same seat and name, new plan id, stands once one level below the new pm', async () => {
  const name = 'c';
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, said('Earlier task'));
    await post(v, card('old-pm', 'pm', 'done', { name: 'Anton 1', enginePlan: 'plan-old-pm' }));
    await post(v, card('plan-old-noor', 'chief-engineer', 'done', { name: 'Noor 2', parentPlanId: 'old-pm' }));
    await post(v, said('New task'));
    await post(v, card('call-pm', 'pm', 'running', { name: 'Anton 2', enginePlan: 'plan-pm' }));
    await post(v, card('plan-noor', 'chief-engineer', 'running', { name: 'Noor 2', parentPlanId: 'call-pm' }));
    printRows(name, v, '.agents-hires');
    const d = depthsIn(v, '.agents-hires');
    const noor = [...d.keys()].filter(id => id === 'plan-noor' || id === 'plan-old-noor');
    assert.equal(noor.length, 1, 'THE CLAIM: Noor 2 is shown once in Hires');
    assert.equal(d.get('plan-noor'), d.get('call-pm') + 1, 'THE CLAIM: Noor 2 stands one level below the new pm');
  } finally { v.dispose(); }
});

test('(d) ended: pm, chief engineer and developer fold into one Earlier run, each one level below its lead; a working hire is never in Earlier or Done', async () => {
  const name = 'd';
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, said('First task'));
    await post(v, card('old-pm', 'pm', 'done', { name: 'Anton 1', enginePlan: 'plan-old-pm' }));
    await post(v, card('plan-old-noor', 'chief-engineer', 'done', { name: 'Noor 1', parentPlanId: 'old-pm' }));
    await post(v, card('plan-old-dev', 'developer', 'done', { name: 'Greta 1', parentPlanId: 'plan-old-noor' }));
    await post(v, said('Second task'));
    await post(v, card('call-new', 'dev', 'running', { name: 'Rafael 3' }));
    await openEarlier(v);
    printRows(name, v, '.agents-earlier-run');
    printRows(name, v, '.agents-hires');
    const e = depthsIn(v, '.agents-earlier-run');
    assert.equal(v.$$('.agents-earlier-run').length, 1, 'THE CLAIM: the earlier team is one Earlier run');
    assert.ok(e.has('old-pm') && e.has('plan-old-noor') && e.has('plan-old-dev'), 'every ended hire of the earlier team is in that run');
    assert.equal(e.get('plan-old-noor'), e.get('old-pm') + 1, 'THE CLAIM: the ended chief engineer stands one level below its pm in the run');
    assert.equal(e.get('plan-old-dev'), e.get('plan-old-noor') + 1, 'THE CLAIM: the ended developer stands one level below its chief engineer in the run');
    assert.ok(depthsIn(v, '.agents-hires').has('call-new'), 'THE CLAIM: the working hire stands in Hires');
    assert.ok(!e.has('call-new'), 'THE CLAIM: a working hire is never in Earlier');
  } finally { v.dispose(); }
});

test('(e) replaced lead: the pm replaced by a new card of the same seat and name; its working chief engineer stands one level below the new pm', async () => {
  const name = 'e';
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('call-pm-old', 'pm', 'running', { name: 'Anton 2', enginePlan: 'plan-pm-old' }));
    await post(v, card('plan-noor', 'chief-engineer', 'running', { name: 'Noor 2', parentPlanId: 'call-pm-old' }));
    await post(v, card('call-pm-old', 'pm', 'done', { name: 'Anton 2', enginePlan: 'plan-pm-old' }));
    await post(v, card('call-pm-new', 'pm', 'running', { name: 'Anton 2', enginePlan: 'plan-pm-new' }));
    printRows(name, v, '.agents-hires');
    const d = depthsIn(v, '.agents-hires');
    assert.ok(d.has('call-pm-new') && d.has('plan-noor'), 'the new pm and its chief engineer are in Hires');
    assert.equal(d.get('plan-noor'), d.get('call-pm-new') + 1, 'THE CLAIM: the working chief engineer stands one level below the new pm, not at the root');
  } finally { v.dispose(); }
});
