import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  typedBeforeCaret,
  narrowCandidates,
  candidatesFor,
  takeCandidate,
  endsWordAt,
  greyOf,
  shouldAskPhrase,
  correctedText,
  takePhrase,
  takeNextWord,
  phraseKeyAction,
} from '../dist/word-mode.js';

test('greyOf gives the rest of the live phrase after the typed text, and nothing for no phrase or a caret not at the end', () => {
  const phrase = { requestId: 1, typed: 'fix th', text: 'e build first', words: [], done: false, correction: null };
  assert.equal(greyOf(phrase, 'fix th', 6), 'e build first');
  assert.equal(greyOf(null, 'fix th', 6), '');
  assert.equal(greyOf(phrase, 'fix th', 2), '');
});

test('shouldAskPhrase asks at the first letters and after a word ended by a blank, and correctedText swaps a typo before one blank', () => {
  assert.equal(shouldAskPhrase(null, 'f', 1), true);
  assert.equal(shouldAskPhrase(null, '', 0), false);
  assert.equal(correctedText('fix teh ', { from: 'teh', to: 'the' }), 'fix the ');
  assert.equal(correctedText('fix teh', { from: 'teh', to: 'the' }), null);
});

test('takePhrase puts the phrase after the text and the caret at the end of the field', () => {
  assert.deepEqual(takePhrase('fix the ', 'build first'), { text: 'fix the build first', caret: 19 });
});

test('narrowCandidates keeps the engine order, ignores case, drops the typed word itself, and caps at the limit', () => {
  assert.deepEqual(narrowCandidates(['test', 'Text', 'that', 'te', 'testing'], 'te'), ['test', 'Text', 'testing']);
  assert.deepEqual(narrowCandidates(['test', 'Text', 'that', 'te', 'testing'], 'te', 2), ['test', 'Text']);
  assert.deepEqual(narrowCandidates(['test', 'Text', 'that', 'te', 'testing'], ''), ['test', 'Text', 'that']);
  assert.deepEqual(narrowCandidates(['test', 'test', 'testing'], 'te'), ['test', 'testing']);
});

test('typedBeforeCaret gives the letters since the last blank before the caret, a newline counting as a blank', () => {
  assert.deepEqual(typedBeforeCaret('fix te', 6), { start: 4, typed: 'te' });
  assert.deepEqual(typedBeforeCaret('fix ', 4), { start: 4, typed: '' });
  assert.deepEqual(typedBeforeCaret('fix te more', 6), { start: 4, typed: 'te' });
  assert.deepEqual(typedBeforeCaret('a\nbc', 4), { start: 2, typed: 'bc' });
});

test('takeCandidate replaces the typed letters with the candidate and one blank, and keeps the text after the caret', () => {
  assert.deepEqual(takeCandidate('fix te', 6, 'test'), { text: 'fix test ', caret: 9 });
  assert.deepEqual(takeCandidate('fix te more', 6, 'test'), { text: 'fix test more', caret: 9 });
  assert.deepEqual(takeCandidate('te', 2, 'test'), { text: 'test ', caret: 5 });
  assert.deepEqual(takeCandidate('fix ', 4, 'test'), { text: 'fix test ', caret: 9 });
});

test('endsWordAt is true when a blank was typed or pasted last, and false for a letter or a deletion', () => {
  assert.equal(endsWordAt('fix', 'fix ', 4), true);
  assert.equal(endsWordAt('fix t', 'fix te', 6), false);
  assert.equal(endsWordAt('fix te', 'fix ', 4), false);
  assert.equal(endsWordAt('fix ', 'fix a ', 6), true);
});

test('candidatesFor narrows the answer only when it was asked for the same place, and gives nothing otherwise', () => {
  const completion = { before: 'fix ', candidates: ['test', 'text', 'that', 'tent'] };
  assert.deepEqual(candidatesFor(completion, 'fix te', 6), ['test', 'text', 'tent']);
  assert.deepEqual(candidatesFor(completion, 'fix ', 4), ['test', 'text', 'that']);
  assert.deepEqual(candidatesFor({ before: 'fi ', candidates: ['test'] }, 'fix te', 6), []);
  assert.deepEqual(candidatesFor(null, 'fix te', 6), []);
});

const key = (name, extra = {}) => ({ key: name, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...extra });

test('takeNextWord puts the next word of the phrase after the text, with no trailing blank', () => {
  assert.deepEqual(takeNextWord('fix the ', 'build first'), { text: 'fix the build', caret: 13 });
});

test('takeNextWord keeps the blank that starts the next word, and puts the caret at the end', () => {
  assert.deepEqual(takeNextWord('fix the build', ' first'), { text: 'fix the build first', caret: 19 });
});

test('takeNextWord gives the whole phrase when it is one blank and one word', () => {
  assert.deepEqual(takeNextWord('fix', ' build'), { text: 'fix build', caret: 9 });
});

test('phraseKeyAction: Tab takes the next word when grey text shows and no list is open', () => {
  assert.equal(phraseKeyAction(key('Tab'), true, false), 'next-word');
});

test('phraseKeyAction: Shift+Tab takes the whole grey text, with or without a list open', () => {
  assert.equal(phraseKeyAction(key('Tab', { shiftKey: true }), true, false), 'whole');
  assert.equal(phraseKeyAction(key('Tab', { shiftKey: true }), true, true), 'whole');
});

test('phraseKeyAction: Tab with a list open gives null, so the list takes its candidate', () => {
  assert.equal(phraseKeyAction(key('Tab'), true, true), null);
});

test('phraseKeyAction: Tab and Shift+Tab with no grey text shown give null, the usual meaning', () => {
  assert.equal(phraseKeyAction(key('Tab'), false, false), null);
  assert.equal(phraseKeyAction(key('Tab', { shiftKey: true }), false, false), null);
});

test('phraseKeyAction: ArrowRight and Ctrl+ArrowRight with grey text shown give null, the cursor moves', () => {
  assert.equal(phraseKeyAction(key('ArrowRight'), true, false), null);
  assert.equal(phraseKeyAction(key('ArrowRight', { ctrlKey: true }), true, false), null);
});

test('phraseKeyAction: Tab with Ctrl, Alt or Meta held gives null', () => {
  assert.equal(phraseKeyAction(key('Tab', { ctrlKey: true }), true, false), null);
  assert.equal(phraseKeyAction(key('Tab', { altKey: true }), true, false), null);
  assert.equal(phraseKeyAction(key('Tab', { metaKey: true }), true, false), null);
});

test('greyOf gives nothing when the typed text is not the start of the phrase', () => {
  const phrase = { requestId: 1, typed: 'fix the ', text: 'build first', words: [], done: false, correction: null };
  assert.equal(greyOf(phrase, 'fix the xyz', 11), '');
});
