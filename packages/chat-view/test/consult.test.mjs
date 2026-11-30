// 28h-bugfixes 1a M7, the consult's panel: the same panel as btw's, for the consult's thread, showing the agent that answers, asking
// further questions of the consultant, and sending back. `/consult` in the chat opens it and sends the conversation nothing.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';
import { intentsOf } from './agents-shared.mjs';

after(closeDom);

const tell = (v, message) => act(async () => { v.port.post(message); });

async function answered() {
  const v = await viewOn('R1', { role: 'consult' });
  await v.connect();
  await v.settle();
  const intents = await intentsOf(v);
  await tell(v, { type: 'sideAsked', thread: 'consult', text: '/consult the stream' });
  await tell(v, { type: 'consultAgent', brain: 'Cursor-Grok', model: 'grok-4.7' });
  await tell(v, { type: 'sideUpdate', thread: 'consult', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'It is not closed.' } } });
  await tell(v, { type: 'sideEnd', thread: 'consult', stopReason: 'end_turn' });
  return { v, intents };
}

test('the consult panel shows its thread and the agent that answers, and btw\'s thread is not in it', async () => {
  const { v } = await answered();
  try {
    await tell(v, { type: 'sideAsked', text: 'a btw question' });
    assert.match(v.$('.side-panel').textContent, /It is not closed\./);
    assert.match(v.$('.consult-agent').textContent, /Cursor-Grok · grok-4\.7/);
    assert.doesNotMatch(v.$('.side-panel').textContent, /a btw question/);
  } finally { v.dispose(); }
});

test('Send back says what it does and asks for it; a further question goes to the consult', async () => {
  const { v, intents } = await answered();
  try {
    const button = v.$('.consult-send-back');
    assert.match(button.getAttribute('title'), /summary.*findings.*discussion/i);
    await v.click(button);
    const field = v.$('.side-composer textarea');
    const win = field.ownerDocument.defaultView;
    await act(async () => {
      Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value').set.call(field, 'and in Bar?');
      field.dispatchEvent(new win.Event('input', { bubbles: true }));
    });
    await v.click(v.$('.side-ask-btn'));
    assert.deepEqual(intents.filter(i => i.type === 'sendBack' || i.type === 'askSide'),
      [{ type: 'sendBack' }, { type: 'askSide', thread: 'consult', text: 'and in Bar?' }]);
  } finally { v.dispose(); }
});

test('/consult in the chat opens the consult with the topic and sends the conversation nothing', async () => {
  const v = await viewOn('R1');
  try {
    await v.connect();
    await v.settle();
    const intents = await intentsOf(v);
    await v.type('/consult is the stream closed?');
    await v.key('Enter');
    await v.settle(() => intents.some(i => i.type === 'openSide'));
    assert.deepEqual(intents.filter(i => i.type === 'openSide' || i.type === 'sendPrompt'), [{ type: 'openSide', thread: 'consult', text: 'is the stream closed?' }]);
  } finally { v.dispose(); }
});
