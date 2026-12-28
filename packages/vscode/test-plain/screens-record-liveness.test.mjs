// The screens record tests the engine of serve.json by its address (GET <engineUrl without /screens>/mcp), not by a pid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT_SRC = join(HERE, '..', 'screens-proof', 'screens-record.sh');

// A scratch tree with every file the script's earlier checks need, and a fake xvfb-run that writes a marker.
function scratch() {
  const root = mkdtempSync(join(tmpdir(), 'liveness-'));
  const vsc = join(root, 'packages', 'vscode');
  const proof = join(vsc, 'screens-proof');
  mkdirSync(proof, { recursive: true });
  copyFileSync(SCRIPT_SRC, join(proof, 'screens-record.sh'));
  mkdirSync(join(vsc, '.vscode-test', 'vscode-linux-x64-1.148.0'), { recursive: true });
  mkdirSync(join(root, 'node_modules', '@vscode', 'test-cli', 'out'), { recursive: true });
  writeFileSync(join(root, 'node_modules', '@vscode', 'test-cli', 'out', 'bin.mjs'), '');
  mkdirSync(join(vsc, 'out', 'test-visual'), { recursive: true });
  writeFileSync(join(vsc, 'out', 'test-visual', 'screens-record.test.js'), '');
  writeFileSync(join(proof, 'serveStudio.mjs'), '');
  const fakebin = join(root, 'fakebin');
  mkdirSync(fakebin);
  const xvfb = join(fakebin, 'xvfb-run');
  writeFileSync(xvfb, '#!/bin/sh\n: > "$FAKE_XVFB_MARK"\nexit 0\n');
  chmodSync(xvfb, 0o755);
  return { root, proof, fakebin, mark: join(root, 'xvfb-marker') };
}

function serveJson(port) {
  return {
    engineUrl: `http://127.0.0.1:${port}/screens`,
    engineToken: 'tok',
    doorUrl: 'http://127.0.0.1:1',
    doorKey: 'key',
    workspace: 'ws',
    enginePid: 2147483000,
    studioPid: 2,
    scriptPid: 3,
  };
}

function runScript(s, port) {
  const serve = join(s.root, 'serve.json');
  writeFileSync(serve, JSON.stringify(serveJson(port)));
  const answers = join(s.root, 'answers', 'answers.json');
  return new Promise((resolve, reject) => {
    const child = spawn('bash', [join(s.proof, 'screens-record.sh'), serve, answers], {
      cwd: s.root,
      env: { ...process.env, PATH: s.fakebin + ':' + process.env.PATH, FAKE_XVFB_MARK: s.mark },
    });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, out }));
  });
}

test('passes the liveness point when the address answers 405 on /mcp, whatever the pid says', { timeout: 120000 }, async () => {
  const s = scratch();
  const server = createServer((req, res) => { res.writeHead(405); res.end(); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const { out } = await runScript(s, server.address().port);
    assert.ok(!out.includes('did not answer'), 'the script went past the liveness point, got: ' + out);
    assert.ok(existsSync(s.mark), 'the script reached the window command (the fake xvfb-run wrote its marker), got: ' + out);
  } finally {
    server.close();
    rmSync(s.root, { recursive: true, force: true });
  }
});

test('ends with exit 2 and names the address when nothing listens', { timeout: 120000 }, async () => {
  const s = scratch();
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  try {
    const { code, out } = await runScript(s, port);
    assert.equal(code, 2, 'exit 2, got ' + code + ': ' + out);
    assert.ok(out.includes(`http://127.0.0.1:${port}/mcp`), 'the output names the address probed, got: ' + out);
    assert.ok(!existsSync(s.mark), 'the window command did not run');
  } finally {
    rmSync(s.root, { recursive: true, force: true });
  }
});
