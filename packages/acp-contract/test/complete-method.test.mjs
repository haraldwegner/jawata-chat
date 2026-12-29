// The engine's completion request _jawata/complete: asked with before (text) and an optional prefix (text),
// answered with candidates (an array of text, at most 20). Checked by the Level-1 checker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as contract from '../dist/index.js';

const { checkLevel1 } = contract;

const ask = (params, id = 1) => ({ dir: 'send', msg: { jsonrpc: '2.0', id, method: '_jawata/complete', params } });
const answer = (result, id = 1) => ({ dir: 'recv', msg: { jsonrpc: '2.0', id, result } });

test('a completion asked with before and prefix, answered with text candidates, has no violation', () => {
  assert.deepEqual(checkLevel1([ask({ before: 'fix the ', prefix: 'te' }), answer({ candidates: ['test', 'text'] })]), []);
});

test('a completion whose before is a number gives one violation naming before', () => {
  const v = checkLevel1([ask({ before: 3 }), answer({ candidates: [] })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /before/);
});

test('a completion whose prefix is a number gives one violation naming prefix', () => {
  const v = checkLevel1([ask({ before: 'fix ', prefix: 4 }), answer({ candidates: [] })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /prefix/);
});

test('a completion reply whose candidates is not an array gives one violation naming candidates', () => {
  const v = checkLevel1([ask({ before: 'fix ' }), answer({ candidates: 'test' })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /candidates/);
});

test('a completion reply holding a number among the candidates gives one violation naming candidate', () => {
  const v = checkLevel1([ask({ before: 'fix ' }), answer({ candidates: ['test', 7] })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /candidate/);
});

test('(l) a completion reply whose phrase is a number gives exactly the phrase violation; absent, empty and text phrases give none', () => {
  const bad = checkLevel1([ask({ before: 'fix ' }), answer({ candidates: ['a'], phrase: 5 })]);
  assert.equal(bad.length, 1, `one violation expected, got ${JSON.stringify(bad)}`);
  assert.match(bad[0], /complete reply: phrase is not text$/);
  assert.deepEqual(checkLevel1([ask({ before: 'fix ' }), answer({ candidates: ['a'] })]), []);
  assert.deepEqual(checkLevel1([ask({ before: 'fix ' }), answer({ candidates: ['a'], phrase: '' })]), []);
  assert.deepEqual(checkLevel1([ask({ before: 'fix ' }), answer({ candidates: ['a'], phrase: 'a b' })]), []);
});

test('COMPLETE_METHOD is the text _jawata/complete', () => {
  assert.equal(contract.COMPLETE_METHOD, '_jawata/complete');
});

// ---- Completion flags request (the switches of the list and of the model) ----

const flagsAsk = (params, id = 1) => ({ dir: 'send', msg: { jsonrpc: '2.0', id, method: '_jawata/complete/flags', params } });

test('COMPLETE_FLAGS_METHOD is the text _jawata/complete/flags', () => {
  assert.equal(contract.COMPLETE_FLAGS_METHOD, '_jawata/complete/flags');
});

test('a flags request with useList true and useModel false has no violation', () => {
  assert.deepEqual(checkLevel1([flagsAsk({ useList: true, useModel: false })]), []);
});

test('a flags request whose useList is text gives one violation naming the method and useList', () => {
  const v = checkLevel1([flagsAsk({ useList: 'yes', useModel: false })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /_jawata\/complete\/flags/);
  assert.match(v[0], /useList/);
});

test('a flags request without useModel gives one violation naming the method and useModel', () => {
  const v = checkLevel1([flagsAsk({ useList: true })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /_jawata\/complete\/flags/);
  assert.match(v[0], /useModel/);
});

test('an empty reply to the flags request has no violation', () => {
  assert.deepEqual(checkLevel1([flagsAsk({ useList: true, useModel: true }, 5), answer({}, 5)]), []);
});

test('control: an unknown _jawata method is still refused as not a jawata extension method', () => {
  const v = checkLevel1([{ dir: 'send', msg: { jsonrpc: '2.0', id: 9, method: '_jawata/nothing', params: {} } }]);
  assert.equal(v.length, 1);
  assert.match(v[0], /is not a jawata extension method/);
});

// ---- Words wire shape (instruction 1 of 3.7r words A) ----

const wordLine = (params, dir = 'recv') => ({ dir, msg: { jsonrpc: '2.0', method: '_jawata/complete/word', params } });
const correctionLine = (params, dir = 'recv') => ({ dir, msg: { jsonrpc: '2.0', method: '_jawata/complete/correction', params } });

test('(a) the word and correction notification names are the agreed texts', () => {
  assert.equal(contract.COMPLETE_WORD_NOTIFICATION, '_jawata/complete/word');
  assert.equal(contract.COMPLETE_CORRECTION_NOTIFICATION, '_jawata/complete/correction');
});

test('(b) a word notification with requestId, index, word and last of the right types has no violation', () => {
  assert.deepEqual(checkLevel1([wordLine({ requestId: 1, index: 0, word: ' fix', last: false })]), []);
});

test('(c) a word notification whose requestId is text gives one violation naming requestId', () => {
  const v = checkLevel1([wordLine({ requestId: '1', index: 0, word: ' fix', last: false })]);
  assert.deepEqual(v, ['line 1: _jawata/complete/word needs requestId as number']);
});

test('(c) a word notification whose index is text gives one violation naming index', () => {
  const v = checkLevel1([wordLine({ requestId: 1, index: '0', word: ' fix', last: false })]);
  assert.deepEqual(v, ['line 1: _jawata/complete/word needs index as number']);
});

test('(c) a word notification whose word is a number gives one violation naming word', () => {
  const v = checkLevel1([wordLine({ requestId: 1, index: 0, word: 7, last: false })]);
  assert.deepEqual(v, ['line 1: _jawata/complete/word needs word as text']);
});

test('(c) a word notification whose last is text gives one violation naming last', () => {
  const v = checkLevel1([wordLine({ requestId: 1, index: 0, word: ' fix', last: 'no' })]);
  assert.deepEqual(v, ['line 1: _jawata/complete/word needs last as boolean']);
});

test('(d) a correction notification with from and to as text has no violation', () => {
  assert.deepEqual(checkLevel1([correctionLine({ requestId: 1, from: 'teh', to: 'the' })]), []);
});

test('(d) a correction whose from is a number gives one violation naming from', () => {
  const v = checkLevel1([correctionLine({ requestId: 1, from: 5, to: 'the' })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /from/);
});

test('(d) a correction whose to is a number gives one violation naming to', () => {
  const v = checkLevel1([correctionLine({ requestId: 1, from: 'teh', to: 5 })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /to/);
});

test('(d) a correction whose requestId is text gives one violation naming requestId', () => {
  const v = checkLevel1([correctionLine({ requestId: '1', from: 'teh', to: 'the' })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /requestId/);
});

test('(e) a request asked with typed, requestId and context of the right types has no violation', () => {
  assert.deepEqual(checkLevel1([
    ask({ before: 'fix th', typed: 'fix th', requestId: 3, context: { user: 'a', agent: 'b' } }),
    answer({ candidates: [] }),
  ]), []);
});

test('(e) a request whose requestId is text gives one violation naming requestId', () => {
  const v = checkLevel1([ask({ before: 'fix th', requestId: '3' }), answer({ candidates: [] })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /requestId/);
});

test('(e) a request whose typed is a number gives one violation naming typed', () => {
  const v = checkLevel1([ask({ before: 'fix th', typed: 4 }), answer({ candidates: [] })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /typed/);
});

test('(e) a request whose context.user is a number gives one violation naming context', () => {
  const v = checkLevel1([ask({ before: 'fix th', context: { user: 9 } }), answer({ candidates: [] })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /context/);
});

test('(f) a complete reply with requestId and done of the right types has no violation', () => {
  assert.deepEqual(checkLevel1([ask({ before: 'fix ' }), answer({ candidates: [], requestId: 3, done: true })]), []);
});

test('(f) a complete reply whose requestId is text gives one violation naming requestId', () => {
  const v = checkLevel1([ask({ before: 'fix ' }), answer({ candidates: [], requestId: '3', done: true })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /requestId/);
});

test('(f) a complete reply whose done is text gives one violation naming done', () => {
  const v = checkLevel1([ask({ before: 'fix ' }), answer({ candidates: [], requestId: 3, done: 'yes' })]);
  assert.equal(v.length, 1);
  assert.match(v[0], /done/);
});

test('(g) a word notification sent by the chat, not the engine, is refused as not a jawata extension method', () => {
  const v = checkLevel1([wordLine({ requestId: 1, index: 0, word: ' fix', last: false }, 'send')]);
  assert.equal(v.length, 1);
  assert.match(v[0], /is not a jawata extension method/);
});
