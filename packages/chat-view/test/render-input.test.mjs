// The input field of the chat view on the recorded sessions: commands, attached files, the draft, and what it does while a turn runs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { act, closeDom, mountChatView, viewOn, sessionFile } from './dom.mjs';

after(closeDom);

const lines = (name) => readFileSync(sessionFile(name), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const notifications = (name, kind) => lines(name).filter(l => l.dir === 'recv' && l.msg.method === 'session/update' && l.msg.params.update.sessionUpdate === kind).map(l => l.msg.params.update);
const turnEnded = (v) => v.$('.turn .message.assistant') && !v.$('.send-stop-btn.stop');

test('R3: typing / lists the agent\'s commands with their purpose; a command added to the list appears with no change to the chat', async () => {
  const v = await viewOn('R3');
  try {
    await v.connect();
    await v.settle();
    // R3's agent lists its commands during the first turn
    await v.type('go');
    await v.key('Enter');
    await v.settle(() => v.$('textarea').placeholder.includes('/') && !v.$('.send-stop-btn.stop'));
    const sent = notifications('R3', 'available_commands_update').at(-1).availableCommands;
    assert.ok(sent.length > 3);
    assert.equal(v.$('textarea').placeholder, 'Type a message or / for commands...');
    await v.type('/');
    const shown = v.$$('.slash-popup-item');
    assert.equal(shown.length, sent.length, 'every command is listed');
    const first = sent[0];
    assert.ok(shown.some(e => e.querySelector('.cmd-name').textContent === '/' + first.name && e.querySelector('.cmd-desc').textContent === first.description));
    const prefix = first.name.slice(0, 2).toLowerCase();
    await v.type('/' + prefix);
    assert.ok(v.$$('.slash-popup-item').every(e => e.querySelector('.cmd-name').textContent.toLowerCase().startsWith('/' + prefix)), 'the list narrows as the name is typed');
    v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update: { sessionUpdate: 'available_commands_update', availableCommands: [...sent, { name: 'zzextra', description: 'added by the test' }] } });
    await v.type('/zz');
    assert.deepEqual(v.$$('.slash-popup-item .cmd-name').map(e => e.textContent), ['/zzextra']);
  } finally { v.dispose(); }
});

test('while a turn runs the field stays open for the next message and Stop asks the core to cancel', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    assert.ok(!v.$('textarea').disabled, 'a message can be typed while the agent works');
    assert.equal(v.$('.send-stop-btn.send').textContent, 'Queue');
    await v.click(v.$('.send-stop-btn.stop'));
    await v.settle();
    assert.equal(v.host.traffic.filter(t => t.direction === 'send' && t.message.method === 'session/cancel').length, 1);
  } finally { v.dispose(); }
});

test('an attached file shows as a chip, and goes with the next prompt as a reference', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    await act(async () => { v.chat.attachFile('/w/notes.txt'); });
    assert.equal(v.$('.attachment-chip .chip-name').textContent, 'notes.txt');
    await v.type('look');
    await v.key('Enter');
    await v.settle(() => turnEnded(v));
    assert.equal(v.$$('.message.user')[0].firstChild.textContent, 'look', 'the words are the person\'s own: no file text is written into them');
    assert.deepEqual(v.$$('.message.user .user-files .chip-name').map(e => e.textContent), ['notes.txt'], 'the file shows by name');
    const sent = v.host.traffic.filter(x => x.direction === 'send' && x.message.method === 'session/prompt').map(x => x.message.params.prompt)[0];
    assert.equal(sent[1].type, 'resource_link', 'and the agent is sent it as a link');
    assert.ok(!v.$('.attachments'), 'the chip leaves the input with the prompt');
  } finally { v.dispose(); }
});

test('an attached file can be taken out again, and only the one chosen', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    await act(async () => { v.chat.attachFile('/w/a.txt'); v.chat.attachFile('/w/b.txt'); });
    assert.deepEqual(v.$$('.attachment-chip .chip-name').map(e => e.textContent), ['a.txt', 'b.txt']);
    assert.equal(v.$('.attachment-chip').getAttribute('title'), '/w/a.txt', 'the path is the mouseover');
    await v.click(v.$('.attachment-chip .chip-remove'));
    await v.settle();
    assert.deepEqual(v.$$('.attachment-chip .chip-name').map(e => e.textContent), ['b.txt']);
  } finally { v.dispose(); }
});

test('the text field is as tall as its text, up to a limit, and there is nothing to drag', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    const height = (scrollHeight) => {
      Object.defineProperty(window.HTMLTextAreaElement.prototype, 'scrollHeight', { configurable: true, get: () => scrollHeight });
    };
    height(80);
    await v.type('a\nb\nc');
    assert.equal(v.$('textarea').style.height, '80px');
    height(5000);
    await v.type('a very long text');
    assert.equal(v.$('textarea').style.height, '240px', 'it stops growing at the limit');
    delete window.HTMLTextAreaElement.prototype.scrollHeight;
  } finally { v.dispose(); }
});

test('a typed draft is kept by the core, and is in the field again after the page reloads; once sent it is gone', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    await v.type('half a thought');
    await v.settle(() => v.chat.snapshot().draft === 'half a thought');
    assert.equal(v.chat.snapshot().draft, 'half a thought', 'the core holds it');
    // the page reloads: a new page on the same core is given the state and the snapshot
    const second = document.createElement('div');
    document.body.appendChild(second);
    let late;
    await act(async () => { late = mountChatView(second, v.port.page); });
    await v.settle();
    assert.equal(second.querySelector('textarea').value, 'half a thought', 'the reloaded page has the draft back');
    act(() => late.dispose());
    second.remove();
    await v.key('Enter');
    await v.settle(() => v.chat.snapshot().draft === '');
    assert.equal(v.chat.snapshot().draft, '', 'sent, it is not a draft any more');
  } finally { v.dispose(); }
});

test('a new conversation or a clear empties the field; reloading or opening the chat in another place leaves it', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    await v.type('half a thought');
    await v.settle(() => v.chat.snapshot().draft === 'half a thought');
    // the same chat shown by a second page (another place): the field there has the text too
    const second = document.createElement('div');
    document.body.appendChild(second);
    let other;
    await act(async () => { other = mountChatView(second, v.port.page); });
    await v.settle();
    assert.equal(second.querySelector('textarea').value, 'half a thought');
    act(() => other.dispose());
    second.remove();
    assert.equal(v.$('textarea').value, 'half a thought', 'the first page keeps its text while another is opened');
    await act(async () => { v.chat.clearChat(); });
    await v.settle(() => v.chat.snapshot().draft === '');
    assert.equal(v.$('textarea').value, '', 'a cleared chat leaves no draft in the field');
    await v.type('after the clear');
    await v.settle(() => v.chat.snapshot().draft === 'after the clear');
    assert.equal(v.chat.snapshot().draft, 'after the clear', 'typing goes on being kept after a clear');
  } finally { v.dispose(); }
});
