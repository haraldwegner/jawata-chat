// The view renders what the core tells it, with no editor running: the recorded sessions on the in-memory host, in a DOM. Here, what the
// conversation shows. The input field is in render-input.test.mjs, the empty state, the banner and the controls in render-chrome.test.mjs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { act, closeDom, mountChatView, viewOn, sessionFile } from './dom.mjs';

after(closeDom);

const lines = (name) => readFileSync(sessionFile(name), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const notifications = (name, kind) => lines(name).filter(l => l.dir === 'recv' && l.msg.method === 'session/update' && l.msg.params.update.sessionUpdate === kind).map(l => l.msg.params.update);
const turnEnded = (v) => v.$('.turn .message.assistant') && !v.$('.send-stop-btn.stop');

test('R1: a connected chat shows the agent, a prompt typed and sent shows once, and the streamed answer follows', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle(() => v.$('.session-banner.visible'));
    assert.ok(v.$('.session-banner').classList.contains('visible'));
    assert.equal(v.$('.session-banner .agent').textContent, 'Claude Agent');
    assert.ok(!v.$('.empty-state'));
    await v.type('hello there');
    await v.click(v.$('.send-stop-btn.send'));
    await v.settle(() => turnEnded(v));
    assert.deepEqual(v.$$('.message.user').map(e => e.textContent), ['hello there']);
    const sent = notifications('R1', 'agent_message_chunk').map(u => u.content.text).join('');
    assert.equal(v.$('.turn .message.assistant').textContent.trim(), sent.trim(), 'the answer text is the agent\'s');
    assert.equal(v.$('textarea').value, '');
    assert.ok(v.$('.send-stop-btn.send'), 'back to Send once the turn ends');
  } finally { v.dispose(); }
});

test('a one-word answer is one text node on one line: it is not split', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    await v.type('ping');
    await v.key('Enter');
    await v.settle(() => turnEnded(v));
    const answer = v.$('.turn .message.assistant');
    const word = notifications('R1', 'agent_message_chunk').map(u => u.content.text).join('').trim();
    assert.ok(word.length > 0 && !/\s/.test(word), 'R1\'s answer is one word: ' + word);
    assert.equal(answer.textContent.trim(), word);
    assert.equal(answer.querySelectorAll('br, wbr').length, 0);
    assert.doesNotMatch(window.getComputedStyle(answer).wordBreak, /break-all/);
  } finally { v.dispose(); }
});

test('28h D57 (i), R2: the chat shows the answer and no tool call', async () => {
  const v = await viewOn('R2');
  try {
    await v.connect();
    await v.settle();
    await v.type('go');
    await v.key('Enter');
    await v.settle(() => turnEnded(v));
    assert.ok(v.$('.turn .message.assistant'), 'the answer');
    assert.equal(v.$$('.tool-call-inline').length + v.$$('.turn-tools').length, 0, 'no call rows');
  } finally { v.dispose(); }
});

test('28h D57 (i), R2: Agent Control lists each of the principal\'s calls below it, with the agent\'s title and the outcome, and the count', async () => {
  const v = await viewOn('R2', { role: 'agents' });
  try {
    await v.connect();
    await v.settle();
    await act(async () => { await v.chat.sendPrompt('go'); });
    await v.settle(() => v.$$('.principal-calls .tool-call-inline .tc-icon.completed').length > 0);
    const calls = notifications('R2', 'tool_call');
    assert.ok(calls.length > 0);
    // the title of each call as the agent last gave it: its own, or a later update's
    const lastTitle = new Map(calls.map(c => [c.toolCallId, c.title]));
    for (const u of notifications('R2', 'tool_call_update')) { if (u.title) { lastTitle.set(u.toolCallId, u.title); } }
    const titles = v.$$('.tool-call-inline .tc-title').map(e => e.textContent);
    assert.deepEqual(titles, calls.map(c => lastTitle.get(c.toolCallId)), 'one line per call, with the agent\'s title');
    assert.ok(titles.every(t => t.length > 0 && t !== 'Tool Call'), 'not the placeholder');
    assert.ok(v.$('.tool-call-inline .tc-icon.completed') || v.$('.tool-call-inline .tc-icon.failed'), 'the outcome shows');
    assert.ok(['completed', 'failed', 'running', 'waiting to start'].includes(v.$('.tc-icon').getAttribute('title')), 'a call says its state');
    assert.match(v.$('.principal-calls-title').textContent, /\d+ tool calls?/);
  } finally { v.dispose(); }
});

test('a prompt sent by the core\'s command shows in the chat as well (the view draws it from the stream)', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    await act(async () => { await v.chat.sendPrompt('from a command'); });
    await v.settle();
    assert.deepEqual(v.$$('.message.user').map(e => e.textContent), ['from a command']);
  } finally { v.dispose(); }
});

test('R6: a loaded session shows its history, the overlay covers the replay, and the person\'s earlier messages are there', async () => {
  const v = await viewOn('R6');
  try {
    await v.sessions.listSessions('agent');
    const sessionId = lines('R6').find(l => l.msg.method === 'session/load').msg.params.sessionId;
    await act(async () => { await v.sessions.loadSession('agent', sessionId); });
    await v.settle(() => !v.$('.load-overlay.visible'));
    assert.ok(!v.$('.load-overlay').classList.contains('visible'));
    const userChunks = notifications('R6', 'user_message_chunk').map(u => u.content.text).join('');
    assert.ok(userChunks.length > 0);
    assert.equal(v.$$('.message.user').map(e => e.textContent).join(''), userChunks);
    assert.ok(v.$$('.turn .message.assistant').length > 0);
  } finally { v.dispose(); }
});

test('an error the core reports shows as an error message', async () => {
  const v = await viewOn('R1');
  try {
    await act(async () => { v.port.post({ type: 'error', message: 'No active session. Create a session first.' }); });
    assert.equal(v.$('.message.error').textContent, 'No active session. Create a session first.');
  } finally { v.dispose(); }
});

test('a view that mounts after the conversation began is given the snapshot on ready and shows it', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    await v.type('first');
    await v.key('Enter');
    await v.settle(() => turnEnded(v));
    const second = document.createElement('div');
    document.body.appendChild(second);
    let late;
    await act(async () => { late = mountChatView(second, v.port.page); });
    await v.settle();
    assert.deepEqual([...second.querySelectorAll('.message.user')].map(e => e.textContent), ['first']);
    assert.ok(second.querySelector('.turn .message.assistant'));
    act(() => late.dispose());
    second.remove();
  } finally { v.dispose(); }
});

test('the answer\'s markdown is rendered once the turn ends, and sanitised: a script or an event handler in it does not reach the page', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    const id = v.sessions.getActiveSessionId();
    const chunk = (text) => v.port.post({ type: 'sessionUpdate', sessionId: id, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } });
    await act(async () => {
      v.port.post({ type: 'promptStart' });
      chunk('**bold** <img src=x onerror="window.pwned=1"><script>window.pwned=2</script>');
    });
    assert.equal(v.$('.turn .message.assistant').classList.contains('md-rendered'), false, 'plain while it streams');
    await act(async () => { v.port.post({ type: 'promptEnd', stopReason: 'end_turn' }); });
    const answer = v.$('.turn .message.assistant');
    assert.ok(answer.classList.contains('md-rendered'));
    assert.equal(answer.querySelector('strong').textContent, 'bold');
    assert.equal(answer.querySelector('script'), null);
    assert.equal(answer.querySelector('img')?.getAttribute('onerror') ?? null, null);
    assert.equal(window.pwned, undefined);
  } finally { v.dispose(); }
});

test('R9: thinking shows as a folded line once the turn ends', async () => {
  const v = await viewOn('R9');
  try {
    await v.connect();
    await v.settle();
    await v.type('think');
    await v.key('Enter');
    await v.settle(() => turnEnded(v));
    const thought = v.$('.thought-block');
    assert.ok(thought, 'a thought block');
    assert.equal(thought.open, false);
    assert.equal(thought.querySelector('summary .thought-label').textContent, 'Thought');
    assert.equal(thought.querySelector('summary .thought-gist').textContent, thought.querySelector('.thought-content').textContent.trim().split('\n')[0], 'the folded line shows the summary the agent sent');
    assert.equal(v.$$('.thought-indicator').length, 0);
    assert.ok(thought.querySelector('.thought-content').textContent.length > 0);
  } finally { v.dispose(); }
});

test('R10: a plan shows its entries', async () => {
  const v = await viewOn('R10');
  try {
    await v.connect();
    await v.settle();
    await v.type('plan');
    await v.key('Enter');
    await v.settle(() => v.$('.plan') && !v.$('.send-stop-btn.stop'));
    const planned = notifications('R10', 'plan').at(-1).entries;
    assert.ok(v.$('.plan .plan-title'));
    assert.equal(v.$$('.plan').length, 1, 'one plan, the current one, not one per update');
    assert.equal(v.$('.plan').querySelectorAll('.plan-entry').length, planned.length);
    assert.deepEqual(v.$$('.plan .plan-entry.completed').length, planned.filter(e => e.status === 'completed').length, 'it shows the latest statuses');
    assert.ok(!v.$('.messages').contains(v.$('.plan')), 'it is kept on screen above the conversation, not scrolled away with it');
  } finally { v.dispose(); }
});
