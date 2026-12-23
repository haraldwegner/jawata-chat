// 3.4b B2: the rest of a phrase the engine sent is drawn as grey text after the caret, and the Right arrow at the end of the text takes it.
// The page tests post the core's `completion` message themselves: they stand in for the engine.
// STAND-IN-NOTE the page tests post the core's completion message themselves; the request path to a stand-in engine process started by the test is tested in packages/chat-core/test/complete-words.test.mjs (3.4b B1)
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

const COMMANDS = [
  { name: 'refactor', description: 'Refactors the code', input: { hint: 'what to refactor' }, _meta: { 'jawata/group': 'command' } },
  { name: 'memo', description: 'Writes a note', _meta: { 'jawata/group': 'command' } },
];

/** The chat connected, with the commands given (the way word-popup.test.mjs does). */
async function ready(v, list = COMMANDS) {
  await v.connect();
  await v.settle(() => !field(v).disabled);
  await act(async () => {
    v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update: { sessionUpdate: 'available_commands_update', availableCommands: list } });
  });
  await v.settle(() => field(v).placeholder.includes('/'));
}

const field = (v) => v.$('textarea');
const completes = (v) => v.host.traffic.filter(t => t.direction === 'send' && t.message.method === '_jawata/complete');
const ghost = (v) => v.$('.phrase-ghost');
const ghostPhrase = (v) => v.$('.phrase-ghost-phrase')?.textContent ?? null;

/** Puts `value` in the field with the caret at `caret`, as a person's typing does: the native setter, the caret, then an input event. */
async function typeAt(v, value, caret) {
  const el = field(v);
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  await act(async () => {
    setter.call(el, value);
    el.setSelectionRange(caret, caret);
    el.dispatchEvent(new el.ownerDocument.defaultView.Event('input', { bubbles: true }));
  });
  await v.settle(() => true);
}

/** The caret moved without a change of the text: a select and a key-up, as the page sees a person's arrow. */
async function moveCaret(v, pos) {
  const el = field(v);
  const win = el.ownerDocument.defaultView;
  await act(async () => {
    el.setSelectionRange(pos, pos);
    el.dispatchEvent(new win.Event('select', { bubbles: true }));
    el.dispatchEvent(new win.KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }));
  });
  await v.settle(() => true);
}

/** A keydown on the field, as a person's key: returns whether the page prevented its default. */
async function keyDown(v, key, init = {}) {
  const el = field(v);
  const win = el.ownerDocument.defaultView;
  const event = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => { el.dispatchEvent(event); });
  await v.settle(() => true);
  return event.defaultPrevented;
}

/** The core's answer to a word request: the completion message, posted as the core would post it (phrase optional). */
async function answer(v, before, candidates, phrase) {
  await act(async () => {
    v.port.post({ type: 'completion', before, candidates, ...(phrase === undefined ? {} : { phrase }) });
  });
  await v.settle(() => true);
}

test('(1) with the caret at the end of `fix the ` and a phrase, the page draws the phrase as grey text', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix the ', 8);
    await answer(v, 'fix the ', [], 'build first');
    assert.equal(ghostPhrase(v), 'build first', 'the phrase is not drawn after the caret');
  } finally { v.dispose(); }
});

test('(2) with the caret moved to position 3, the same phrase is not drawn', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix the ', 8);
    await moveCaret(v, 3);
    await answer(v, 'fix the ', [], 'build first');
    assert.equal(ghost(v), null, 'a phrase is drawn with the caret not at the end');
  } finally { v.dispose(); }
});

test('(3) after a letter is typed nothing is drawn, and after the letter is deleted again nothing is drawn until a new completion arrives', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix the ', 8);
    await answer(v, 'fix the ', [], 'build first');
    assert.equal(ghostPhrase(v), 'build first');
    await typeAt(v, 'fix the b', 9);
    assert.equal(ghost(v), null, 'a phrase is drawn after a letter was typed');
    await typeAt(v, 'fix the ', 8);
    assert.equal(ghost(v), null, 'the phrase came back after the letter was deleted');
    await answer(v, 'fix the ', [], 'build first');
    assert.equal(ghostPhrase(v), 'build first', 'a new completion with the same text did not show the phrase');
  } finally { v.dispose(); }
});

test('(4) Right at the end with the phrase shown takes it: the field holds text + phrase, the caret at its end, the default prevented, and no request is sent after it', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix the ', 8);
    await answer(v, 'fix the ', [], 'build first');
    const before = completes(v).length;
    const prevented = await keyDown(v, 'ArrowRight');
    assert.equal(field(v).value, 'fix the build first', 'Right did not take the phrase into the field');
    assert.equal(field(v).selectionStart, 'fix the build first'.length, 'the caret is not at the end of the field');
    assert.equal(prevented, true, 'the default of Right was not prevented');
    assert.equal(completes(v).length, before, 'a request was sent after the phrase was taken');
  } finally { v.dispose(); }
});

test('(5) Right with a completion that has no phrase leaves the text unchanged and the default not prevented', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix the ', 8);
    await answer(v, 'fix the ', []);
    const prevented = await keyDown(v, 'ArrowRight');
    assert.equal(field(v).value, 'fix the ', 'Right changed the text with no phrase shown');
    assert.equal(prevented, false, 'Right with no phrase shown had its default prevented');
  } finally { v.dispose(); }
});

test('(6) after Esc the phrase is not drawn and Right then takes nothing', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix the ', 8);
    await answer(v, 'fix the ', [], 'build first');
    assert.equal(ghostPhrase(v), 'build first');
    await keyDown(v, 'Escape');
    assert.equal(ghost(v), null, 'the phrase is still drawn after Esc');
    await keyDown(v, 'ArrowRight');
    assert.equal(field(v).value, 'fix the ', 'Right took the phrase after Esc');
  } finally { v.dispose(); }
});

test('(7) after a keydown of another key the phrase is not drawn, even with the caret placed at the end again', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix the ', 8);
    await answer(v, 'fix the ', [], 'build first');
    assert.equal(ghostPhrase(v), 'build first');
    await keyDown(v, 'ArrowLeft');
    await moveCaret(v, 8);
    assert.equal(ghost(v), null, 'the phrase is still drawn after ArrowLeft');
    await keyDown(v, 'ArrowRight');
    assert.equal(field(v).value, 'fix the ', 'Right took the phrase after another key');
  } finally { v.dispose(); }
});

test('(8) a completion with a prefix and a phrase draws nothing', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix the ', 8);
    await act(async () => {
      v.port.post({ type: 'completion', before: 'fix the ', prefix: 'b', candidates: [], phrase: 'build first' });
    });
    await v.settle(() => true);
    assert.equal(ghost(v), null, 'a phrase with a prefix is drawn');
  } finally { v.dispose(); }
});

test('(9) a phrase of one letter is drawn: there is no threshold in the chat', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix the ', 8);
    await answer(v, 'fix the ', [], 'x');
    assert.equal(ghostPhrase(v), 'x', 'a one-letter phrase is not drawn');
  } finally { v.dispose(); }
});

test('(10) a click on a candidate row takes the word and the phrase is not drawn for the old text', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix the ', 8);
    await answer(v, 'fix the ', ['build'], 'build first');
    assert.ok(v.$$('.slash-popup-item').some(e => e.querySelector('.cmd-name').textContent === 'build'), 'the row build is not listed');
    await v.click(v.$$('.slash-popup-item').find(e => e.querySelector('.cmd-name').textContent === 'build'));
    assert.equal(field(v).value, 'fix the build ', 'the click did not take the word into the field');
    assert.equal(ghost(v), null, 'the phrase of the old text is still drawn after the click');
  } finally { v.dispose(); }
});
