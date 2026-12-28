// Contract 23 (28i 3.7r): the grey phrase of the input arrives word by word. The state holds the newest request's phrase.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VIEW_CONTRACT_VERSION, isViewIntent } from '../dist/view.js';
import { initialViewState, reduce } from '../dist/view-state.js';

const start = (requestId, typed) => ({ type: 'phraseStart', requestId, typed });
const word = (requestId, index, w, last) => ({ type: 'phraseWord', requestId, index, word: w, last });
const correction = (requestId, from, to) => ({ type: 'phraseCorrection', requestId, from, to });
const fold = (messages, from = initialViewState()) => messages.reduce(reduce, from);

test('(a) the state starts with no phrase, and the contract is number 26', () => {
  assert.equal(initialViewState().phrase, null);
  assert.equal(VIEW_CONTRACT_VERSION, 26);
});

test('(b) a phraseStart makes the phrase of that request with no words yet', () => {
  const s = fold([start(4, 'fix th')]);
  assert.deepEqual(s.phrase, { requestId: 4, typed: 'fix th', text: '', words: 0, done: false, correction: null });
});

test('(c) phraseWord words are appended in order, and last marks the phrase done', () => {
  const s = fold([start(4, 'fix th'), word(4, 0, 'e', false)]);
  assert.deepEqual(s.phrase, { requestId: 4, typed: 'fix th', text: 'e', words: 1, done: false, correction: null });
  const t = reduce(s, word(4, 1, ' test', true));
  assert.deepEqual(t.phrase, { requestId: 4, typed: 'fix th', text: 'e test', words: 2, done: true, correction: null });
});

test('(d) a phraseWord of another request, or with the wrong index, leaves the state as it is', () => {
  const s = fold([start(4, 'fix th')]);
  assert.equal(reduce(s, word(5, 0, 'e', false)), s);
  assert.equal(reduce(s, word(4, 1, 'e', false)), s);
});

test('(e) a phraseStart of a newer request replaces the earlier phrase and drops its text', () => {
  const s = fold([start(4, 'fix th'), word(4, 0, 'e', false), start(5, 'ok')]);
  assert.deepEqual(s.phrase, { requestId: 5, typed: 'ok', text: '', words: 0, done: false, correction: null });
});

test('(f) a phraseCorrection of the current request sets the correction and leaves the text; another request changes nothing', () => {
  const s = fold([start(4, 'teh'), word(4, 0, 'quick', false)]);
  const c = reduce(s, correction(4, 'teh', 'the'));
  assert.deepEqual(c.phrase.correction, { from: 'teh', to: 'the' });
  assert.equal(c.phrase.text, 'quick');
  assert.equal(reduce(s, correction(9, 'teh', 'the')), s);
});

test('(g) isViewIntent accepts completePhrase with typed text and rejects a missing or numeric typed', () => {
  assert.equal(isViewIntent({ type: 'completePhrase', typed: 'fix th' }), true);
  assert.equal(isViewIntent({ type: 'completePhrase' }), false);
  assert.equal(isViewIntent({ type: 'completePhrase', typed: 3 }), false);
});

test('(h) clearChat sets the phrase back to null', () => {
  const s = fold([start(4, 'fix th'), word(4, 0, 'e', false), { type: 'clearChat' }]);
  assert.equal(s.phrase, null);
});
