// 28hb-227 (chat half): an observer is a check on the agent it observes, drawn under that agent's row as `check on <its name>`; an observer
// whose agent is not shown is drawn alone as `observer check`; the chat never adds a number to a name.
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

test('an observer with no name of its own is drawn under its agent as `check on <the agent\'s name>`, and shows no name of its own', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('w', 'dev', 'running', { name: 'Alma' }));
    await post(v, card('o', 'observer', 'running', { parentPlanId: 'w', task: 'checks the steps of Alma · dev' }));
    const count = v.$('.hire[data-plan-id="w"] .hire-observers > summary');
    assert.ok(count, 'the agent shows its checks');
    await v.click(count);
    const lines = v.$$('.hire[data-plan-id="w"] .hire-observers .hire-observer').map(l => l.textContent);
    assert.equal(lines.length, 1, 'one check line');
    assert.ok(lines[0].startsWith('check on Alma'), `THE CLAIM: the check reads 'check on Alma', got '${lines[0]}'`);
    assert.equal(v.$('.hire[data-plan-id="o"]'), null, 'CONTROL: the observer is no row');
  } finally { v.dispose(); }
});

test('an observer whose agent is not shown is drawn alone as `observer check`, never empty and never under a blank name', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('o', 'observer', 'running', { parentPlanId: 'not-shown', task: 'checks an agent not in the panel' }));
    const alone = v.$$('.hire-observer-alone').map(l => l.textContent);
    assert.equal(alone.length, 1, 'THE CLAIM: the orphan observer is drawn alone');
    assert.ok(alone[0].startsWith('observer check'), `THE CLAIM: the line reads 'observer check', got '${alone[0]}'`);
    assert.ok(!/undefined|null|^\s*·/.test(alone[0]), 'and it carries no blank name');
  } finally { v.dispose(); }
});

test('CONTROL: an agent with no observer is drawn as before: a row, with no checks line', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('solo', 'dev', 'running', { name: 'Bea' }));
    assert.deepEqual(v.$$('.agents-hires .hire[data-plan-id]').map(r => r.getAttribute('data-plan-id')), ['solo']);
    assert.equal(v.$('.hire[data-plan-id="solo"] .hire-observers'), null, 'no check count on the card');
    assert.equal(v.$$('.hire-observer-alone').length, 0, 'and no alone line');
  } finally { v.dispose(); }
});

test('CONTROL: a name is shown as the engine sent it: Alma is Alma, and two hires of one name get no numbers from the chat', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('a1', 'dev', 'running', { name: 'Alma' }));
    await post(v, card('a2', 'qa', 'running', { name: 'Alma' })); // another seat: one agent per seat and name, so this is a second row
    const names = v.$$('.hire[data-plan-id] .hire-name').map(n => n.textContent);
    assert.deepEqual(names, ['Alma', 'Alma'], 'the name is shown as sent, with no number added');
  } finally { v.dispose(); }
});

// 8g / 8f-c: an ended observer check whose agent is not shown leaves the running list and is listed once under Earlier.
const earlierChecks = v => v.$$('.agents-earlier .agents-earlier-check').map(l => l.textContent);

test('8f-c (a): a working observer whose agent is not shown is drawn alone as `observer check` and is no Earlier line', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('o', 'observer', 'running', { parentPlanId: 'gone', task: 'checks the steps of Alma · dev' }));
    const alone = v.$$('.hire-observer-alone').map(l => l.textContent);
    assert.equal(alone.length, 1, 'the working observer is drawn alone');
    assert.ok(alone[0].startsWith('observer check'), `got '${alone[0]}'`);
    assert.equal(v.$$('.agents-earlier-check').length, 0, 'a working check is not an Earlier line');
  } finally { v.dispose(); }
});

test('8f-c (b): the same orphan observer ended with a cost leaves the running list and is one Earlier line `check on Alma · done · $0.03`; the Earlier block is drawn with no earlier run', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('o', 'observer', 'running', { parentPlanId: 'gone', task: 'checks the steps of Alma · dev' }));
    await post(v, card('o', 'observer', 'done', { parentPlanId: 'gone', task: 'checks the steps of Alma · dev', costUsd: 0.03 }));
    assert.equal(v.$$('.hire-observer-alone').length, 0, 'the ended observer left the running list');
    assert.deepEqual(earlierChecks(v), ['check on Alma · done · $0.03']);
    assert.equal(v.$('.agents-earlier-title')?.textContent, 'Earlier', 'the Earlier section is drawn');
  } finally { v.dispose(); }
});

test('8f-c (c1): the name of an ended orphan observer is the name of the hire of its parentPlanId that is in the state', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('r', 'dev', 'refused', { name: 'Alma' })); // a refused hire is not shown in the panel, but it is in the state
    await post(v, card('o', 'observer', 'done', { parentPlanId: 'r', task: 'checks the steps of Other · dev', costUsd: 0.03 }));
    assert.deepEqual(earlierChecks(v), ['check on Alma · done · $0.03']);
  } finally { v.dispose(); }
});

test('8f-c (c2): with no hire of its parentPlanId, the name is the words after `checks the steps of ` up to the first ` · ` of the task', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('o', 'observer', 'done', { parentPlanId: 'gone', task: 'checks the steps of Alma · dev', costUsd: 0.03 }));
    assert.deepEqual(earlierChecks(v), ['check on Alma · done · $0.03']);
  } finally { v.dispose(); }
});

test('8f-c (c3): with no hire and no task name, the name is `an agent no longer shown`, never undefined, null or blank', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('o', 'observer', 'done', { parentPlanId: 'gone', task: 'checks an agent not in the panel', costUsd: 0.03 }));
    const lines = earlierChecks(v);
    assert.deepEqual(lines, ['check on an agent no longer shown · done · $0.03']);
    assert.ok(!/undefined|null|check on\s+·/.test(lines[0]), 'no blank or missing name');
  } finally { v.dispose(); }
});

test('8f-c (d) CONTROL: an ended observer whose agent IS shown stays only as the check line in that agent\'s row, with no Earlier line', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, card('w', 'dev', 'running', { name: 'Alma' }));
    await post(v, card('o', 'observer', 'done', { parentPlanId: 'w', task: 'checks the steps of Alma · dev', costUsd: 0.03 }));
    const count = v.$('.hire[data-plan-id="w"] .hire-observers > summary');
    assert.ok(count, 'the agent shows its checks');
    await v.click(count);
    const lines = v.$$('.hire[data-plan-id="w"] .hire-observers .hire-observer').map(l => l.textContent);
    assert.equal(lines.length, 1, 'one check line under the agent');
    assert.ok(lines[0].startsWith('check on Alma'), `got '${lines[0]}'`);
    assert.equal(v.$$('.agents-earlier-check').length, 0, 'CONTROL: not also under Earlier');
  } finally { v.dispose(); }
});

test('8f-c (e): the same ended orphan observer sent twice is one Earlier line, never two', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const done = card('o', 'observer', 'done', { parentPlanId: 'gone', task: 'checks the steps of Alma · dev', costUsd: 0.03 });
    await post(v, done);
    await post(v, done);
    assert.equal(earlierChecks(v).length, 1, 'one line for one observer');
  } finally { v.dispose(); }
});
