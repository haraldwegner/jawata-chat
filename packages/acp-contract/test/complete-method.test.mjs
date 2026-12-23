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

test('control: an unknown _jawata method is still refused as not a jawata extension method', () => {
  const v = checkLevel1([{ dir: 'send', msg: { jsonrpc: '2.0', id: 9, method: '_jawata/nothing', params: {} } }]);
  assert.equal(v.length, 1);
  assert.match(v[0], /is not a jawata extension method/);
});
