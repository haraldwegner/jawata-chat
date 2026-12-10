// The engine's team list names each hire's lead (the row's parentPlanId). A card the panel already holds for that row must take the
// lead too (28hb-216): a chief engineer whose card arrived without a parent stays under its pm, not at the root of Hires.
// Each sequence goes in through the chat's real entry points: cards as sessionUpdate messages, each team answer as one teamTruth
// message whose rows pass through teamRowOf. Nothing is stubbed in the reducer. One fresh view per test, disposed in finally.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { teamRowOf } from '@jawata/chat-core/test-support';
import { act, closeDom, viewOn } from './dom.mjs';
import { post, ready } from './agents-shared.mjs';
import { card, row, depthsIn, openEarlier } from './hierarchy-shared.mjs';

after(closeDom);

const said = (text) => ({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text } });
const show = (tag, d) => console.log(`[${tag}] ${[...d].map(([id, n]) => `${id}@${n}`).join(' ')}`);

async function open() {
  const v = await viewOn('R12', { role: 'agents' });
  await ready(v);
  return v;
}

async function team(v, rows, ended = []) {
  await act(async () => { v.port.post({ type: 'teamTruth', running: rows.flatMap(r => teamRowOf(r)), ended }); });
}

const PM = (state = 'running') => card('call-pm', 'pm', state, { name: 'Anton 2', enginePlan: 'plan-pm' });
const CE_NOPARENT = (state = 'running') => card('plan-ce', 'chief-engineer', state, { name: 'Noor 2', enginePlan: 'plan-ce' });
const DEV = (state = 'running') => card('plan-dev', 'developer', state, { name: 'Greta 2', enginePlan: 'plan-dev', parentPlanId: 'plan-ce' });
const ROW_PM = row('plan-pm', 'Anton 2', 'pm');
const ROW_CE = row('plan-ce', 'Noor 2', 'chief-engineer', { parentPlanId: 'plan-pm' });
const ROW_DEV = row('plan-dev', 'Greta 2', 'developer', { parentPlanId: 'plan-ce' });

test('X1 a chief engineer whose card has no parentPlanId stands one level below its pm once the list names the pm', async () => {
  const v = await open();
  try {
    await post(v, PM());
    await post(v, CE_NOPARENT());
    await team(v, [ROW_PM, ROW_CE]);
    const d = depthsIn(v, '.agents-hires');
    show('X1', d);
    assert.equal(d.get('plan-ce'), d.get('call-pm') + 1, `X1: chief engineer at ${d.get('plan-ce')}, pm at ${d.get('call-pm')}; it must be one level below`);
  } finally { v.dispose(); }
});

test('X2 the same as X1 with the team answer arriving before the chief engineer card', async () => {
  const v = await open();
  try {
    await post(v, PM());
    await team(v, [ROW_PM, ROW_CE]);
    await post(v, CE_NOPARENT());
    const d = depthsIn(v, '.agents-hires');
    show('X2', d);
    assert.equal(d.get('plan-ce'), d.get('call-pm') + 1, `X2: chief engineer at ${d.get('plan-ce')}, pm at ${d.get('call-pm')}; it must be one level below`);
  } finally { v.dispose(); }
});

test('X3 pm, chief engineer and developer: the developer stands two levels below the pm once the list names the lead', async () => {
  const v = await open();
  try {
    await post(v, PM());
    await post(v, CE_NOPARENT());
    await post(v, DEV());
    await team(v, [ROW_PM, ROW_CE, ROW_DEV]);
    const d = depthsIn(v, '.agents-hires');
    show('X3', d);
    assert.equal(d.get('plan-ce'), d.get('call-pm') + 1, `X3: chief engineer at ${d.get('plan-ce')}, pm at ${d.get('call-pm')}`);
    assert.equal(d.get('plan-dev'), d.get('call-pm') + 2, `X3: developer at ${d.get('plan-dev')}, pm at ${d.get('call-pm')}; it must be two levels below`);
  } finally { v.dispose(); }
});

test('X4 a card whose parentPlanId names a card in the list is not overwritten by the row parent', async () => {
  // Two pm cards A and B sit at the same depth, in order A then B. The chief engineer card names A; its row names B.
  // Decision: the card's own parent (A) wins, so the chief engineer must be one level below A and between A and B in the rows.
  const v = await open();
  try {
    await post(v, card('call-pm-a', 'pm', 'running', { name: 'Anton 2', enginePlan: 'plan-pm-a' }));
    await post(v, card('call-pm-b', 'pm', 'running', { name: 'Anton 3', enginePlan: 'plan-pm-b' }));
    await post(v, card('plan-ce', 'chief-engineer', 'running', { name: 'Noor 2', enginePlan: 'plan-ce', parentPlanId: 'call-pm-a' }));
    await team(v, [row('plan-pm-a', 'Anton 2', 'pm'), row('plan-pm-b', 'Anton 3', 'pm'),
      row('plan-ce', 'Noor 2', 'chief-engineer', { parentPlanId: 'plan-pm-b' })]);
    const d = depthsIn(v, '.agents-hires');
    show('X4', d);
    const ids = [...d.keys()];
    assert.equal(d.get('plan-ce'), d.get('call-pm-a') + 1, `X4: chief engineer at ${d.get('plan-ce')}, its card's pm A at ${d.get('call-pm-a')}`);
    assert.ok(ids.indexOf('call-pm-a') < ids.indexOf('plan-ce') && ids.indexOf('plan-ce') < ids.indexOf('call-pm-b'),
      `X4: rows in order ${ids.join(' ')}; the chief engineer must sit between A and B`);
  } finally { v.dispose(); }
});

test('X5 after the hires end and the next task starts, the pm and its chief engineer are in one Done group or one Earlier run, one level apart', async () => {
  const v = await open();
  try {
    await post(v, PM());
    await post(v, CE_NOPARENT());
    await team(v, [ROW_PM, ROW_CE]);
    await post(v, PM('done'));
    await post(v, CE_NOPARENT('done'));
    await team(v, [], [{ planId: 'plan-pm', state: 'done' }, { planId: 'plan-ce', state: 'done' }]);
    await post(v, said('Next task'));
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    await post(v, card('plan-next', 'developer', 'running', { name: 'Rafael 4', enginePlan: 'plan-next' }));
    await openEarlier(v);
    for (const d of v.$$('.agents-done-lead')) {
      if (!d.open) await act(async () => { d.open = true; d.dispatchEvent(new window.Event('toggle')); });
    }
    const groups = [...v.$$('.agents-done'), ...v.$$('.agents-earlier-run')];
    const group = groups.find(g => g.querySelector('[data-plan-id="call-pm"]'));
    assert.ok(group, 'X5: the pm is in no Done group or Earlier run');
    const d = new Map([...group.querySelectorAll('.hire[data-plan-id]')].map(e => [e.getAttribute('data-plan-id'), Number(e.getAttribute('data-depth'))]));
    show('X5', d);
    assert.ok(d.has('plan-ce'), 'X5: the chief engineer is not in the same group as its pm');
    assert.equal(d.get('plan-ce'), d.get('call-pm') + 1, `X5: chief engineer at ${d.get('plan-ce')}, pm at ${d.get('call-pm')}; it must be one level below`);
  } finally { v.dispose(); }
});

test('X6 a card re-sent with a different parentPlanId naming another card of the list takes the new parent', async () => {
  // Pm cards A then B. The chief engineer card first names A, then is re-sent naming B. The new parent (B) must win:
  // the chief engineer sits one level below B and after B in the rows.
  const v = await open();
  try {
    await post(v, card('call-pm-a', 'pm', 'running', { name: 'Anton 2', enginePlan: 'plan-pm-a' }));
    await post(v, card('call-pm-b', 'pm', 'running', { name: 'Anton 3', enginePlan: 'plan-pm-b' }));
    await post(v, card('plan-ce', 'chief-engineer', 'running', { name: 'Noor 2', enginePlan: 'plan-ce', parentPlanId: 'call-pm-a' }));
    await post(v, card('plan-ce', 'chief-engineer', 'running', { name: 'Noor 2', enginePlan: 'plan-ce', parentPlanId: 'call-pm-b' }));
    await team(v, [row('plan-pm-a', 'Anton 2', 'pm'), row('plan-pm-b', 'Anton 3', 'pm'),
      row('plan-ce', 'Noor 2', 'chief-engineer', { parentPlanId: 'plan-pm-b' })]);
    const d = depthsIn(v, '.agents-hires');
    show('X6', d);
    const ids = [...d.keys()];
    assert.equal(d.get('plan-ce'), d.get('call-pm-b') + 1, `X6: chief engineer at ${d.get('plan-ce')}, its new pm B at ${d.get('call-pm-b')}; it must be one level below`);
    assert.ok(ids.indexOf('call-pm-b') < ids.indexOf('plan-ce'), `X6: rows in order ${ids.join(' ')}; the chief engineer must sit after B`);
  } finally { v.dispose(); }
});
