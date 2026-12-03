// 28h-bugfixes 1b H5: the Agent Control panel asks the engine which hires run under its chat (_jawata/hire/team). The contract knows the
// request: one that names its session and is answered with a list passes; one without a session, or a reply without the list, is named.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkLevel1 } from '../dist/index.js';

const line = (dir, msg) => ({ dir, ts: '2026-12-03T00:00:00.000Z', msg: { jsonrpc: '2.0', ...msg } });

test('the team request and its answer pass the contract; one without a session or a reply without the running list is named', () => {
  const good = [
    line('send', { id: 7, method: '_jawata/hire/team', params: { sessionId: 's-1' } }),
    line('recv', { id: 7, result: { running: [{ planId: 'plan-1', name: 'Greta', seat: 'developer' }] } }),
  ];
  const bad = [
    line('send', { id: 8, method: '_jawata/hire/team', params: {} }),
    line('recv', { id: 8, result: { team: [] } }),
  ];

  assert.deepEqual(checkLevel1(good), [], 'THE CLAIM: the team request is not a jawata extension method the contract knows');
  const named = checkLevel1(bad);
  assert.ok(named.some(v => /_jawata\/hire\/team needs a sessionId/.test(v)), 'a request without its session passed: ' + named);
  assert.ok(named.some(v => /team reply: running is not an array/.test(v)), 'a reply without the list passed: ' + named);
});
