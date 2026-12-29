// The grey text with the completion switches (28i D6 amendment (f)): model off draws no grey text, and so does a closed grey.
// Pure functions of word-mode.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { greyOf, greyFor } from '../dist/word-mode.js';

const phraseFixTh = { requestId: 1, typed: 'fix th', text: 'e build first', words: 0, done: false, correction: null };

test('(a) with the model on and the word list on, greyFor gives the grey words greyOf gives', () => {
  assert.equal(greyFor({ list: true, model: true }, phraseFixTh, 'fix th', 6, false), 'e build first');
  assert.equal(greyFor({ list: true, model: true }, phraseFixTh, 'fix th', 6, false), greyOf(phraseFixTh, 'fix th', 6));
});

test('(b) with the model off, greyFor gives the empty string', () => {
  assert.equal(greyFor({ list: true, model: false }, phraseFixTh, 'fix th', 6, false), '');
});

test('(c) with the word list off and the model on, greyFor gives the grey words', () => {
  assert.equal(greyFor({ list: false, model: true }, phraseFixTh, 'fix th', 6, false), 'e build first');
});

test('(d) with the grey closed, greyFor gives the empty string even with the model on', () => {
  assert.equal(greyFor({ list: true, model: true }, phraseFixTh, 'fix th', 6, true), '');
});
