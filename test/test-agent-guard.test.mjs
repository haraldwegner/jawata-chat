// The test-side guard build/test-agent-guard.cjs: it refuses a test run to start a known agent program found outside /tmp, and is
// loaded into every node process of a test run with `node --require` (the launcher build/with-test-path.sh sets NODE_OPTIONS).
// Nothing under packages/ is read or changed here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GUARD = path.join(ROOT, 'build', 'test-agent-guard.cjs');
const guard = require(GUARD);

const REFUSAL = 'A test run refuses to start the agent program';
const RUN = { JAWATA_TEST_RUN: '1' };
const KNOWN = ['cursor-agent', 'claude', 'claude-agent-acp', 'agy', 'copilot', 'codex'];

/** True only for the listed paths: the file test of the guard. */
function onlyThese(...paths) {
  const set = new Set(paths);
  return (p) => set.has(p);
}

/** Runs node with the guard loaded and the given code, under the given environment. */
function childRun(code, env) {
  return spawnSync(process.execPath, ['--require', GUARD, '-e', code], { encoding: 'utf8', env });
}

test('a bare cursor-agent found in a local-bin-like folder is refused and the text names that path', () => {
  const env = { ...RUN, PATH: '/home/someone/.local/bin:/usr/bin' };
  const text = guard.knownAgentRefusal('cursor-agent', env, onlyThese('/home/someone/.local/bin/cursor-agent'));
  assert.equal(typeof text, 'string');
  assert.ok(text.startsWith(REFUSAL), text);
  assert.ok(text.includes('/home/someone/.local/bin/cursor-agent'), text);
});

test('each of the six known agent programs found outside /tmp is refused', () => {
  for (const name of KNOWN) {
    const env = { ...RUN, PATH: '/home/someone/.local/bin' };
    const text = guard.knownAgentRefusal(name, env, (p) => p === `/home/someone/.local/bin/${name}`);
    assert.equal(typeof text, 'string', `${name} should be refused`);
    assert.ok(text.includes(`/home/someone/.local/bin/${name}`), text);
  }
});

test('an absolute claude-agent-acp outside /tmp is refused and the text names that path', () => {
  const text = guard.knownAgentRefusal('/home/someone/.local/bin/claude-agent-acp', RUN, () => false);
  assert.equal(typeof text, 'string');
  assert.ok(text.includes('/home/someone/.local/bin/claude-agent-acp'), text);
});

test('an absolute /tmp/x/claude-agent-acp is allowed', () => {
  assert.equal(guard.knownAgentRefusal('/tmp/x/claude-agent-acp', RUN, () => true), undefined);
});

test('a known bare name found nowhere on the PATH is refused with the bare name in the text', () => {
  const text = guard.knownAgentRefusal('codex', { ...RUN, PATH: '/usr/bin:/bin' }, () => false);
  assert.equal(typeof text, 'string');
  assert.ok(text.includes('codex'), text);
});

test('the base name node is allowed whatever the path', () => {
  const env = { ...RUN, PATH: '/home/someone/.local/bin:/usr/bin' };
  assert.equal(guard.knownAgentRefusal('/home/someone/.local/bin/node', env, () => true), undefined);
  assert.equal(guard.knownAgentRefusal('node', env, () => true), undefined);
});

test('without JAWATA_TEST_RUN every refused case answers undefined', () => {
  const env = { PATH: '/home/someone/.local/bin:/usr/bin' };
  assert.equal(guard.knownAgentRefusal('cursor-agent', env, onlyThese('/home/someone/.local/bin/cursor-agent')), undefined);
  assert.equal(guard.knownAgentRefusal('/home/someone/.local/bin/claude-agent-acp', env, () => false), undefined);
  assert.equal(guard.knownAgentRefusal('codex', env, () => false), undefined);
});

test('a child node process calling spawnSync("cursor-agent") with no cursor-agent on its PATH fails with the refusal', () => {
  const run = childRun(
    "require('child_process').spawnSync('cursor-agent', { encoding: 'utf8' });",
    { JAWATA_TEST_RUN: '1', PATH: '/usr/bin:/bin' },
  );
  assert.notEqual(run.status, 0, `the child should fail: ${run.stdout}`);
  assert.ok(run.stderr.includes(REFUSAL), run.stderr);
});

test('a child calling spawnSync("bash", ["-l", "-c", "\'cursor-agent\' \'--acp\'"]) fails with the refusal', () => {
  const run = childRun(
    "require('child_process').spawnSync('bash', ['-l', '-c', \"'cursor-agent' '--acp'\"], { encoding: 'utf8' });",
    { JAWATA_TEST_RUN: '1', PATH: '/usr/bin:/bin' },
  );
  assert.notEqual(run.status, 0, `the child should fail: ${run.stdout}`);
  assert.ok(run.stderr.includes(REFUSAL), run.stderr);
});

test('a child calling spawnSync("cursor-agent") with a fake one in a scratch .local/bin first on PATH is allowed and prints its line', () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'agentguard-e2e-'));
  try {
    const bin = path.join(scratch, '.local', 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'cursor-agent'), '#!/bin/sh\necho fake-agent-ok\n');
    fs.chmodSync(path.join(bin, 'cursor-agent'), 0o755);
    const run = childRun(
      "process.stdout.write(require('child_process').spawnSync('cursor-agent', { encoding: 'utf8' }).stdout);",
      { JAWATA_TEST_RUN: '1', PATH: `${bin}:/usr/bin:/bin` },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, 'fake-agent-ok\n');
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});
