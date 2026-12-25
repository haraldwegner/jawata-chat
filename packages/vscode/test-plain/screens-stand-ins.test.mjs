// The stand-ins of the screens row (packages/vscode/screens-proof/standIns.mjs) on their own: loopback servers, no editor, no studio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startDoor, startEngine } from '../screens-proof/standIns.mjs';

/** Posts a JSON body and answers the status and the parsed body. */
async function post(url, body, key) {
  const headers = { 'content-type': 'application/json' };
  if (key !== undefined) headers.authorization = `Bearer ${key}`;
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  let parsed;
  try {
    parsed = text === '' ? undefined : JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

test('the door answers 401 to a call without the key and to a call with a wrong key', async () => {
  const door = await startDoor({ key: 'k-door', answers: { getDashboard: { projects: [] } } });
  try {
    assert.equal((await post(`${door.url}/call/getDashboard`, {})).status, 401);
    assert.equal((await post(`${door.url}/call/getDashboard`, {}, 'wrong')).status, 401);
  } finally { await door.close(); }
});

test('the door with the right key answers ok with the stand-in value for a name it has, and err naming the call for one it has not', async () => {
  const door = await startDoor({ key: 'k-door', answers: { getDashboard: { projects: [{ name: 'standin-door-marker' }] } } });
  try {
    const known = await post(`${door.url}/call/getDashboard`, {}, 'k-door');
    assert.equal(known.status, 200);
    assert.deepEqual(known.body, { ok: { projects: [{ name: 'standin-door-marker' }] } });
    const unknown = await post(`${door.url}/call/notAnswered`, {}, 'k-door');
    assert.equal(unknown.status, 200);
    assert.equal(typeof unknown.body.err, 'string');
    assert.ok(unknown.body.err.includes('notAnswered'), 'the err names the call');
  } finally { await door.close(); }
});

test('the door started with refuse true answers 401 even with the right key', async () => {
  const door = await startDoor({ key: 'k-door', answers: { getDashboard: {} }, refuse: true });
  try {
    assert.equal((await post(`${door.url}/call/getDashboard`, {}, 'k-door')).status, 401);
  } finally { await door.close(); }
});

test('the engine answers 401 to a request without the key', async () => {
  const engine = await startEngine({ key: 'k-engine', answers: { seatsView: { rows: [] } } });
  try {
    const rpc = { jsonrpc: '2.0', id: 1, method: 'seatsView', params: {} };
    assert.equal((await post(`${engine.url}/screens?conn=c1`, rpc)).status, 401);
  } finally { await engine.close(); }
});

test('the engine with the right key delivers, on its events stream, the answer to a JSON-RPC request with the same id', async () => {
  const engine = await startEngine({ key: 'k-engine', answers: { seatsView: { rows: ['standin-engine-marker'] } } });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const events = await fetch(`${engine.url}/screens/events?conn=c1`, {
      headers: { authorization: 'Bearer k-engine' }, signal: controller.signal,
    });
    const reader = events.body.getReader();
    const decoder = new TextDecoder();
    const sent = await post(`${engine.url}/screens?conn=c1`, { jsonrpc: '2.0', id: 7, method: 'seatsView', params: {} }, 'k-engine');
    assert.notEqual(sent.status, 401);
    let buffer = '';
    let frame;
    while (frame === undefined) {
      const chunk = await reader.read();
      assert.equal(chunk.done, false, 'the events stream ended before a data frame');
      buffer += decoder.decode(chunk.value, { stream: true });
      const line = buffer.split('\n').find((l) => l.startsWith('data:'));
      if (line !== undefined && buffer.includes('\n\n')) frame = JSON.parse(line.slice('data:'.length).trim());
    }
    await reader.cancel();
    assert.equal(frame.id, 7);
    assert.deepEqual(frame.result, { rows: ['standin-engine-marker'] });
  } finally {
    clearTimeout(timer);
    controller.abort();
    await engine.close();
  }
});

test('after close both servers refuse a connection', async () => {
  const door = await startDoor({ key: 'k-door', answers: {} });
  const engine = await startEngine({ key: 'k-engine', answers: {} });
  const doorUrl = door.url;
  const engineUrl = engine.url;
  await door.close();
  await engine.close();
  await assert.rejects(fetch(`${doorUrl}/call/getDashboard`, { method: 'POST' }));
  await assert.rejects(fetch(`${engineUrl}/screens?conn=c1`, { method: 'POST' }));
});
