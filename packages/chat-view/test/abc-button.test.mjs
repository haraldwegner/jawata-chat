// The ABC button of the chat input (28i W8): one button left of Send when idle and left of Stop and Queue while an agent works; its menu
// holds exactly two switches, each sending setCompletionSwitch; both are on in a new chat; no microphone button.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { closeDom } from './dom.mjs';
import { InputArea } from '../dist/InputArea.js';
import { initialViewState } from '@jawata/chat-core/view';

after(closeDom);

/** The input area mounted with a state and a send spy; `processing` is the agent at work. */
async function mounted({ processing = false, switches = { list: true, model: true } } = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const sent = [];
  const state = { ...initialViewState(), processing, completionSwitches: switches };
  const root = createRoot(container);
  await act(async () => { root.render(createElement(InputArea, { state, send: (intent) => sent.push(intent) })); });
  return {
    container, sent,
    row: () => container.querySelector('.input-send-row'),
    // the Stop button reads "■ Stop": a leading symbol is not part of its name
    buttonTexts: () => [...container.querySelector('.input-send-row').querySelectorAll('button')].map(b => b.textContent.trim().replace(/^[^A-Za-z]+/, '')),
    abc: () => [...container.querySelectorAll('button')].find(b => b.textContent.trim() === 'ABC'),
    async click(el) { await act(async () => { el.click(); }); },
    dispose() { act(() => { root.unmount(); }); container.remove(); },
  };
}

test('the ABC button is the first button of the input row, left of Send when the chat is idle', async () => {
  const c = await mounted({ processing: false });
  try {
    assert.deepEqual(c.buttonTexts(), ['ABC', 'Send']);
  } finally { c.dispose(); }
});

test('the ABC button is left of Stop and left of Queue while an agent works', async () => {
  const c = await mounted({ processing: true });
  try {
    assert.deepEqual(c.buttonTexts(), ['ABC', 'Stop', 'Queue']);
  } finally { c.dispose(); }
});

test('a click on ABC opens a menu with exactly the two switches, Words from my list and Sentences from the model, and nothing else', async () => {
  const c = await mounted();
  try {
    await c.click(c.abc());
    const switches = [...c.container.querySelectorAll('[role="switch"]')].map(s => s.textContent.trim());
    assert.deepEqual(switches, ['Words from my list', 'Sentences from the model']);
    assert.equal(c.container.querySelectorAll('[role="switch"]').length, 2);
  } finally { c.dispose(); }
});

test('a click on each switch sends setCompletionSwitch with its own which and the changed on value', async () => {
  const c = await mounted({ switches: { list: true, model: false } });
  try {
    await c.click(c.abc());
    const [words, sentences] = [...c.container.querySelectorAll('[role="switch"]')];
    await c.click(words);
    await c.click(sentences);
    assert.deepEqual(c.sent, [
      { type: 'setCompletionSwitch', which: 'list', on: false },
      { type: 'setCompletionSwitch', which: 'model', on: true },
    ]);
  } finally { c.dispose(); }
});

test('both switches show on in a new chat state', async () => {
  const c = await mounted({ switches: { list: true, model: true } });
  try {
    await c.click(c.abc());
    const states = [...c.container.querySelectorAll('[role="switch"]')].map(s => s.getAttribute('aria-checked'));
    assert.deepEqual(states, ['true', 'true']);
  } finally { c.dispose(); }
});

test('no microphone button is rendered in the input area', async () => {
  const c = await mounted({ processing: false });
  try {
    assert.doesNotMatch(c.container.innerHTML, /microphone/i);
  } finally { c.dispose(); }
});
