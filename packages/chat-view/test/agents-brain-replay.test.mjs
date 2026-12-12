// z14 over replayed cards, as 28hb-138 settled it: the brain of an ENDED hire is fixed text (the run is history), and only a WORKING
// hire keeps the menu, a pick there setting what the next hire of its seat runs on. The engine's card sequence (the fixture of
// engine-replay.test.mjs, the 'new' scenario) is replayed into the chat through the same entry points as engine-replay.test.mjs.
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { teamRowOf } from '@jawata/chat-core/test-support';
import { act, closeDom, viewOn } from './dom.mjs';
import { intentsOf, post, ready } from './agents-shared.mjs';
import { openEarlier } from './hierarchy-shared.mjs';

after(closeDom);

const LINES = readFileSync(new URL('./fixtures/engine-card-sequence.jsonl', import.meta.url), 'utf8')
  .split('\n').filter(Boolean).map(l => JSON.parse(l));
const NEW = LINES.filter(l => l.scenario === 'new');
const PM_CALL = 'new-call-pm';      // the pm's card id; its engine plan is new-plan-pm
const DEV = 'new-plan-dev';         // the developer's card id, which is also its engine plan

// As engine-replay.test.mjs: a failed run reaches the page as done, so the card of an ended run says done.
const stateOf = (s) => (s === 'failed' ? 'done' : s);

function cardUpdate(l) {
  const hire = { planId: l.planId, seat: l.seat, seatCommand: '/' + l.seat, brain: 'claude', model: 'sonnet', state: stateOf(l.state), elapsedMs: 1000, tokens: 10 };
  if (l.task) hire.task = l.task;
  if (l.name) hire.name = l.name;
  if (l.parentPlanId) hire.parentPlanId = l.parentPlanId;
  if (l.enginePlan) hire.enginePlan = l.enginePlan;
  return { sessionUpdate: l.sessionUpdate, toolCallId: l.toolCallId, title: l.seat, kind: 'execute', status: 'in_progress', _meta: { 'jawata/hire': hire } };
}

const rowOf = (l) => ({ planId: l.planId, name: l.name, seat: l.seat, parentPlanId: l.parentPlanId ?? '', task: 'task of ' + l.planId, brief: 'brief of ' + l.planId,
  brain: 'Claude Code', model: 'sonnet', elapsedMs: 5000, facts: { state: 'working', sinceSeconds: 5, currentCall: 'run_tests X', currentCallSeconds: 2, lastSaid: 'Working.' }, calls: [], answers: [] });

/** Lines from seq after to seq upto, in order; a run of team and ended lines is one team answer, as the engine sends it. */
async function feed(v, after, upto) {
  const groups = []; let answer = null;
  for (const l of NEW.filter(l => l.seq > after && l.seq <= upto)) {
    if (l.kind === 'card') { answer = null; groups.push({ card: l }); }
    else { if (!answer) { answer = { answer: [] }; groups.push(answer); } answer.answer.push(l); }
  }
  for (const g of groups) {
    if (g.card) { await post(v, cardUpdate(g.card)); continue; }
    const running = g.answer.filter(l => l.kind === 'team').flatMap(l => teamRowOf(rowOf(l)));
    const ended = g.answer.filter(l => l.kind === 'ended').map(l => ({ planId: l.planId, state: stateOf(l.state) }));
    await act(async () => { v.port.post({ type: 'teamTruth', running, ended }); });
  }
}

/** The row of one hire in the panel, by its card id; the test fails if the panel does not show it. */
function rowFor(v, planId) {
  const row = v.$(`.hire[data-plan-id="${planId}"]`);
  assert.ok(row, `the panel shows no row for ${planId}`);
  return row;
}

/** The Earlier runs and the Done list are opened as a person opens them, so their rows are read. */
async function openFinished(v) {
  await openEarlier(v);
  for (const d of v.$$('.agents-done-lead')) {
    if (!d.open) await act(async () => { d.open = true; d.dispatchEvent(new window.Event('toggle')); });
  }
}

test('an ended hire shows its brain and model as fixed text, with no menu, and a click on it sends nothing', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const intents = await intentsOf(v);
    await feed(v, -1, 999);
    await openFinished(v);
    for (const planId of [PM_CALL, DEV]) {
      const row = rowFor(v, planId);
      assert.equal(Boolean(row.querySelector('.brain-btn')), false, `${planId} has ended and still has a menu`);
      const text = row.querySelector('.brain-fixed');
      assert.ok(text, `${planId} has ended and shows no fixed brain`);
      assert.equal(text.textContent, 'claude · sonnet', `${planId} does not show the brain its run used`);
      assert.match(String(text.getAttribute('title')), /has ended and is not changed/);
    }
    await v.click(rowFor(v, DEV).querySelector('.brain-fixed'));
    assert.deepEqual(intents, [], 'a click on the fixed brain of an ended hire sends nothing');
  } finally { v.dispose(); }
});

test('a working hire has the brain menu; a pick sends one brain intent with its planId and sets the next hire of its seat, and the label stays', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const intents = await intentsOf(v);
    await feed(v, -1, 2);
    const row = rowFor(v, PM_CALL);
    assert.equal(Boolean(row.querySelector('.brain-fixed')), false, 'a working hire has no fixed text');
    const btn = row.querySelector('.brain-btn');
    assert.ok(btn, 'a working hire has the menu');
    const label = btn.textContent;
    await v.click(btn);
    await v.settle(() => v.$$('.brain-item').length > 0);
    await v.click(v.$$('.brain-item').find(e => e.textContent.includes('haiku')));
    assert.deepEqual(intents.filter(i => i.type === 'chooseBrain'), [{ type: 'chooseBrain', planId: PM_CALL, brain: 'claude', model: 'haiku' }]);
    // the core answers a pick with the stored choice for the seat (as R12 does)
    await act(async () => { v.port.post({ type: 'seatChoice', seat: 'pm', brain: 'claude', model: 'haiku', applies: 'applies from the next hire of this seat' }); });
    await v.click(rowFor(v, PM_CALL).querySelector('.brain-btn'));
    await v.settle(() => v.$('.brain-item[aria-selected="true"]'));
    assert.equal(v.$('.brain-item[aria-selected="true"]').textContent, '✓claude · haiku', 'the menu marks the pick as what the next hire starts on');
    assert.equal(v.$('.brain-menu-note').textContent, 'applies from the next hire of this seat');
    assert.equal(rowFor(v, PM_CALL).querySelector('.brain-btn').textContent, label, 'the label still says what the run started with');
    assert.equal(intents.filter(i => i.type === 'chooseBrain').length, 1, 'one brain intent was sent');
  } finally { v.dispose(); }
});

test('after the pick the hire ends: its card is fixed text with the started-with label, and a reloaded page shows the same and sends nothing', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const intents = await intentsOf(v);
    await feed(v, -1, 2);
    await v.click(rowFor(v, PM_CALL).querySelector('.brain-btn'));
    await v.settle(() => v.$$('.brain-item').length > 0);
    await v.click(v.$$('.brain-item').find(e => e.textContent.includes('haiku')));
    await act(async () => { v.port.post({ type: 'seatChoice', seat: 'pm', brain: 'claude', model: 'haiku', applies: 'applies from the next hire of this seat' }); });
    // the pm's next card says done (its card 11 in the fixture)
    await feed(v, 2, 11);
    await openFinished(v);
    const ended = rowFor(v, PM_CALL);
    assert.equal(Boolean(ended.querySelector('.brain-btn')), false, 'the ended hire has no menu');
    assert.equal(ended.querySelector('.brain-fixed')?.textContent, 'claude · sonnet', 'the ended hire shows the brain its run started with, not the pick');
    assert.equal(intents.filter(i => i.type === 'chooseBrain').length, 1, 'only the pick before the end was sent');
  } finally { v.dispose(); }

  const again = await viewOn('R12', { role: 'agents' });
  try {
    await ready(again);
    const reloaded = await intentsOf(again);
    await feed(again, -1, 11);
    await openFinished(again);
    const row = rowFor(again, PM_CALL);
    assert.equal(Boolean(row.querySelector('.brain-btn')), false, 'the reloaded page shows no menu on the ended hire');
    assert.equal(row.querySelector('.brain-fixed')?.textContent, 'claude · sonnet', 'the reloaded page shows the same label');
    await again.click(row.querySelector('.brain-fixed'));
    assert.deepEqual(reloaded, [], 'the reloaded page sends nothing');
  } finally { again.dispose(); }
});
