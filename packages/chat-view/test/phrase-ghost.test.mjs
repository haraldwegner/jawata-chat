// 28i 3.7r words C: the grey text after the caret is the live phrase the core sends word by word. The page tests post the
// core's phraseStart, phraseWord and phraseCorrection messages themselves: they stand in for the engine.
// The request path to a stand-in engine process is tested in packages/chat-core/test/phrase-words.test.mjs.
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
const completes = (v) => v.host.traffic.filter(t => t.direction === 'send' && t.message.method === '_jawata/complete' && 'typed' in t.message.params);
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

/** A keydown on the field, as a person's key: returns whether the page prevented its default. */
async function keyDown(v, key, init = {}) {
  const el = field(v);
  const win = el.ownerDocument.defaultView;
  const event = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => { el.dispatchEvent(event); });
  await v.settle(() => true);
  return event.defaultPrevented;
}

/** The core's phraseStart: a new grey phrase for the text typed. */
async function phraseStart(v, requestId, typed) {
  await act(async () => { v.port.post({ type: 'phraseStart', requestId, typed }); });
  await v.settle(() => true);
}

/** The core's phraseWord: one grey word of the phrase, at its index. */
async function phraseWord(v, requestId, index, word, last = false) {
  await act(async () => { v.port.post({ type: 'phraseWord', requestId, index, word, last }); });
  await v.settle(() => true);
}

/** The core's phraseCorrection: the engine corrected a typo of the text typed. */
async function phraseCorrection(v, requestId, from, to) {
  await act(async () => { v.port.post({ type: 'phraseCorrection', requestId, from, to }); });
  await v.settle(() => true);
}

/** The core's completion answer (the candidate list), posted as the core would post it. */
async function answer(v, before, candidates) {
  await act(async () => {
    v.port.post({ type: 'completion', before, candidates });
  });
  await v.settle(() => true);
}

test('(f) an empty field draws no grey and asks nothing; typing the first letter asks once, and the letters after a started phrase ask nothing more', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, '', 0);
    assert.equal(ghost(v), null, 'grey text in the empty field');
    assert.equal(completes(v).length, 0, 'a request for the empty field');
    await typeAt(v, 'f', 1);
    assert.equal(completes(v).length, 1, 'the first letter did not ask once');
    await phraseStart(v, 1, 'f');
    await phraseWord(v, 1, 0, 'ix');
    await typeAt(v, 'fi', 2);
    assert.equal(completes(v).length, 1, 'a letter of the phrase asked again');
    assert.equal(ghostPhrase(v), 'x', 'the grey text did not shrink to the rest of the phrase');
  } finally { v.dispose(); }
});

test('(g) each arriving word is drawn after the text, in order', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix th', 6);
    await phraseStart(v, 1, 'fix th');
    await phraseWord(v, 1, 0, 'e');
    assert.equal(ghostPhrase(v), 'e', 'the first word is not drawn');
    await phraseWord(v, 1, 1, ' build', true);
    assert.equal(ghostPhrase(v), 'e build', 'the next word is not drawn after the first');
  } finally { v.dispose(); }
});

test('(h) typing the grey letters shrinks the grey text and asks nothing; a diverging letter hides it and asks nothing; a blank after a diverging word asks the whole text', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix th', 6);
    await phraseStart(v, 1, 'fix th');
    await phraseWord(v, 1, 0, 'e');
    await phraseWord(v, 1, 1, ' build', true);
    const before = completes(v).length;
    await typeAt(v, 'fix the', 7);
    assert.equal(ghostPhrase(v), ' build', 'the grey text did not shrink');
    assert.equal(completes(v).length, before, 'a grey letter asked');
    await typeAt(v, 'fix tho', 7);
    assert.equal(ghost(v), null, 'a diverging letter still draws grey text');
    assert.equal(completes(v).length, before, 'a diverging letter inside a word asked');
    await typeAt(v, 'fix tho ', 8);
    const last = completes(v).at(-1);
    assert.equal(completes(v).length, before + 1, 'the blank after the diverging word did not ask once');
    assert.equal(last.message.params.typed, 'fix tho ', 'the request did not carry the whole text');
  } finally { v.dispose(); }
});

test('(i) Tab takes the next grey word and Shift+Tab takes all the grey text; both prevent the default', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix th', 6);
    await phraseStart(v, 1, 'fix th');
    await phraseWord(v, 1, 0, 'e');
    await phraseWord(v, 1, 1, ' build', true);
    const tabbed = await keyDown(v, 'Tab');
    assert.equal(field(v).value, 'fix the', 'Tab did not take the next word');
    assert.equal(tabbed, true, 'Tab did not prevent its default');
  } finally { v.dispose(); }
  const w = await viewOn('R1');
  try {
    await ready(w);
    await typeAt(w, 'fix th', 6);
    await phraseStart(w, 1, 'fix th');
    await phraseWord(w, 1, 0, 'e');
    await phraseWord(w, 1, 1, ' build', true);
    const shifted = await keyDown(w, 'Tab', { shiftKey: true });
    assert.equal(field(w).value, 'fix the build', 'Shift+Tab did not take all the grey text');
    assert.equal(shifted, true, 'Shift+Tab did not prevent its default');
  } finally { w.dispose(); }
});

test('(j) Escape hides the grey text, and it comes back when a new phraseStart arrives', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix th', 6);
    await phraseStart(v, 1, 'fix th');
    await phraseWord(v, 1, 0, 'e');
    assert.equal(ghostPhrase(v), 'e');
    await keyDown(v, 'Escape');
    assert.equal(ghost(v), null, 'Escape did not hide the grey text');
    await phraseStart(v, 2, 'fix th');
    await phraseWord(v, 2, 0, 'e');
    assert.equal(ghostPhrase(v), 'e', 'a new phrase did not bring the grey text back');
  } finally { v.dispose(); }
});

test('(k) a correction replaces the typo once, and Backspace as the very next key puts the typed text back; a key in between forgets it', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix teh ', 8);
    await phraseStart(v, 1, 'fix teh ');
    await phraseWord(v, 1, 0, 'build', true);
    await phraseCorrection(v, 1, 'teh', 'the');
    assert.equal(field(v).value, 'fix the ', 'the correction did not replace the typo');
    const restored = await keyDown(v, 'Backspace');
    assert.equal(field(v).value, 'fix teh ', 'Backspace did not put the typed text back');
    assert.equal(restored, true, 'Backspace did not prevent its default');
  } finally { v.dispose(); }
  const w = await viewOn('R1');
  try {
    await ready(w);
    await typeAt(w, 'fix teh ', 8);
    await phraseStart(w, 1, 'fix teh ');
    await phraseWord(w, 1, 0, 'build', true);
    await phraseCorrection(w, 1, 'teh', 'the');
    await keyDown(w, 'a');
    const after = await keyDown(w, 'Backspace');
    assert.equal(after, false, 'Backspace after another key restored the typed text');
  } finally { w.dispose(); }
});

test('(l) a click on a candidate row takes the word and the phrase is not drawn for the old text', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await typeAt(v, 'fix the ', 8);
    await answer(v, 'fix the ', ['build']);
    assert.ok(v.$$('.slash-popup-item').some(e => e.querySelector('.cmd-name').textContent === 'build'), 'the row build is not listed');
    await v.click(v.$$('.slash-popup-item').find(e => e.querySelector('.cmd-name').textContent === 'build'));
    assert.equal(field(v).value, 'fix the build ', 'the click did not take the word into the field');
    assert.equal(ghost(v), null, 'the phrase of the old text is still drawn after the click');
  } finally { v.dispose(); }
});
