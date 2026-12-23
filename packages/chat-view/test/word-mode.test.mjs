import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  typedBeforeCaret,
  narrowCandidates,
  candidatesFor,
  takeCandidate,
  endsWordAt,
} from '../dist/word-mode.js';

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
