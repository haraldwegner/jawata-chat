// 28h-bugfixes C2: the Hires, Done (this run) and Earlier sections, the observer count and the failed hire that waits for its handling.
// One test per rule of the chief engineer's C2 text, each red on the code before C2.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

const post = (v, update) => act(async () => { v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update }); });
const card = (planId, seat, state, extra = {}) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
  _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state, elapsedMs: 1000, tokens: 10, ...extra } } });
const said = (text) => ({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text } });

async function ready(v) {
  await v.connect();
  await v.settle();
  await act(async () => { v.port.post({ type: 'promptStart' }); });
}

/** The plan ids of the hire rows inside one section, in the order the panel draws them. */
const planIdsIn = (v, section) => v.$$(`${section} .hire[data-plan-id]`).map(r => r.getAttribute('data-plan-id'));

/** Opens every folded line of the Done section, so the cards it holds are in the page. */
async function openDoneLines(v) {
  for (const line of v.$$('.agents-done-lead')) { await v.click(line.querySelector('summary')); }
}

test('(a) Hires shows only the working agents and their working leads; an ended developer of the latest team is not in Hires', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'running'));
    await post(v, card('ce', 'chief-engineer', 'running', { parentPlanId: 'pm' }));
    await post(v, card('d1', 'dev', 'done', { parentPlanId: 'ce' }));
    await post(v, card('d2', 'dev', 'done', { parentPlanId: 'pm' }));
    assert.deepEqual(planIdsIn(v, '.agents-hires'), ['pm', 'ce'],
      'THE CLAIM: Hires shows the ended developers of the latest team as well as the working agents and their leads');
  } finally { v.dispose(); }
});

test('(b) Done (this run) sits between Hires and Earlier, with one folded line per lead, the exact summary, and cards when unfolded', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'done', { costUsd: 0.2 }));
    await post(v, card('d1', 'dev', 'done', { parentPlanId: 'pm', costUsd: 0.24 }));
    await post(v, card('d2', 'dev', 'failed', { parentPlanId: 'pm' }));
    await post(v, card('d3', 'dev', 'done', { parentPlanId: 'pm', costUsd: 0.1 }));
    const done = v.$('.agents-done');
    assert.ok(done, 'THE CLAIM: no Done (this run) section exists for the ended hires of the latest team');
    assert.equal(v.$('.agents-done-title')?.textContent, 'Done (this run)');
    const lines = v.$$('.agents-done-lead');
    assert.equal(lines.length, 2, 'one folded line per lead: the principal and pm');
    assert.ok(lines.every(l => l.tagName === 'DETAILS' && !l.open), 'each line is folded');
    assert.deepEqual(lines.map(l => l.querySelector('summary').textContent).sort(), [
      'pm · pm · 3 hires · 1 failed · $0.34 and 1 not reported',
      'principal · main · 1 hire · 0 failed · $0.20',
    ], 'the exact summary of each lead line');
    await openDoneLines(v);
    const shown = v.$$('.agents-done .hire[data-plan-id]').map(r => r.getAttribute('data-plan-id'));
    for (const id of ['pm', 'd1', 'd2', 'd3']) {
      assert.ok(shown.includes(id), `unfolded, the Done lines show the card of ${id}`);
    }
  } finally { v.dispose(); }
});

test('(c) an earlier run stays in Earlier and never appears in Done; the later team is the one in Done', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, said('First task'));
    await post(v, card('old1', 'pm', 'done', { costUsd: 0.2 }));
    await post(v, card('old2', 'dev', 'done', { parentPlanId: 'old1', costUsd: 0.24 }));
    await post(v, said('Second task'));
    await post(v, card('new', 'dev', 'done'));
    assert.ok(v.$('.agents-earlier-run'), 'the earlier run is listed under Earlier');
    assert.ok(v.$('.agents-done'), 'THE CLAIM: the latest team has no Done (this run) section');
    await openDoneLines(v);
    assert.deepEqual(planIdsIn(v, '.agents-done'), ['new'], 'CONTROL: only the latest team is in Done');
    await v.click(v.$('.agents-earlier-run > summary'));
    assert.ok(!v.$('.agents-done [data-plan-id="old1"]'), 'CONTROL: an earlier run was counted in Done');
  } finally { v.dispose(); }
});

test('(d) one continuing agent with three arrivals and three observers is one card with the count 3, which unfolds into three observer lines; observers are no rows', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('a1', 'dev', 'done', { name: 'Emil' }));
    await post(v, card('o1', 'observer', 'done', { parentPlanId: 'a1', name: 'Obs1', task: 'checks the steps of Emil · dev' }));
    await post(v, card('a2', 'dev', 'done', { name: 'Emil' }));
    await post(v, card('o2', 'observer', 'done', { parentPlanId: 'a2', name: 'Obs2', task: 'checks the steps of Emil · dev' }));
    await post(v, card('a3', 'dev', 'running', { name: 'Emil' }));
    await post(v, card('o3', 'observer', 'done', { parentPlanId: 'a3', name: 'Obs3', task: 'checks the steps of Emil · dev' }));
    await post(v, card('solo', 'qa', 'running'));
    assert.deepEqual(planIdsIn(v, '.agents-hires'), ['a3', 'solo'], 'THE CLAIM: observers or earlier arrivals are rows');
    const count = v.$('.hire[data-plan-id="a3"] .hire-line.hire-head .hire-observers > summary');
    assert.equal(count?.textContent, '3 checks', 'THE CLAIM: the three arrivals do not show one count of 3 checks on the card');
    await v.click(count);
    assert.equal(v.$$('.hire[data-plan-id="a3"] .hire-observers .hire-observer').length, 3, 'unfolded, one observer line each');
    assert.equal(v.$('.hire[data-plan-id="solo"] .hire-observers'), null, 'CONTROL: a card with no observer has no count');
    for (const id of ['o1', 'o2', 'o3']) {
      assert.equal(v.$(`.hire[data-plan-id="${id}"]`), null, `CONTROL: observer ${id} is drawn as a row`);
    }
  } finally { v.dispose(); }
});

test('(e) a failed developer stays in Hires with its lead until the same lead hires the same seat again, then moves to Done; a different seat leaves it in Hires', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('ce', 'chief-engineer', 'running'));
    await post(v, card('fd', 'dev', 'failed', { parentPlanId: 'ce', endedBecause: 'check run_tests reported 1 error' }));
    await post(v, card('ce3', 'chief-engineer', 'running'));
    await post(v, card('xf', 'dev', 'failed', { parentPlanId: 'ce3' }));
    await post(v, card('xq', 'qa', 'done', { parentPlanId: 'ce3' }));
    assert.ok(planIdsIn(v, '.agents-hires').includes('fd'), 'THE CLAIM: a failed developer not yet handled is not in Hires');
    assert.ok(planIdsIn(v, '.agents-hires').includes('xf'), 'CONTROL: the failed hire of the other lead is not in Hires');
    await post(v, card('nd', 'dev', 'done', { parentPlanId: 'ce' }));
    assert.ok(!planIdsIn(v, '.agents-hires').includes('fd'), 'THE CLAIM: the failed developer stays in Hires after its lead hired the same seat again');
    assert.ok(planIdsIn(v, '.agents-hires').includes('xf'), 'CONTROL: the failed hire whose lead hired a different seat left Hires');
    const leadLines = v.$$('.agents-done-lead > summary').map(s => s.textContent);
    assert.ok(leadLines.includes('chief-engineer · chief-engineer · 2 hires · 1 failed · cost not reported'),
      `THE CLAIM: the handled failed developer is not counted in its lead's Done line; the Done lines are ${JSON.stringify(leadLines)}`);
  } finally { v.dispose(); }
});

test('(f) a failed hire whose lead has ended is not in Hires and stands in Done under that lead', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'done'));
    await post(v, card('fd', 'dev', 'failed', { parentPlanId: 'pm' }));
    assert.deepEqual(planIdsIn(v, '.agents-hires'), [], 'THE CLAIM: the ended lead and its failed hire are in Hires');
    await openDoneLines(v);
    const shown = v.$$('.agents-done .hire[data-plan-id]').map(r => r.getAttribute('data-plan-id'));
    assert.ok(shown.includes('pm') && shown.includes('fd'), 'THE CLAIM: Done does not hold both the ended lead and its failed hire');
    const leadLines = v.$$('.agents-done-lead > summary').map(s => s.textContent);
    assert.ok(leadLines.includes('pm · pm · 1 hire · 1 failed · cost not reported'),
      `THE CLAIM: the failed hire is not counted in its lead's Done line; the Done lines are ${JSON.stringify(leadLines)}`);
  } finally { v.dispose(); }
});

test('(g) CONTROL a failed hire whose lead still works stays in Hires with its lead', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'running'));
    await post(v, card('fd', 'dev', 'failed', { parentPlanId: 'pm' }));
    assert.deepEqual(planIdsIn(v, '.agents-hires'), ['pm', 'fd'], 'CONTROL: a failed hire of a working lead is no longer in Hires with its lead');
  } finally { v.dispose(); }
});

test('(h) CONTROL a failed hire of the principal stays in Hires as today', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('fd', 'dev', 'failed'));
    assert.deepEqual(planIdsIn(v, '.agents-hires'), ['fd'], 'CONTROL: a failed hire of the principal left Hires');
  } finally { v.dispose(); }
});

test('(i) a failed hire leaves Hires with its lead when the lead ends later and stands in Done', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'running'));
    await post(v, card('fd', 'dev', 'failed', { parentPlanId: 'pm' }));
    assert.deepEqual(planIdsIn(v, '.agents-hires'), ['pm', 'fd'], 'CONTROL: before the lead ends both are in Hires');
    await post(v, card('pm', 'pm', 'done'));
    assert.deepEqual(planIdsIn(v, '.agents-hires'), [], 'THE CLAIM: after the lead ended both still sit in Hires');
    await openDoneLines(v);
    const shown = v.$$('.agents-done .hire[data-plan-id]').map(r => r.getAttribute('data-plan-id'));
    assert.ok(shown.includes('pm') && shown.includes('fd'), 'THE CLAIM: after the lead ended, Done does not hold both');
  } finally { v.dispose(); }
});
