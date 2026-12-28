// The live grey text (28i 3.7r words C): what grey text shows for the phrase the core sent, when a request is asked, and how a
// correction restores the typed text. Pure functions of word-mode.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { greyOf, shouldAskPhrase, correctedText } from '../dist/word-mode.js';

const phraseFixTh = { requestId: 1, typed: 'fix th', text: 'e build first', words: 0, done: false, correction: null };

test('(a) greyOf is empty for no phrase, for an empty or blank text, and with the caret not at the end', () => {
  assert.equal(greyOf(null, 'fix th', 6), '');
  assert.equal(greyOf(phraseFixTh, '', 0), '');
  assert.equal(greyOf(phraseFixTh, '   ', 3), '');
  assert.equal(greyOf(phraseFixTh, 'fix th', 2), '');
});

test('(b) greyOf shows the rest of the phrase after the text, and is empty when the text leaves the phrase', () => {
  assert.equal(greyOf(phraseFixTh, 'fix th', 6), 'e build first');
  assert.equal(greyOf(phraseFixTh, 'fix the', 7), ' build first');
  assert.equal(greyOf(phraseFixTh, 'fix the build', 13), ' first');
  assert.equal(greyOf(phraseFixTh, 'fix tha', 7), '');
});

test('(c) the grey text grows when the phrase text grows', () => {
  assert.equal(greyOf({ ...phraseFixTh, text: 'e' }, 'fix th', 6), 'e');
  assert.equal(greyOf({ ...phraseFixTh, text: 'e build' }, 'fix th', 6), 'e build');
});

test('(d) correctedText replaces the typo before one blank; a correction with no blank after, or with no correction, gives null', () => {
  const correction = { from: 'teh', to: 'the' };
  assert.equal(correctedText('fix teh ', correction), 'fix the ');
  assert.equal(correctedText('fix teh', correction), null);
  assert.equal(correctedText('fix teh ', null), null);
  const corrected = { requestId: 1, typed: 'fix teh ', text: 'build first', words: 0, done: false, correction };
  assert.equal(greyOf(corrected, 'fix the ', 8), 'build first');
});

test('(e) shouldAskPhrase: asks for the first letters, and after a diverging word ends in a blank; not for blank, slash, inside a word or with the caret away', () => {
  assert.equal(shouldAskPhrase(null, '', 0), false, 'empty field');
  assert.equal(shouldAskPhrase(null, '   ', 3), false, 'blank field');
  assert.equal(shouldAskPhrase(null, 'f', 1), true, 'first letters, no phrase yet');
  assert.equal(shouldAskPhrase({ ...phraseFixTh, typed: 'f', text: 'ix' }, 'f', 1), false, 'the phrase is already for these letters');
  const diverged = { ...phraseFixTh, text: 'e build' };
  assert.equal(shouldAskPhrase(diverged, 'fix tho ', 8), true, 'a diverging word ended by a blank asks the whole text');
  assert.equal(shouldAskPhrase(diverged, 'fix tho', 7), false, 'inside a word, no request');
  assert.equal(shouldAskPhrase(null, '/he', 3), false, 'a slash command is not asked');
  assert.equal(shouldAskPhrase(null, 'fix', 1), false, 'the caret is not at the end');
});
