// Plain test of the hold mode of the P1 stand-in (packages/vscode/p2/p1-hold-standin.py).
// The wrapper holds session/prompt while the file named by P1_HOLD_FILE exists, at most P1_HOLD_MAX seconds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const wrapperSrc = path.resolve(here, '../../p2/p1-hold-standin.py');
const standinSrc = '/home/harald/CursorProjects/jawata-plans/sprint-28/mcp/28i-evidence/b1-cut/proof-evidence/p1-standin.py';

// Starts the wrapper in a temp folder holding a copy of the real stand-in and of the wrapper.
function startAgent(env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p1-hold-'));
  fs.copyFileSync(standinSrc, path.join(dir, 'p1-standin.py'));
  fs.copyFileSync(wrapperSrc, path.join(dir, 'p1-hold-standin.py'));
  const child = spawn('python3', [path.join(dir, 'p1-hold-standin.py')], {
    env: { ...process.env, P1_LOGDIR: dir, P1_SEATDIR: dir, ...env },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const waiters = new Map();
  let buf = '';
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.id !== undefined && 'result' in m && waiters.has(m.id)) {
        waiters.get(m.id)(Date.now());
        waiters.delete(m.id);
      }
    }
  });
  return {
    request(id, method, params) {
      const sentAt = Date.now();
      const done = new Promise((resolve) => waiters.set(id, resolve));
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      return { sentAt, done };
    },
    stop() {
      child.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Resolves with the promise's value, or null when it has not settled within ms.
function within(promise, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then((v) => { clearTimeout(timer); resolve(v); });
  });
}

test('(1) with the hold file existing the prompt response waits, and arrives within 3 s after the file is deleted', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'p1-hold-root-'));
  const holdFile = path.join(root, 'hold');
  fs.writeFileSync(holdFile, '');
  const agent = startAgent({ P1_HOLD_FILE: holdFile });
  try {
    await agent.request(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} }).done;
    await agent.request(2, 'session/new', { cwd: '/tmp', mcpServers: [] }).done;
    const prompt = agent.request(3, 'session/prompt', { prompt: [{ type: 'text', text: 'hello' }] });
    const early = await within(prompt.done, 1500);
    assert.equal(early, null, 'the prompt response arrived while the hold file existed');
    fs.rmSync(holdFile);
    const released = await within(prompt.done, 3000);
    assert.notEqual(released, null, 'the prompt response did not arrive within 3 s after the hold file was deleted');
  } finally {
    agent.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('(2) with the hold file absent the prompt response arrives within 3 s of the prompt', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'p1-hold-root-'));
  const holdFile = path.join(root, 'no-such-hold-file');
  const agent = startAgent({ P1_HOLD_FILE: holdFile });
  try {
    await agent.request(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} }).done;
    await agent.request(2, 'session/new', { cwd: '/tmp', mcpServers: [] }).done;
    const prompt = agent.request(3, 'session/prompt', { prompt: [{ type: 'text', text: 'hello' }] });
    const arrived = await within(prompt.done, 3000);
    assert.notEqual(arrived, null, 'the prompt response did not arrive within 3 s with the hold file absent');
  } finally {
    agent.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('(3) with the hold file kept existing and P1_HOLD_MAX=1 the prompt response still arrives within 4 s', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'p1-hold-root-'));
  const holdFile = path.join(root, 'hold');
  fs.writeFileSync(holdFile, '');
  const agent = startAgent({ P1_HOLD_FILE: holdFile, P1_HOLD_MAX: '1' });
  try {
    await agent.request(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} }).done;
    await agent.request(2, 'session/new', { cwd: '/tmp', mcpServers: [] }).done;
    const prompt = agent.request(3, 'session/prompt', { prompt: [{ type: 'text', text: 'hello' }] });
    const arrived = await within(prompt.done, 4000);
    assert.notEqual(arrived, null, 'the prompt response did not arrive within 4 s with P1_HOLD_MAX=1');
  } finally {
    agent.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
