// What stands around the conversation in the chat view: the empty state, the banner, the controls above the input and their mouseovers.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

const turnEnded = (v) => v.$('.turn .message.assistant') && !v.$('.send-stop-btn.stop');

test('with no session the empty state offers to connect and to configure, by intent', async () => {
  const v = await viewOn('R1');
  try {
    assert.ok(v.$('.empty-state'));
    assert.ok(!v.$('.session-banner').classList.contains('visible'));
    await v.click(v.$('.action-btn.secondary'));
    assert.deepEqual(v.host.asked, ['configureAgent'], 'configuring is the host\'s to do');
    await v.click(v.$('.action-btn.primary'));
    await v.settle(() => v.$('.session-banner.visible'));
    assert.ok(v.sessions.getActiveSessionId(), 'connecting is the core\'s: it connected');
    assert.deepEqual(v.host.asked, ['configureAgent'], 'and asked the host for nothing');
  } finally { v.dispose(); }
});

test('R5: above the input stand the controls and no option the agent sends', async () => {
  const v = await viewOn('R5');
  try {
    await v.connect();
    await v.settle();
    assert.equal(v.$$('.picker-wrap').length, 0, 'no option the agent sends is shown as a selector');
    assert.deepEqual(v.$$('.input-toolbar .tool-btn').map(b => b.textContent.trim()), ['+', '/', 'Side question', 'Memorize', 'New session']);
  } finally { v.dispose(); }
});

test('the blocks that no one decides with are gone: no icon, title or hint in the empty state, no header on the command list, no resize handle', async () => {
  const v = await viewOn('R3');
  try {
    assert.equal(v.$('.empty-state').querySelectorAll('.icon, .title, .subtitle, .hint').length, 0);
    assert.equal(v.$('.empty-state .sentence').textContent, 'No agent is connected.');
    await v.connect();
    await v.settle();
    await v.type('go');
    await v.key('Enter');
    await v.settle(() => v.$('textarea').placeholder.includes('/') && !v.$('.send-stop-btn.stop'));
    await v.type('/');
    assert.ok(v.$$('.slash-popup-item').length > 0);
    assert.equal(v.$$('.slash-popup-header').length, 0);
    assert.equal(v.$$('.input-resize-handle').length, 0);
  } finally { v.dispose(); }
});

test('what a control does is in its mouseover: connect, configure, send, stop, the banner, the thought, the error', async () => {
  const v = await viewOn('R2');
  try {
    const say = (el) => el.getAttribute('title');
    assert.match(say(v.$('.action-btn.primary')), /agent that is set up/);
    assert.match(say(v.$('.action-btn.primary')), /opens a session/);
    assert.match(say(v.$('.action-btn.secondary')), /where the agent is set up/);
    await v.connect();
    await v.settle();
    assert.equal(say(v.$('.send-stop-btn.send')), 'Send (Enter)');
    assert.match(say(v.$('.session-banner .dot')), /^Connected to /);
    assert.match(say(v.$('.session-banner .info')), /works in/, 'the working folder is the mouseover of the name');
    assert.equal(v.$$('.session-banner .cwd').length, 0, 'and not a line of its own');
    await v.type('go');
    await v.key('Enter');
    await v.settle(() => turnEnded(v));
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    assert.match(say(v.$('.send-stop-btn.stop')), /Stop the running answer/);
    await act(async () => { v.port.post({ type: 'error', message: 'x' }); });
    assert.match(say(v.$('.message.error')), /Sending again tries again/);
  } finally { v.dispose(); }
});

test('the thought line says what clicking it does', async () => {
  const v = await viewOn('R9');
  try {
    await v.connect();
    await v.settle();
    await v.type('think');
    await v.key('Enter');
    await v.settle(() => turnEnded(v));
    assert.match(v.$('.thought-block summary').getAttribute('title'), /reasoning/);
  } finally { v.dispose(); }
});

test('the banner offers to end the agent, by intent, and says what that does', async () => {
  const v = await viewOn('R1');
  try {
    assert.ok(!v.$('.session-banner').classList.contains('visible'), 'hidden while no session exists');
    await v.connect();
    await v.settle(() => v.$('.session-banner.visible'));
    const button = v.$('.session-banner .banner-btn:not(.history-btn)');
    assert.equal(button.textContent, 'Disconnect');
    assert.match(button.getAttribute('title'), /Ends the agent program/);
    await v.click(button);
    await v.settle(() => !v.$('.session-banner.visible'));
    assert.equal(v.sessions.getActiveSessionId(), null, 'the core ended the session');
    assert.deepEqual(v.host.asked, [], 'ending the agent is not the host\'s to decide');
  } finally { v.dispose(); }
});

test('after the agent is disconnected the last conversation is gone and the chat offers to connect again', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    await v.type('hello');
    await v.key('Enter');
    await v.settle(() => turnEnded(v));
    assert.ok(v.$$('.message.user').length > 0);
    await act(async () => { await v.sessions.disconnectAgent('agent'); });
    await v.settle();
    assert.equal(v.$$('.message.user').length, 0, 'the conversation is not left on screen');
    assert.ok(v.$('.empty-state'), 'the chat offers to connect');
    assert.ok(!v.$('.session-banner').classList.contains('visible'));
  } finally { v.dispose(); }
});
