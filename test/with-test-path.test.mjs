// The launcher build/with-test-path.sh runs a command with a stand-in folder of /tmp links plus /usr/bin:/bin on the PATH, and
// JAWATA_TEST_RUN=1 in its environment, so a test never reaches a real agent program (main's rule 2026-12-26). The stand-in folder is
// set to a scratch folder here through JAWATA_TEST_PATH_FOLDER, so the test never writes the shared /tmp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'build', 'with-test-path.sh');
const WANTED_LINKS = ['node', 'npm', 'npx', 'java', 'python3', 'git'];
const KNOWN_AGENTS = ['cursor-agent', 'claude', 'claude-agent-acp', 'agy', 'copilot', 'codex'];
// The folder of the Node running these tests: an outer PATH set by a test carries it, so the launcher finds the Node of .nvmrc
// also where it is not under ~/.nvm (a GitHub runner keeps it in /opt/hostedtoolcache). The launcher replaces the PATH before the
// command runs, so this folder never reaches the command.
const NODE_DIR = path.dirname(process.execPath);

/** A fresh scratch folder for one test, holding the stand-in folder that the launcher builds. */
function scratch(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `withtestpath-${label}-`));
  return { dir, folder: path.join(dir, 'stand-in') };
}

/** Runs the launcher with the given command words, the stand-in folder set to the scratch one, and an optional outer PATH. */
function launch(folder, words, outerPath) {
  const env = { ...process.env, JAWATA_TEST_PATH_FOLDER: folder };
  if (outerPath !== undefined) { env.PATH = outerPath; }
  return spawnSync('bash', [SCRIPT, ...words], { encoding: 'utf8', env, cwd: ROOT });
}

test('the command sees exactly the stand-in folder, /usr/bin and /bin on its PATH', () => {
  const s = scratch('path');
  try {
    const run = launch(s.folder, ['sh', '-c', 'echo $PATH']);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, `${s.folder}:/usr/bin:/bin\n`);
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('the command has JAWATA_TEST_RUN set to 1', () => {
  const s = scratch('flag');
  try {
    const run = launch(s.folder, ['sh', '-c', 'echo $JAWATA_TEST_RUN']);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, '1\n');
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('a fake cursor-agent in a local-bin folder first on the outer PATH is not found', () => {
  const s = scratch('agent');
  try {
    const bin = path.join(s.dir, '.local', 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'cursor-agent'), '#!/bin/sh\nexit 0\n');
    fs.chmodSync(path.join(bin, 'cursor-agent'), 0o755);
    // bash, not sh: on this machine sh is dash, whose command -v answers 127 for a name it does not find; bash answers 1.
    const run = launch(s.folder, ['bash', '-c', 'command -v cursor-agent'], `${bin}:${NODE_DIR}:/usr/bin:/bin`);
    assert.equal(run.status, 1, `expected not found, got ${run.status}: ${run.stdout}${run.stderr}`);
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('node run through the launcher has the major version written in .nvmrc', () => {
  const s = scratch('node');
  try {
    const wanted = fs.readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').replace(/[^0-9.]/g, '').split('.')[0];
    const run = launch(s.folder, ['node', '--version']);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trim().replace(/^v/, '').split('.')[0], wanted);
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('the stand-in folder holds links only with the six wanted names, none a known agent program', () => {
  const s = scratch('links');
  try {
    launch(s.folder, ['true']);
    const names = fs.readdirSync(s.folder);
    for (const name of names) {
      assert.ok(WANTED_LINKS.includes(name), `unexpected link ${name}`);
      assert.ok(!KNOWN_AGENTS.includes(name), `a known agent program is linked: ${name}`);
    }
    assert.ok(names.includes('node'), `node is not linked: ${names.join(', ')}`);
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('every link in the stand-in folder resolves to an existing file', () => {
  const s = scratch('resolve');
  try {
    launch(s.folder, ['true']);
    for (const name of fs.readdirSync(s.folder)) {
      const target = path.join(s.folder, name);
      assert.ok(fs.statSync(target).isFile(), `${name} does not resolve to a file`);
    }
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('a command that exits 7 makes the launcher exit 7', () => {
  const s = scratch('exit7');
  try {
    const run = launch(s.folder, ['sh', '-c', 'exit 7']);
    assert.equal(run.status, 7, run.stderr);
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('NODE_OPTIONS through the launcher carries --require and the absolute path of the guard', () => {
  const s = scratch('nodeopts');
  try {
    const run = launch(s.folder, ['sh', '-c', 'echo $NODE_OPTIONS']);
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.stdout.includes('--require'), run.stdout);
    assert.ok(run.stdout.includes(path.join(ROOT, 'build', 'test-agent-guard.cjs')), run.stdout);
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('node through the launcher calling spawnSync("cursor-agent") fails with the refusal, a fake on the outer .local/bin notwithstanding', () => {
  const s = scratch('nodeagent');
  try {
    const bin = path.join(s.dir, '.local', 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'cursor-agent'), '#!/bin/sh\necho fake-agent-ok\n');
    fs.chmodSync(path.join(bin, 'cursor-agent'), 0o755);
    const run = launch(
      s.folder,
      ['node', '-e', "require('child_process').spawnSync('cursor-agent', { encoding: 'utf8' });"],
      `${bin}:${NODE_DIR}:/usr/bin:/bin`,
    );
    assert.notEqual(run.status, 0, `the start should be refused: ${run.stdout}`);
    assert.ok(run.stderr.includes('A test run refuses to start the agent program'), run.stderr);
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});

test('no command gives a usage line and exit 2', () => {
  const s = scratch('usage');
  try {
    const run = launch(s.folder, []);
    assert.equal(run.status, 2);
    assert.match(run.stdout + run.stderr, /usage: build\/with-test-path\.sh/);
  } finally {
    fs.rmSync(s.dir, { recursive: true, force: true });
  }
});
