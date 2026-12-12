// A proposal on R7 (two proposals as permission requests with a diff, answered yes and then no; real Claude, hooks off): the page shows the
// diff with Accept and Reject, and each answer reaches the agent.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

const answersSent = (v) => v.host.traffic.filter(t => t.direction === 'send' && t.message.result?.outcome).map(t => t.message.result.outcome.optionId);

test('R7: a proposal shows as a diff with Accept and Reject; Accept and Reject each reach the agent, and the next proposal then shows', async () => {
  const v = await viewOn('R7', { answering: false });
  try {
    await v.connect();
    await v.settle();
    await v.type('go');
    await v.key('Enter');
    await v.settle(() => v.$('.proposal'));
    assert.equal(v.$$('.proposal').length, 1);
    assert.equal(v.$('.proposal-title').textContent, 'Write a.txt');
    assert.equal(v.$('.proposal .tc-diff-path').textContent, '/workspace/a.txt');
    assert.equal(v.$('.proposal .tc-diff .add').textContent.trim(), '+ one');
    assert.deepEqual(v.$$('.proposal-choice').map(e => e.textContent), ['Accept', 'Reject'], 'the two answers, and not the blanket one the agent also offered');
    for (const e of v.$$('.proposal-choice')) { assert.ok(e.getAttribute('title').length > 20, 'a mouseover says what it does'); }
    assert.deepEqual(answersSent(v), [], 'nothing is answered yet');

    await v.click(v.$('.proposal-choice.accept'));
    await v.settle(() => v.$('.proposal-title')?.textContent === 'Write b.txt');
    assert.deepEqual(answersSent(v), ['allow-once']);
    assert.equal(v.$('.proposal .tc-diff .add').textContent.trim(), '+ two');

    await v.click(v.$('.proposal-choice.reject'));
    await v.settle(() => !v.$('.proposal') && !v.$('.send-stop-btn.stop'));
    assert.deepEqual(answersSent(v), ['allow-once', 'reject']);
    assert.ok(!v.$('.proposal'));
  } finally { v.dispose(); }
});

const proposalRequest = (over = {}) => ({
  type: 'permissionRequest', requestId: 'proposal-1', title: 'Write a.txt', diffs: [{ path: '/w/a.txt', oldText: null, newText: 'one\n' }],
  options: [{ optionId: 'allow-once', name: 'Yes', kind: 'allow_once' }, { optionId: 'reject', name: 'No', kind: 'reject_once' }], ...over,
});

test('a proposal that names its seat shows "Proposed by <seat>" before the title, and the title stays the proposal\'s title', async () => {
  const v = await viewOn('R7', { answering: false });
  try {
    await v.connect();
    await v.settle();
    await act(async () => { v.port.post(proposalRequest({ seat: 'developer' })); });
    await v.settle(() => v.$('.proposal'));
    assert.equal(v.$$('.proposal-seat').length, 1);
    assert.equal(v.$('.proposal-seat').textContent, 'Proposed by developer');
    assert.equal(v.$('.proposal-seat').getAttribute('title'), 'The role of the agent that proposes this change; it waits for your answer');
    assert.equal(v.$('.proposal').firstElementChild, v.$('.proposal-seat'), 'the seat is placed before the title');
    assert.equal(v.$('.proposal-title').textContent, 'Write a.txt');
  } finally { v.dispose(); }
});

test('a proposal without a seat shows no proposal-seat element', async () => {
  const v = await viewOn('R7', { answering: false });
  try {
    await v.connect();
    await v.settle();
    await act(async () => { v.port.post(proposalRequest()); });
    await v.settle(() => v.$('.proposal'));
    assert.equal(v.$$('.proposal-seat').length, 0);
    assert.equal(v.$('.proposal-title').textContent, 'Write a.txt');
  } finally { v.dispose(); }
});

test('a request with no diff draws its title with Accept and Reject and no diff', async () => {
  const v = await viewOn('R7', { answering: false });
  try {
    await v.connect();
    await v.settle();
    await act(async () => { v.port.post(proposalRequest({ diffs: [] })); });
    await v.settle(() => v.$('.proposal'));
    assert.equal(v.$('.proposal-title').textContent, 'Write a.txt');
    assert.deepEqual(v.$$('.proposal-choice').map(e => e.textContent), ['Accept', 'Reject']);
    assert.equal(v.$$('.proposal .tc-diff').length, 0, 'no diff is drawn');
  } finally { v.dispose(); }
});
