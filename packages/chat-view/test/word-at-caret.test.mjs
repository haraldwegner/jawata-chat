import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordAtCaret, replaceToken } from '../dist/slash-word.js';

test('a slash word at the start of the field, caret at its end', () => {
  assert.deepEqual(wordAtCaret('/ref', 4), { start: 0, token: '/ref', startsField: true });
});

test('a slash word after text, caret at the end: it follows a blank, so it does not start the field', () => {
  assert.deepEqual(wordAtCaret('fix this /ref', 13), { start: 9, token: '/ref', startsField: false });
});

test('a caret in the middle of a slash word gives the whole token', () => {
  assert.deepEqual(wordAtCaret('fix /ref now', 7), { start: 4, token: '/ref', startsField: false });
});

test('a caret just before the slash gives the token to its right; a caret just after a word gives that word', () => {
  assert.equal(wordAtCaret('fix /ref now', 4).token, '/ref');
  assert.equal(wordAtCaret('fix /ref now', 3).token, 'fix');
});

test('a token with slashes inside it is one word, not a slash word', () => {
  assert.deepEqual(wordAtCaret('skill/seat/command', 18), { start: 0, token: 'skill/seat/command', startsField: true });
});

test('a path after a blank is one token that begins with a slash (its name is checked by the list, not here)', () => {
  assert.deepEqual(wordAtCaret('open /home/x now', 12), { start: 5, token: '/home/x', startsField: false });
});

test('a newline is a blank: a slash word after a newline does not start the field', () => {
  assert.deepEqual(wordAtCaret('a\n/b', 4), { start: 2, token: '/b', startsField: false });
});

test('a caret between two blanks gives the empty token at the caret; an empty text gives the empty token at 0', () => {
  assert.deepEqual(wordAtCaret('a  b', 2), { start: 2, token: '', startsField: false });
  assert.deepEqual(wordAtCaret('', 0), { start: 0, token: '', startsField: true });
});

test('a caret outside the text is moved to the nearest end', () => {
  assert.deepEqual(wordAtCaret('ab', -5), { start: 0, token: 'ab', startsField: true });
  assert.deepEqual(wordAtCaret('ab', 99), { start: 0, token: 'ab', startsField: true });
});

test('replaceToken replaces only the token and keeps the text before and after it', () => {
  assert.equal(replaceToken('fix /ref now', 4, '/ref', '/refactor'), 'fix /refactor now');
});

test('replaceToken on a token that is the whole text gives the replacement', () => {
  assert.equal(replaceToken('/ref', 0, '/ref', '/refactor'), '/refactor');
});

test('replaceToken keeps two blanks and a newline around the token byte for byte', () => {
  assert.equal(replaceToken('a  /r\nz', 3, '/r', '/refactor'), 'a  /refactor\nz');
});
