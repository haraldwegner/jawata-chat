// The smoke verdict drops the chat's own team poll (_jawata/hire/team and its answer) from a recording before it compares it with R1.
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const contract = fileURLToPath(new URL('packages/acp-contract/', root));
const verdict = fileURLToPath(new URL('scripts/smoke-verdict.mjs', root));
const R1 = readFileSync(new URL('packages/acp-contract/sessions/R1.jsonl', root), 'utf8')
  .split('\n').filter(line => line.trim() !== '').map(line => JSON.parse(line));

const poll = (id) => ({ dir: 'send', msg: { jsonrpc: '2.0', id, method: '_jawata/hire/team', params: { sessionId: 's' } } });
const pollError = (id) => ({ dir: 'recv', msg: { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } } });
const pollResult = (id) => ({ dir: 'recv', msg: { jsonrpc: '2.0', id, result: { running: [] } } });

function verdictOf(frames) {
  const dir = mkdtempSync(join(tmpdir(), 'smoke-verdict-test-'));
  try {
    const recording = join(dir, 'recording.jsonl');
    writeFileSync(recording, frames.map(frame => JSON.stringify(frame)).join('\n') + '\n');
    const run = spawnSync(process.execPath, [verdict, recording, join(contract, 'sessions/R1.jsonl'), contract], { encoding: 'utf8' });
    return { status: run.status, out: run.stdout };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a recording with one team poll and its error answer after session/new has the same shape as R1', () => {
  const frames = [...R1.slice(0, 4), poll(900), pollError(900), ...R1.slice(4)];
  const { status, out } = verdictOf(frames);
  assert.equal(status, 0, out);
  assert.match(out, /RESULT: same shape/);
});

test('a recording with one team poll answered by a result of running nothing has the same shape as R1', () => {
  const frames = [...R1.slice(0, 4), poll(900), pollResult(900), ...R1.slice(4)];
  const { status, out } = verdictOf(frames);
  assert.equal(status, 0, out);
  assert.match(out, /RESULT: same shape/);
});

test('a recording with the team poll sent three times at different places has the same shape as R1', () => {
  const frames = [...R1.slice(0, 1), poll(901), pollResult(901), ...R1.slice(1, 4), poll(900), pollError(900), ...R1.slice(4, 8), poll(902), pollResult(902), ...R1.slice(8)];
  const { status, out } = verdictOf(frames);
  assert.equal(status, 0, out);
  assert.match(out, /RESULT: same shape/);
});

test('a recording with no team poll at all has the same shape as R1', () => {
  const { status, out } = verdictOf(R1);
  assert.equal(status, 0, out);
  assert.match(out, /RESULT: same shape/);
});

test('a recording with two team polls, one after session/new and one after the first session/update, has the same shape as R1', () => {
  const frames = [...R1.slice(0, 4), poll(900), pollError(900), ...R1.slice(4, 6), poll(901), pollResult(901), ...R1.slice(6)];
  const { status, out } = verdictOf(frames);
  assert.equal(status, 0, out);
  assert.match(out, /RESULT: same shape/);
});

test('a recording whose message 5 has another method than R1 fails and names message 5 with got and expected', () => {
  assert.equal(R1[4].dir, 'send');
  assert.equal(R1[4].msg.method, 'session/prompt');
  const changed = R1.map((frame, index) => index === 4
    ? { ...frame, msg: { ...frame.msg, method: 'session/promptX' } }
    : frame);
  const { status, out } = verdictOf(changed);
  assert.equal(status, 1, out);
  assert.match(out, /different shape/);
  assert.match(out, /at message 5/);
  assert.match(out, /got "send session\/promptX/);
  assert.match(out, /expected "send session\/prompt/);
});

test('a frame of another method with the id of the team poll answer is not dropped', () => {
  const foreignSend = { dir: 'send', msg: { jsonrpc: '2.0', id: 900, method: 'session/cancel', params: { sessionId: 's' } } };
  const sameIdRequest = { dir: 'recv', msg: { jsonrpc: '2.0', id: 900, method: '_jawata/hire/team', params: {} } };
  const sending = verdictOf([...R1.slice(0, 4), poll(900), pollError(900), foreignSend, ...R1.slice(4)]);
  assert.equal(sending.status, 1, sending.out);
  assert.match(sending.out, /got "send session\/cancel/, 'the session/cancel frame was dropped');
  const receiving = verdictOf([...R1.slice(0, 4), poll(900), pollError(900), sameIdRequest, ...R1.slice(4)]);
  assert.equal(receiving.status, 1, receiving.out);
  assert.match(receiving.out, /_jawata\/hire\/team/, 'the recv request with that method was dropped');
});
