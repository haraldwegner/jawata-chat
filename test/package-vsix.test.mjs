import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'package-vsix.sh');
const HOME_FOR_PACK = '/tmp/28l-chat-package-home';

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// A fake workspace root under /tmp with both package.json files at the given versions.
function fakeRoot(chatVersion, javaVersion) {
  const root = fs.mkdtempSync('/tmp/28l-pkg-root-');
  for (const [dir, version] of [['vscode', chatVersion], ['vscode-java', javaVersion]]) {
    const pkgDir = path.join(root, 'packages', dir);
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: dir, version }));
  }
  return root;
}

// A stand-in npx that records its working folder, HOME and arguments, writes the file named after --out, and
// exits with STUB_EXIT (default 0).
function standInNpx() {
  const dir = fs.mkdtempSync('/tmp/28l-pkg-npx-');
  const log = path.join(dir, 'calls.log');
  const npx = path.join(dir, 'npx');
  fs.writeFileSync(npx, [
    '#!/bin/bash',
    'echo "CWD=$(pwd)" >> "$STUB_LOG"',
    'echo "HOME=$HOME" >> "$STUB_LOG"',
    'for a in "$@"; do echo "ARG=$a" >> "$STUB_LOG"; done',
    'echo "---" >> "$STUB_LOG"',
    'out=""; prev=""',
    'for a in "$@"; do if [ "$prev" = "--out" ]; then out="$a"; fi; prev="$a"; done',
    'if [ -n "$out" ]; then echo "packed" > "$out"; fi',
    'exit "${STUB_EXIT:-0}"',
    '',
  ].join('\n'));
  fs.chmodSync(npx, 0o755);
  return { dir, log };
}

function runScript(args, { root, stub, stubExit = '0' }) {
  const env = {
    ...process.env,
    PATH: `${stub.dir}:${process.env.PATH}`,
    STUB_LOG: stub.log,
    STUB_EXIT: stubExit,
  };
  if (root) env.JAWATA_CHAT_ROOT = root;
  return spawnSync('bash', [SCRIPT, ...args], { env, encoding: 'utf8' });
}

function callBlocks(logFile) {
  if (!fs.existsSync(logFile)) return [];
  const blocks = [];
  let cur = null;
  for (const line of fs.readFileSync(logFile, 'utf8').split('\n')) {
    if (line === '---') {
      blocks.push(cur);
      cur = null;
    } else if (line) {
      if (!cur) cur = [];
      cur.push(line);
    }
  }
  return blocks;
}

test('with no argument the script exits 2 and prints a usage line to stderr', () => {
  const stub = standInNpx();
  const r = runScript([], { stub });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage/i);
  assert.equal(r.stdout, '');
});

test('with an out-dir outside /tmp the script exits 2, creates no folder and calls no npx', () => {
  const stub = standInNpx();
  const outside = `/var/tmp/28l-not-tmp-${process.pid}`;
  const r = runScript([outside], { root: fakeRoot('0.2.31', '0.2.31'), stub });
  assert.equal(r.status, 2);
  assert.ok(r.stderr.includes(outside), r.stderr);
  assert.equal(fs.existsSync(outside), false);
  assert.equal(fs.existsSync(stub.log), false);
});

test('with a matching fake root the script packs both extensions in order and prints two hashes', () => {
  const root = fakeRoot('0.2.31', '0.2.31');
  const stub = standInNpx();
  const out = fs.mkdtempSync('/tmp/28l-pkg-out-');
  const r = runScript([out], { root, stub });
  assert.equal(r.status, 0, r.stderr);

  const blocks = callBlocks(stub.log);
  assert.equal(blocks.length, 2);
  const chatFile = path.join(out, 'jawata-chat-0.2.31.vsix');
  const javaFile = path.join(out, 'jawata-java-0.2.31.vsix');
  assert.equal(blocks[0][0], `CWD=${path.join(root, 'packages', 'vscode')}`);
  assert.equal(blocks[1][0], `CWD=${path.join(root, 'packages', 'vscode-java')}`);
  assert.deepEqual(blocks[0].slice(1), [
    'HOME=' + HOME_FOR_PACK,
    'ARG=--no-install', 'ARG=vsce', 'ARG=package', 'ARG=--no-dependencies', 'ARG=--out', `ARG=${chatFile}`,
  ]);
  assert.deepEqual(blocks[1].slice(1), [
    'HOME=' + HOME_FOR_PACK,
    'ARG=--no-install', 'ARG=vsce', 'ARG=package', 'ARG=--no-dependencies', 'ARG=--out', `ARG=${javaFile}`,
  ]);

  const lines = r.stdout.split('\n').filter((l) => l.length > 0);
  assert.deepEqual(lines, [
    `${sha256(chatFile)}  ${chatFile}`,
    `${sha256(javaFile)}  ${javaFile}`,
  ]);
});

test('with two different versions the script exits 1, names both and calls npx never', () => {
  const root = fakeRoot('0.2.31', '0.2.30');
  const stub = standInNpx();
  const out = fs.mkdtempSync('/tmp/28l-pkg-out-');
  const r = runScript([out], { root, stub });
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes('0.2.31'), r.stderr);
  assert.ok(r.stderr.includes('0.2.30'), r.stderr);
  assert.equal(fs.existsSync(stub.log), false);
});

test('when the first npx call fails the script exits non-zero, calls npx once and prints nothing', () => {
  const root = fakeRoot('0.2.31', '0.2.31');
  const stub = standInNpx();
  const out = fs.mkdtempSync('/tmp/28l-pkg-out-');
  const r = runScript([out], { root, stub, stubExit: '1' });
  assert.notEqual(r.status, 0);
  assert.equal(callBlocks(stub.log).length, 1);
  assert.equal(r.stdout, '');
});
