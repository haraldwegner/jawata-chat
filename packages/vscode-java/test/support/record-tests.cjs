#!/usr/bin/env node
'use strict';
// Records the engine's answers to jawata/tests/list and jawata/tests/run, so the Testing view's tests read real answers, not hand-written ones.
//
// usage: node record-tests.cjs <jawata.jar> <out folder>
// environment (required): JAWATA_RECORD_URL (the resident's base url), JAWATA_RECORD_PROJECT (the scratch project's folder),
//   JAWATA_RECORD_GREEN and JAWATA_RECORD_RED (the qualified names of a class whose tests pass and one with a failing test).
// environment (optional): JAWATA_KEY (the bridge reads it, as the bridge does), JAWATA_RECORD_REPO (the repository whose HEAD is recorded),
//   JAWATA_RECORD_BRIDGE (a test's seam: a script that stands in for the bridge, which the test writes; the timeout still applies).
//
// The recorder never starts the resident: the bridge `java -jar <jar> --lsp --url <url>` is the program it talks to, under `timeout 300`.

const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function required(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`record-tests: ${name} is needed`);
    process.exit(2);
  }
  return value;
}

const [jarArg, folderArg] = process.argv.slice(2);
if (!jarArg || !folderArg) {
  console.error('usage: node record-tests.cjs <jawata.jar> <out folder>');
  process.exit(2);
}
const jar = path.resolve(jarArg);
const folder = path.resolve(folderArg);
const url = required('JAWATA_RECORD_URL');
const project = path.resolve(required('JAWATA_RECORD_PROJECT'));
const greenClass = required('JAWATA_RECORD_GREEN');
const redClass = required('JAWATA_RECORD_RED');
const repo = process.env.JAWATA_RECORD_REPO || '/home/harald/CursorProjects/jawata-mcp';
const bridgeSeam = process.env.JAWATA_RECORD_BRIDGE;

const command = bridgeSeam
  ? ['timeout', '300', 'node', bridgeSeam]
  : ['timeout', '300', 'java', '-jar', jar, '--lsp', '--url', url];
const child = spawn(command[0], command.slice(1), { stdio: ['pipe', 'pipe', 'inherit'], env: process.env });

let buffer = Buffer.alloc(0);
const pending = new Map();
const progress = [];

// Content-Length framing: a header block, a blank line, then a body of that many bytes.
child.stdout.on('data', chunk => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const at = buffer.indexOf('\r\n\r\n');
    if (at < 0) { return; }
    const match = /Content-Length:\s*(\d+)/i.exec(buffer.slice(0, at).toString('ascii'));
    if (!match) { throw new Error('record-tests: a message with no Content-Length header'); }
    const length = Number(match[1]);
    if (buffer.length < at + 4 + length) { return; }
    const message = JSON.parse(buffer.slice(at + 4, at + 4 + length).toString('utf8'));
    buffer = buffer.slice(at + 4 + length);
    dispatch(message);
  }
});

function dispatch(message) {
  if (message.id !== undefined && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) { reject(new Error(`${message.error.code}: ${message.error.message}`)); } else { resolve(message.result); }
  } else if (message.method === 'jawata/tests/progress') {
    progress.push(message.params);
  }
}

function frame(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
  child.stdin.write(body);
}

function request(id, method, params) {
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    frame({ jsonrpc: '2.0', id, method, params });
  });
}

const exited = new Promise(resolve => {
  child.on('exit', code => {
    for (const { reject } of pending.values()) { reject(new Error(`the bridge ended with exit code ${code} before it answered`)); }
    resolve(code);
  });
});

function classNamed(listed, qualifiedName) {
  const found = listed.find(cls => cls.scope && cls.scope.typeName === qualifiedName);
  if (!found) { throw new Error(`the engine lists no class ${qualifiedName}`); }
  return found;
}

function write(name, text) {
  fs.writeFileSync(path.join(folder, name), text);
}

async function main() {
  fs.mkdirSync(folder, { recursive: true });
  await request(1, 'initialize', {
    processId: null,
    rootUri: pathToFileURL(project).href,
    workspaceFolders: [{ uri: pathToFileURL(project).href, name: 'scratch' }],
    capabilities: {},
  });
  frame({ jsonrpc: '2.0', method: 'initialized', params: {} });

  const listed = await request(2, 'jawata/tests/list', {});
  const green = await request(3, 'jawata/tests/run', { scope: classNamed(listed, greenClass).scope, token: 'rec-1' });
  const red = await request(4, 'jawata/tests/run', { scope: classNamed(listed, redClass).scope, token: 'rec-2' });
  await request(5, 'shutdown', null);
  frame({ jsonrpc: '2.0', method: 'exit' });
  // closing the input is what the bridge takes as the end of the session; without it the bridge ends on its own (exit status 4)
  child.stdin.end();
  const code = await exited;

  write('list.json', `${JSON.stringify(listed, null, 2)}\n`);
  write('run-green.json', `${JSON.stringify(green, null, 2)}\n`);
  write('run-red.json', `${JSON.stringify(red, null, 2)}\n`);
  const gitHead = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD']).toString().trim();
  write('provenance.txt', [
    `jar: ${jar}`,
    `jarModified: ${fs.statSync(jar).mtime.toISOString()}`,
    `gitHead: ${gitHead}`,
    `recorded: ${new Date().toISOString()}`,
    `command: ${command.join(' ')}`,
    `project: ${project}`,
    `progress notifications: ${progress.length}`,
    `child exit: ${code}`,
    '',
  ].join('\n'));
  if (code !== 0) { process.exitCode = 1; }
}

main().catch(error => {
  console.error(`record-tests: ${error.message}`);
  child.kill();
  process.exitCode = 1;
});
