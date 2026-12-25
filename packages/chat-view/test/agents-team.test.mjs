// Stage 27 (u), his words 2026-11-18: after a fold, Agent Control said "8 finished" and showed none, so "done · 0 files changed" was visible
// nowhere. The latest team's agents stay shown after they end with how each ended and how many files it changed.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';
import { rowsDerivedCount } from '../dist/Agents.js';

after(closeDom);

const post = (v, update) => act(async () => { v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update }); });
const card = (planId, seat, state, extra = {}) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
  _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state, elapsedMs: 1000, tokens: 10, ...extra } } });

async function ready(v) {
  await v.connect();
  await v.settle();
  await act(async () => { v.port.post({ type: 'promptStart' }); });
}

test('an ended agent of the latest team stays shown and says how many files its run changed, zero included; an agent that sent no count says none', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'done', { changedFileCount: 0 }));
    await post(v, card('dev', 'dev', 'done', { parentPlanId: 'pm', changedFileCount: 2 }));
    await post(v, card('qa', 'qa', 'done', { parentPlanId: 'pm' }));
    const files = id => v.$(`.hire[data-plan-id="${id}"] .hire-files`)?.textContent;
    assert.equal(files('pm'), '0 files changed', 'THE CLAIM: "done · 0 files changed" was visible nowhere');
    assert.equal(files('dev'), '2 files changed');
    assert.equal(files('qa'), undefined, 'CONTROL: a card with no count was shown as zero');
    assert.match(v.$('.hire[data-plan-id="pm"] .hire-state').textContent, /done/);
  } finally { v.dispose(); }
});

test('28h-bugfixes H9 (F21): a failed agent\'s card says why it ended and which check did not pass; a done card shows no such line', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('failed', 'dev', 'failed', { endedBecause: 'its time ran out; check run_tests reported 2 error(s)' }));
    await post(v, card('fine', 'dev', 'done', { parentPlanId: 'failed', endedBecause: 'should not show' }));
    const ended = id => v.$(`.hire[data-plan-id="${id}"] .hire-ended`)?.textContent;
    assert.equal(ended('failed'), 'Ended because: its time ran out; check run_tests reported 2 error(s)', 'THE CLAIM: the card did not say why it failed');
    assert.equal(ended('fine'), undefined, 'CONTROL: a done card showed a failure reason');
  } finally { v.dispose(); }
});

test('28h-bugfixes H20 (e): an agent\'s card names the engine version its run went through; a card that sent none names none', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('ran', 'dev', 'done', { engineVersion: '4.6.26' }));
    await post(v, card('older', 'dev', 'done', { parentPlanId: 'ran' }));
    const engine = id => v.$(`.hire[data-plan-id="${id}"] .hire-engine`)?.textContent;
    assert.equal(engine('ran'), 'engine 4.6.26', 'THE CLAIM: the card does not say which engine ran it');
    assert.equal(engine('older'), undefined, 'CONTROL: a card that sent no version names one');
  } finally { v.dispose(); }
});

test('28h-bugfixes H34: an agent that started agents of its own says so on its card, naming the tools; one that started none says nothing of it', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('own', 'dev', 'done', { toolUse: { observed: true, jawata: 3, other: 0, shellOnJava: [], failed: [], ownAgents: ['Task', 'Task', 'swarm'] } }));
    await post(v, card('clean', 'dev', 'done', { parentPlanId: 'own', toolUse: { observed: true, jawata: 3, other: 0, shellOnJava: [], failed: [] } }));
    const use = id => v.$(`.hire[data-plan-id="${id}"] .hire-use`)?.textContent;
    assert.equal(use('own'), 'started 3 agents of its own (Task, swarm)', 'THE CLAIM: the card does not say it started agents of its own');
    assert.equal(use('clean'), undefined, 'CONTROL: a card with nothing to flag shows a mark');
  } finally { v.dispose(); }
});

test('28h-bugfixes H34: an agent on a program that can start agents of its own, which jawata cannot switch off, says so on its card before any is started', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('cur', 'dev', 'done', { toolUse: { observed: true, jawata: 2, other: 0, shellOnJava: [], failed: [], ownAgentsUnheld: 'cursor' } }));
    const use = v.$('.hire[data-plan-id="cur"] .hire-use')?.textContent;
    assert.equal(use, 'cursor can start agents of its own; jawata cannot switch that off', 'THE CLAIM: the card is silent about a program jawata cannot hold');
  } finally { v.dispose(); }
});

const said = (text) => ({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text } });

test('a team hired for an earlier message of the person is folded into one line, and the latest team is listed', async () => {
  // 28hb-137: a later turn with no message of the person between is a turn the engine started, and its hires belong to the same team; it takes
  // the person's next message to begin another team.
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('old', 'dev', 'done'));
    await post(v, said('a later message'));
    await act(async () => { v.port.post({ type: 'promptStart' }); }); // the turn that answers it, which hires again
    await post(v, card('new', 'dev', 'done'));
    const listed = v.$$('.hire[data-plan-id]').map(r => r.getAttribute('data-plan-id'));
    assert.deepEqual(listed, ['new'], 'the earlier team was listed, or the latest was not');
    assert.equal(v.$('.agents-earlier-run summary')?.textContent, 'task of old · 1 agent · cost not reported', 'with no message of the person to name the run, the first hire\'s brief names it');
  } finally { v.dispose(); }
});

test('28hb-137: hires of a turn the engine started, with no message of the person between, are listed with the team before them', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, said('resume 2b'));
    await post(v, card('ines', 'pm', 'done'));
    await act(async () => { v.port.post({ type: 'promptEnd', stopReason: 'end_turn' }); v.port.post({ type: 'promptStart' }); }); // a report's turn
    await post(v, card('vera', 'architect', 'done'));
    assert.deepEqual(v.$$('.hire[data-plan-id]').map(r => r.getAttribute('data-plan-id')), ['ines', 'vera'], 'the pm of his message went to the earlier runs');
    assert.equal(Boolean(v.$('.agents-earlier-run')), false, 'an earlier run was drawn for the same team');
  } finally { v.dispose(); }
});

test('28h z17: each earlier run is one line, newest first, naming its task, its agents and its cost, and unfolds into its team; a cost nobody reported is said, not shown as zero', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, said('First task: tidy the notes'));
    await post(v, card('f1', 'dev', 'done'));
    await post(v, said('Check the jawata version and dogfood, then report in the usual way\nsecond line'));
    await post(v, card('old1', 'pm', 'done', { costUsd: 0.2 }));
    await post(v, card('old2', 'dev', 'done', { parentPlanId: 'old1', costUsd: 0.24 }));
    await post(v, said('Third task'));
    await post(v, card('new', 'dev', 'running'));
    assert.deepEqual(v.$$('.hire[data-plan-id]').map(r => r.getAttribute('data-plan-id')), ['new'], 'only the latest team is listed');
    const lines = v.$$('.agents-earlier-run > summary').map(e => e.textContent);
    // 28h-bugfixes H25 (e): titled with the task of the hire the turn started, not with the person's message
    assert.deepEqual(lines, [
      'task of old1 · 2 agents · $0.44',
      'task of f1 · 1 agent · cost not reported',
    ], 'newest first, the task of the hire the turn started, the number of agents, the summed cost');
    await v.click(v.$$('.agents-earlier-run > summary')[0]);
    await v.settle(() => v.$$('.agents-earlier-run')[0].querySelector('.hire[data-plan-id]'));
    const run = v.$$('.agents-earlier-run')[0];
    assert.deepEqual([...run.querySelectorAll('.hire[data-plan-id]')].map(r => r.getAttribute('data-plan-id')), ['old1', 'old2'], 'opened, a run holds its team');
    assert.equal(run.querySelector('.hire[data-plan-id="old2"]').getAttribute('data-depth'), '3', 'the agents of the run are indented as a team');
    assert.equal(v.$$('.hire[data-plan-id]').length, 3, 'the other earlier run stays folded');
  } finally { v.dispose(); }
});

test('28h-bugfixes H25 (e): a run whose started hire came with no task is titled with the message it answered', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, said('Resume 2a'));
    await post(v, card('untasked', 'pm', 'done', { task: '' }));
    await post(v, said('later'));
    await post(v, card('now', 'dev', 'running'));
    assert.equal(v.$('.agents-earlier-run > summary')?.textContent, 'Resume 2a · 1 agent · cost not reported', 'CONTROL: no task, and the message did not name the run');
  } finally { v.dispose(); }
});

test('28h-bugfixes H25 (e), his screenshot of 2026-12-06: runs that continue an agent are titled by the few words their hirer gave, not by the shared opening of the brief', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const brief = "You continue Emil 2's run (same seat, your session is his). Vera 2's report reached main because you had ended: ";
    await post(v, said('go on'));
    await post(v, card('c1', 'pm', 'done', { task: brief + 'slice A is done', workingOn: 'Accept C26-16 with its gap stated, then 28hb-16' }));
    await post(v, said('go on'));
    await post(v, card('c2', 'pm', 'done', { task: brief + 'K4 is read', workingOn: 'Close K4 row by row' }));
    await post(v, said('later'));
    await post(v, card('now', 'dev', 'running'));
    assert.deepEqual(earlierTasks(v), ['Close K4 row by row', 'Accept C26-16 with its gap stated, then 28hb-16'],
      'each continued run reads as what its hirer said it does');
  } finally { v.dispose(); }
});

/** Posts `n` earlier runs, each a message 'run N' and one finished agent, then the latest run, which still works. */
async function earlierRuns(v, n) {
  for (let i = 1; i <= n; i++) {
    await post(v, said(`run ${i}`));
    await post(v, card(`r${i}`, 'dev', 'done'));
  }
  await post(v, said('latest'));
  await post(v, card('latest', 'dev', 'running'));
}
const earlierTasks = (v) => v.$$('.agents-earlier-run > summary').map(e => e.textContent.split(' · ')[0]);

test('eleventhEarlierRunAppearsOnlyAfterMore', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await earlierRuns(v, 11);
    assert.equal(v.$$('.agents-earlier-run').length, 10, 'ten runs are listed');
    assert.ok(!earlierTasks(v).includes('task of r1'), 'run 1 is absent');
    assert.deepEqual(earlierTasks(v), ['task of r11', 'task of r10', 'task of r9', 'task of r8', 'task of r7', 'task of r6', 'task of r5', 'task of r4', 'task of r3', 'task of r2'], 'the newest ten, newest first; run 1 is not listed');
    const more = v.$('.agents-earlier-more');
    assert.ok(more, 'a button asks for the rest');
    assert.equal(more.textContent, 'more...');
    await v.click(more);
    await v.settle(() => v.$$('.agents-earlier-run').length === 11);
    assert.equal(v.$$('.agents-earlier-run').length, 11, 'all runs are listed');
    assert.equal(earlierTasks(v).at(-1), 'task of r1', 'run 1 is last');
    assert.ok(!v.$('.agents-earlier-more'), 'the button is gone');
  } finally { v.dispose(); }
});

test('28h z36: with exactly ten earlier runs every one is listed and no more... button is drawn', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await earlierRuns(v, 10);
    assert.equal(v.$$('.agents-earlier-run').length, 10);
    assert.ok(!v.$('.agents-earlier-more'), 'CONTROL: a button was drawn with nothing to show');
  } finally { v.dispose(); }
});

// 28h z42, his words 2026-11-22: "a rejected hire. They should be tracked as attempted in the stats but go off the live card."
test('28h z42: a hire the engine refused leaves the live tree and is counted as a hire that never started, which opens to say why', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'running'));
    await post(v, card('qa', 'test-manager', 'refused', { refusal: 'only the pm that opened a plan can hire the test-manager' }));
    const inTree = () => v.$$('.agents-hires .hire[data-plan-id]').map(r => r.getAttribute('data-plan-id'));
    assert.deepEqual(inTree(), ['pm'], 'THE CLAIM: the refused hire is still a row of the live tree');
    assert.equal(v.$('.agents-hires-title').textContent, 'Hires (1)');
    assert.match(v.$('.agents-title').textContent, /agents? working · 1 never started$/, 'it counts as an attempt and not as a finished agent: ' + v.$('.agents-title').textContent);
    assert.equal(v.$('details.agents-attempts > summary').textContent, '1 hire never started');
    assert.equal(v.$('details.agents-attempts').open, false, 'folded until asked for');
    await v.click(v.$('details.agents-attempts > summary'));
    await v.settle(() => v.$('details.agents-attempts .hire[data-plan-id]'));
    assert.match(v.$('details.agents-attempts .hire[data-plan-id="qa"] .hire-refusal').textContent, /only the pm that opened a plan/, 'the person still reads why, in the engine\'s words');
  } finally { v.dispose(); }
});

// 28h-bugfixes 1b H6, his words 2026-12-03: *"These are in for about 7 releases and 10 restarts."* A refusal of an earlier turn is no part of this run's count.
test('28h-bugfixes 1b H6: a hire refused in an earlier turn is not counted in this run\'s never started; it is said once, apart, as an earlier one', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('old-refused', 'test-manager', 'refused', { refusal: 'main does not hire test-manager; its hirer is pm' }));
    await act(async () => { v.port.post({ type: 'promptStart' }); }); // a later turn
    await post(v, card('pm', 'pm', 'running'));
    await post(v, card('now-refused', 'test-manager', 'refused', { refusal: "seat 'test-manager' has no brain stored" }));
    assert.match(v.$('.agents-title').textContent, /agents? working · 1 never started$/, 'THE CLAIM: the earlier turn\'s refusal is counted too: ' + v.$('.agents-title').textContent);
    assert.equal(v.$('details.agents-attempts > summary').textContent, '1 hire never started');
    await v.click(v.$('details.agents-attempts > summary'));
    await v.settle(() => v.$('details.agents-attempts .hire[data-plan-id]'));
    assert.deepEqual(v.$$('details.agents-attempts .hire[data-plan-id]').map(r => r.getAttribute('data-plan-id')), ['now-refused'], 'only this run\'s refusal is listed');
    assert.equal(v.$('.agents-earlier details.agents-earlier-attempts > summary')?.textContent.trim(), '1 earlier hire never started', 'the earlier refusal is neither counted nor lost, and it sits under Earlier');
    await v.click(v.$('details.agents-earlier-attempts > summary'));
    await v.settle(() => v.$('details.agents-earlier-attempts .hire[data-plan-id]'));
    assert.deepEqual(v.$$('details.agents-earlier-attempts .hire[data-plan-id]').map(r => r.getAttribute('data-plan-id')), ['old-refused'], 'C1b U6: opened, the earlier refusal is listed with its reason');
  } finally { v.dispose(); }
});

test('28h z186, z178: a hire that never started offers no calls and no run time, and the cut "Now:" line holds its whole text in the mouseover', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const line = 'Reading every view of the studio, one after another, and writing down what each one is for';
    await post(v, card('pm', 'pm', 'running', { step: line }));
    await post(v, card('qa', 'test-manager', 'refused', { refusal: 'no' }));
    await v.click(v.$('details.agents-attempts > summary'));
    await v.settle(() => v.$('details.agents-attempts .hire[data-plan-id]'));
    const refused = v.$('details.agents-attempts .hire[data-plan-id="qa"]');
    assert.ok(!refused.querySelector('button.hire-fold'), 'there are no calls to unfold');
    assert.ok(!refused.querySelector('.hire-time'), 'it never ran');
    const running = v.$('.agents-hires .hire[data-plan-id="pm"]');
    assert.ok(running.querySelector('.hire-step').getAttribute('title').startsWith(line), 'Now:');
  } finally { v.dispose(); }
});

test('28h z42: a turn whose only hire was refused is no new team: the team that ran before it stays the one shown', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('pm', 'pm', 'done'));
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    await post(v, card('qa', 'test-manager', 'refused', { refusal: 'no' }));
    assert.deepEqual(v.$$('.agents-done .hire[data-plan-id]').map(r => r.getAttribute('data-plan-id')), ['pm'], 'the refused hire took the place of the team that ran (28h-bugfixes C2 (a): an ended pm stands in Done (this run), not in Hires)');
    assert.equal(v.$$('.agents-earlier-run').length, 0, 'a refused hire is no earlier run either');
  } finally { v.dispose(); }
});

test('28h z130: Stop says what it ends before it is pressed, naming the agents working under the one stopped', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('lead', 'chief-engineer', 'running', { name: 'Noor' }));
    await post(v, card('dev', 'developer', 'running', { parentPlanId: 'lead', name: 'Rafael' }));
    await post(v, card('gone', 'developer', 'done', { parentPlanId: 'lead', name: 'Ines' }));
    const stop = id => v.$(`.hire[data-plan-id="${id}"] .hire-stop`)?.getAttribute('title');
    assert.equal(stop('lead'), 'Ends Noor and the 1 agent working under it. Agents outside it go on. Click once to arm it, a second time to stop.');
    assert.equal(stop('dev'), 'Ends Rafael. The other agents go on.', 'CONTROL: an agent with nothing under it claims to end more');
  } finally { v.dispose(); }
});

// 28h z42, his words 2026-11-22: "As well ones without a name. [...] They should be tracked as attempted in the stats but go off the live card."
// An engine that names its hires leaves one unnamed only when no plan was opened for it; an older engine names none.
test('28h z42: a working card the engine never named leaves the live tree once a later hire has a name, and counts as one that never started', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const inTree = () => v.$$('.agents-hires .hire[data-plan-id]').map(r => r.getAttribute('data-plan-id'));
    await post(v, card('stale', 'pm', 'running'));
    assert.deepEqual(inTree(), ['stale'], 'CONTROL: with no hire named, the engine may be one that names none');
    await post(v, card('named', 'pm', 'running', { name: 'Noor' }));
    assert.deepEqual(inTree(), ['named'], 'THE CLAIM: the card with no name is still a row of the live tree');
    assert.match(v.$('.agents-title').textContent, /1 never started$/, v.$('.agents-title').textContent);
    await v.click(v.$('details.agents-attempts > summary'));
    await v.settle(() => v.$('details.agents-attempts .hire[data-plan-id="stale"]'));
    const gone = v.$('details.agents-attempts .hire[data-plan-id="stale"]');
    assert.equal(gone.querySelector('.hire-state').textContent, 'never named');
    assert.ok(!gone.querySelector('.hire-stop') && !gone.querySelector('.hire-time') && !gone.querySelector('button.hire-fold'), 'it offers no Stop, no clock and no calls');
    await post(v, card('late', 'developer', 'running'));
    assert.deepEqual(inTree(), ['named', 'late'], 'CONTROL: a hire that has only just been asked for is shown');
    await post(v, card('stale', 'pm', 'running', { name: 'Ines' }));
    assert.ok(inTree().includes('stale'), 'once the engine names it, it is a hire like any other');
  } finally { v.dispose(); }
});

// 28hb-233: the title's finished figure counts the ended hires of the latest team, the same set Hires and Done show.
const finishedOf = (v) => v.$('.agents-title').textContent.match(/· (\d+) finished/)?.[1];
const planIdsIn = (v, section) => v.$$(`${section} .hire[data-plan-id]`).map(r => r.getAttribute('data-plan-id'));
/** Opens every folded line of the Done section, so the cards it holds are in the page. */
async function openDoneLines(v) {
  for (const line of v.$$('.agents-done-lead')) { await v.click(line.querySelector('summary')); }
}

test('(1) 28hb-233: the title counts only the ended hires of the latest team, not the seven of an earlier run', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, said('run 1'));
    for (let i = 1; i <= 7; i++) { await post(v, card(`r${i}`, 'dev', 'done')); }
    await post(v, said('latest'));
    await post(v, card('pm', 'pm', 'running'));
    await post(v, card('d1', 'dev', 'done', { parentPlanId: 'pm' }));
    await post(v, card('d2', 'dev', 'done', { parentPlanId: 'pm' }));
    assert.equal(finishedOf(v), '2', `THE CLAIM: the title counts the earlier run's ended hires: ${v.$('.agents-title').textContent}`);
  } finally { v.dispose(); }
});

test('(2) 28hb-233: the title finished figure equals the ended hires shown in Hires plus the hires in Done', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, said('run 1'));
    await post(v, card('r1', 'dev', 'done'));
    await post(v, said('latest'));
    await post(v, card('pm', 'pm', 'running'));
    await post(v, card('d1', 'dev', 'done', { parentPlanId: 'pm' }));
    await post(v, card('d2', 'dev', 'done', { parentPlanId: 'pm' }));
    await post(v, card('pm2', 'pm', 'done'));
    await post(v, card('d3', 'dev', 'done', { parentPlanId: 'pm2' }));
    await openDoneLines(v);
    const endedInHires = planIdsIn(v, '.agents-hires').filter(id => id !== 'pm').length;
    const inDone = planIdsIn(v, '.agents-done').length;
    assert.equal(finishedOf(v), String(endedInHires + inDone),
      `THE CLAIM: the title's finished figure is not the count Hires and Done show: ${v.$('.agents-title').textContent}`);
  } finally { v.dispose(); }
});

test('(3) 28hb-233: a failed hire of an ended lead is counted once: the lead and the failed hire both finished, and Done shows each once', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, said('run 1'));
    await post(v, card('r1', 'dev', 'done'));
    await post(v, said('latest'));
    await post(v, card('pm', 'pm', 'done'));
    await post(v, card('fd', 'dev', 'failed', { parentPlanId: 'pm' }));
    assert.equal(finishedOf(v), '2', `THE CLAIM: the failed hire of an ended lead is not counted once: ${v.$('.agents-title').textContent}`);
    await openDoneLines(v);
    assert.deepEqual(planIdsIn(v, '.agents-done').sort(), ['fd', 'pm'], 'CONTROL: Done shows the ended lead and its failed hire, each once');
  } finally { v.dispose(); }
});

test('8b: a re-render that changes no hire does not derive the Agent Control rows again; a changed hire does', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('dev', 'dev', 'done'));
    const before = rowsDerivedCount();
    await act(async () => { v.$('.hire[data-plan-id="dev"] .hire-fold').click(); });
    assert.equal(rowsDerivedCount(), before, '8b: a fold click that changes no hire derived the rows again');
    await post(v, card('dev', 'dev', 'failed'));
    assert.ok(rowsDerivedCount() >= before + 1, '8b: a changed hire did not derive the rows again');
    assert.match(v.$('.hire[data-plan-id="dev"] .hire-state').textContent, /failed/, '8b: the row does not show the new state');
  } finally { v.dispose(); }
});
