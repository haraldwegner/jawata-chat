// The replay answers the chat's completion-flags request: from the recording when the recording holds one, else with an empty
// object (the contract's answer); every other extension method the recording does not hold is still refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { ClientSideConnection, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk';

const bin = fileURLToPath(new URL('../dist/bin/replay.js', import.meta.url));
const J = (dir, msg) => JSON.stringify({ dir, msg: { jsonrpc: '2.0', ...msg } });
const handshake = [
  J('send', { id: 0, method: 'initialize', params: { protocolVersion: 1, clientCapabilities: {} } }),
  J('recv', { id: 0, result: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] } }),
  J('send', { id: 1, method: 'session/new', params: { cwd: '/workspace', mcpServers: [] } }),
  J('recv', { id: 1, result: { sessionId: 's' } }),
];
const client = { sessionUpdate: async () => {}, requestPermission: async () => ({ outcome: { outcome: 'cancelled' } }) };

function run(lines) {
  const dir = mkdtempSync(join(tmpdir(), 'replay-flags-'));
  const file = join(dir, 's.jsonl');
  writeFileSync(file, lines.join('\n') + '\n');
  const child = spawn(process.execPath, [bin, file], { stdio: ['pipe', 'pipe', 'inherit'] });
  const conn = new ClientSideConnection(() => client, ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));
  return { conn, child };
}
const start = async (conn) => {
  await conn.initialize({ protocolVersion: PROTOCOL_VERSION, clientCapabilities: {} });
  await conn.newSession({ cwd: '/workspace', mcpServers: [] });
};

test('(a) a recorded session with no flags request: the flags request is answered with an empty object, and the prompt is still answered as recorded', async () => {
  const { conn, child } = run([...handshake,
    J('send', { id: 2, method: 'session/prompt', params: { sessionId: 's', prompt: [] } }),
    J('recv', { id: 2, result: { stopReason: 'end_turn' } }),
  ]);
  try {
    await start(conn);
    const flags = await conn.extMethod('jawata/complete/flags', { useList: true, useModel: false });
    assert.deepEqual(flags, {});
    const done = await conn.prompt({ sessionId: 's', prompt: [] });
    assert.equal(done.stopReason, 'end_turn');
  } finally { child.kill(); }
});

test('(b) a recorded session with a flags request and another recorded extension request: the flags request is answered from the recording, and the other is answered as recorded', async () => {
  const { conn, child } = run([...handshake,
    J('send', { id: 2, method: '_jawata/complete/flags', params: { useList: true, useModel: false } }),
    J('recv', { id: 2, result: { seen: 'recorded' } }),
    J('send', { id: 3, method: '_jawata/other', params: {} }),
    J('recv', { id: 3, result: { other: 'yes' } }),
  ]);
  try {
    await start(conn);
    assert.deepEqual(await conn.extMethod('jawata/complete/flags', { useList: true, useModel: false }), { seen: 'recorded' });
    assert.deepEqual(await conn.extMethod('jawata/other', {}), { other: 'yes' });
  } finally { child.kill(); }
});

test('(c) an extension request the session does not record, with no built-in answer, is still refused with an error', async () => {
  const { conn, child } = run([...handshake]);
  try {
    await start(conn);
    await assert.rejects(conn.extMethod('jawata/not/recorded', {}));
  } finally { child.kill(); }
});
