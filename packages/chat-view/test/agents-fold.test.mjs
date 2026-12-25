// 28i R1.2 round 8, 8d (instruction 2): a card's live clocks run only while the card is shown. A folded Hires list, or a hidden page, takes
// no clock ticks; shown again, the figures are current at once; nothing of the history is dropped.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';
import { post, ready } from './agents-shared.mjs';

after(closeDom);

const card = (planId, seat, extra = {}) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
  _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state: 'running', elapsedMs: 1000, tokens: 10, ...extra } } });
const team = (v, running) => act(async () => { v.port.post({ type: 'teamTruth', running }); });
const row = (planId, name, seat, facts, extra = {}) => ({ planId, name, seat, task: 'task of ' + planId, brain: 'Claude Code', model: 'sonnet', parentPlanId: '',
  elapsedMs: 60_000, facts, calls: [], answers: [], ...extra });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const said = text => ({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text } });

// Counts the one-second intervals set and not yet cleared on the page's clock.
function countSecondIntervals() {
  const real = { set: globalThis.setInterval, clear: globalThis.clearInterval };
  const active = new Map();
  globalThis.setInterval = (fn, ms, ...rest) => { const t = real.set(fn, ms, ...rest); if (ms === 1000) { active.set(t, new Error().stack.split('\n').slice(2, 5).join(' << ')); } return t; };
  globalThis.clearInterval = t => { active.delete(t); return real.clear(t); };
  return { count: () => active.size, where: () => [...active.values()].join(' || '), restore: () => { globalThis.setInterval = real.set; globalThis.clearInterval = real.clear; } };
}

// One working agent under an idle lead, the Hires list open; the agent is a row of the lead's team, as agents-facts draws it.
async function viewWithWorker(extraRows = []) {
  const v = await viewOn('R12', { role: 'agents' });
  await ready(v);
  await post(v, card('lead', 'pm', { name: 'Ines', enginePlan: 'plan-lead', state: 'completed' }));
  await team(v, [row('plan-lead', 'Ines', 'pm', undefined, { state: 'completed' }), row('plan-pm', 'Greta', 'developer', { state: 'working', sinceSeconds: 5 }, { parentPlanId: 'plan-lead', brief: 'Fix it' }), ...extraRows]);
  // the principal is idle: its turn has ended (a team truth may leave it processing)
  await act(async () => { v.port.post({ type: 'promptEnd' }); });
  return v;
}
const hires = v => v.$('details.agents-hires');
const summary = v => hires(v).querySelector('summary');
// jsdom fires the details' toggle event a task later: the click is followed by a short settle so the page has taken the fold
const toggle = v => act(async () => { summary(v).click(); await sleep(30); });
const figure = v => v.$('.hire[data-plan-id="plan-pm"] .hire-facts')?.textContent;

test('(a) a folded Hires list takes no clock ticks; the card\'s two clocks run while it is open', async () => {
  const counter = countSecondIntervals();
  const v = await viewWithWorker();
  try {
    assert.ok(counter.count() > 0, 'the Hires list is open: the card\'s clocks run');
    await toggle(v);
    assert.equal(hires(v).open, false, 'the person folded Hires');
    assert.equal(counter.count(), 0, 'folded: no clock runs');
  } finally { v.dispose(); counter.restore(); }
});

test('(b) unfolded again, the card shows its current figure at once and its two clocks run again', async () => {
  const counter = countSecondIntervals();
  const v = await viewWithWorker();
  try {
    const before = Number(figure(v).match(/\d+/)[0]);
    await toggle(v);
    await sleep(2300);
    await toggle(v);
    const after = Number(figure(v).match(/\d+/)[0]);
    assert.ok(after >= before + 2, 'the figure is current at once: at least 2 more than before the fold, got ' + figure(v));
    assert.ok(counter.count() > 0, 'open again: the card\'s clocks run again');
  } finally { v.dispose(); counter.restore(); }
});

test('(c) a hidden page takes no clock ticks, a running principal included; shown again the figures are current at once', async () => {
  const counter = countSecondIntervals();
  const v = await viewWithWorker();
  try {
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    assert.ok(counter.count() >= 3, 'the principal runs and the card runs its clocks');
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    await act(async () => { document.dispatchEvent(new window.Event('visibilitychange')); });
    assert.equal(counter.count(), 0, 'hidden: no clock runs, the running principal included');
    await sleep(2300);
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    await act(async () => { document.dispatchEvent(new window.Event('visibilitychange')); });
    assert.ok(counter.count() >= 3, 'shown again: the clocks run again');
    assert.ok(Number(figure(v).match(/\d+/)[0]) >= 7, 'the card\'s figure is current at once, got ' + figure(v));
  } finally {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    v.dispose(); counter.restore();
  }
});

test('(d) no cap: 120 finished hires and 3 working ones; folding and unfolding Hires draws the same rows and drops none', async () => {
  const done = Array.from({ length: 120 }, (_, i) => card('done-' + i, 'developer', { name: 'Done ' + i, state: 'completed' }));
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    // eleven earlier runs, each asked with its own message and one finished hire, so the Earlier check has more than ten to fold
    for (let i = 1; i <= 11; i++) {
      await post(v, said(`run ${i}`));
      await post(v, card('earlier-' + i, 'developer', { name: 'Earlier ' + i, state: 'completed' }));
    }
    await post(v, said('latest'));
    await post(v, card('lead', 'pm', { name: 'Ines', enginePlan: 'plan-lead' }));
    for (const d of done) { await post(v, d); }
    const working = ['w1', 'w2', 'w3'].map(id => row('plan-' + id, id, 'developer', { state: 'working', sinceSeconds: 3 }, { parentPlanId: 'plan-lead' }));
    await team(v, [row('plan-lead', 'Ines', 'pm', undefined), ...working]);
    const rows = () => v.$$('.hire-facts').length;
    const before = rows();
    assert.equal(before, 3, 'the three working rows are drawn');
    await toggle(v);
    await toggle(v);
    assert.equal(rows(), before, 'after folding and unfolding the same rows are drawn');
    // Earlier "more..." check (8d): ten earlier rows are drawn, the rest sit behind the button.
    const earlierRows = () => v.$$('.agents-earlier-run').length;
    const moreButton = () => v.$('.agents-earlier-more');
    assert.equal(moreButton()?.textContent.trim(), 'more...', '(i) the more... button is drawn');
    assert.equal(earlierRows(), 10, '(i) ten earlier rows are drawn');
    await toggle(v);
    await toggle(v);
    assert.equal(earlierRows(), 10, '(ii) after folding and unfolding the same ten earlier rows are drawn');
    assert.equal(moreButton()?.textContent.trim(), 'more...', '(ii) the more... button is still drawn');
    assert.equal(rows(), before, '(ii) the three working rows are still drawn');
    await act(async () => { moreButton().click(); });
    assert.equal(earlierRows(), 11, '(iii) clicking the button draws all eleven earlier rows');
    assert.equal(moreButton(), null, '(iii) the button is gone');
  } finally { v.dispose(); }
});
