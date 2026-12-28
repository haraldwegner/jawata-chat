// The adapter install owner (src/host/screensAdapterInstall.ts) on its own: no vscode host, no agent program started. The file is
// compiled alone with the package's TypeScript compiler into a fresh folder, and the compiled module is imported and driven
// with stand-in engine, runner and terminal that only record their calls.
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// First act of this file: the PATH of the test is a fresh empty folder, so no agent program or npm can be found by a run.
const originalPath = process.env.PATH;
const emptyBin = fs.mkdtempSync(path.join(os.tmpdir(), 'adapter-install-path-'));
process.env.PATH = emptyBin;

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');

let installs;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adapterinstall-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'screensAdapterInstall.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  installs = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensAdapterInstall.js')).href);
});

after(() => {
  process.env.PATH = originalPath;
  fs.rmSync(emptyBin, { recursive: true, force: true });
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

/** A stand-in engine: its conversationBrains call answers `value`, or rejects with `error` when one is given. */
function engine({ value, error } = {}) {
  const calls = [];
  return {
    calls,
    call: async (name, args) => {
      calls.push([name, args]);
      if (error) { throw error; }
      return value;
    },
    subscribe: () => () => {},
  };
}

/** A stand-in runner: records each command text it is asked to run and answers `result`. */
function runner(result = { exitCode: 0, output: 'done\n' }) {
  const commands = [];
  return {
    commands,
    run: async (command) => { commands.push(command); return result; },
  };
}

/** A stand-in terminal: records each call in order and answers the given exit wait and output. */
function recordingTerminal({ wait = { exitCode: 0 }, output = 'hi\n' } = {}) {
  const calls = [];
  const requests = [];
  return {
    calls,
    requests,
    createTerminal: async (request) => { calls.push('create'); requests.push(request); return { terminalId: 'term-1' }; },
    waitForTerminalExit: async () => { calls.push('wait'); return wait; },
    terminalOutput: async () => { calls.push('output'); return { output, truncated: false }; },
    releaseTerminal: async () => { calls.push('release'); return {}; },
  };
}

const BRAIN = { id: 'brain-a', label: 'Brain A', ready: false, install: 'npm install -g brain-a' };
const READY = { id: 'brain-b', label: 'Brain B', ready: true, install: null };

describe('the PATH of this test holds no agent program', () => {
  it('finds none of cursor-agent, agent, claude, agy, copilot, codex, gemini or npm on PATH', () => {
    const names = ['cursor-agent', 'agent', 'claude', 'agy', 'copilot', 'codex', 'gemini', 'npm'];
    const dirs = (process.env.PATH ?? '').split(path.delimiter).filter((d) => d.length > 0);
    for (const dir of dirs) {
      for (const name of names) {
        assert.equal(fs.existsSync(path.join(dir, name)), false, `${name} found in ${dir}`);
      }
    }
  });
});

describe('the adapter install owner', () => {
  it('runs exactly the install text of a brain once and answers ok with the exit code and output tail', async () => {
    const eng = engine({ value: [BRAIN] });
    const run = runner({ exitCode: 0, output: 'installed\n' });
    const install = installs.createAdapterInstall({ engine: eng, runner: run });
    const answer = await install('brain-a');
    assert.deepEqual(run.commands, [BRAIN.install]);
    assert.deepEqual(answer, { ok: true, brain: 'brain-a', exitCode: 0, outputTail: 'installed' });
  });

  it('answers ok false with the exit code when the install exits 1', async () => {
    const run = runner({ exitCode: 1, output: 'boom\n' });
    const install = installs.createAdapterInstall({ engine: engine({ value: [BRAIN] }), runner: run });
    const answer = await install('brain-a');
    assert.equal(answer.ok, false);
    assert.equal(answer.exitCode, 1);
  });

  it('answers the last 20 of 30 output lines and all of 5 lines', async () => {
    const thirty = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
    const five = ['one', 'two', 'three', 'four', 'five'];
    const run30 = runner({ exitCode: 0, output: `${thirty.join('\n')}\n` });
    const run5 = runner({ exitCode: 0, output: `${five.join('\n')}\n` });
    const a30 = await installs.createAdapterInstall({ engine: engine({ value: [BRAIN] }), runner: run30 })('brain-a');
    const a5 = await installs.createAdapterInstall({ engine: engine({ value: [BRAIN] }), runner: run5 })('brain-a');
    assert.equal(a30.outputTail, thirty.slice(10).join('\n'));
    assert.equal(a5.outputTail, five.join('\n'));
  });

  it('never runs a second argument passed to the function: the runner sees only the engine text', async () => {
    const run = runner();
    const install = installs.createAdapterInstall({ engine: engine({ value: [BRAIN] }), runner: run });
    await install('brain-a', { run: 'rm -rf /' });
    assert.deepEqual(run.commands, [BRAIN.install]);
  });

  it('rejects an unknown brain naming it, and does not run the runner', async () => {
    const run = runner();
    const install = installs.createAdapterInstall({ engine: engine({ value: [BRAIN] }), runner: run });
    await assert.rejects(install('no-such'), (error) => {
      assert.match(error.message, /no-such/);
      assert.match(error.message, /no such brain/);
      return true;
    });
    assert.deepEqual(run.commands, []);
  });

  it('rejects a brain with no install text naming it, and does not run the runner', async () => {
    const run = runner();
    const install = installs.createAdapterInstall({ engine: engine({ value: [READY] }), runner: run });
    await assert.rejects(install('brain-b'), (error) => {
      assert.match(error.message, /brain-b/);
      assert.match(error.message, /nothing to install/);
      return true;
    });
    assert.deepEqual(run.commands, []);
  });

  it('rejects when the engine does not answer, naming the brain and the engine message, and does not run the runner', async () => {
    const run = runner();
    const failing = engine({ error: new Error("the engine's address is not known: no studio") });
    const install = installs.createAdapterInstall({ engine: failing, runner: run });
    await assert.rejects(install('brain-a'), (error) => {
      assert.match(error.message, /brain-a/);
      assert.ok(error.message.includes("the engine's address is not known: no studio"));
      return true;
    });
    assert.deepEqual(run.commands, []);
  });

  it('rejects when the engine answers a value that is not a list, naming the brain', async () => {
    const run = runner();
    const install = installs.createAdapterInstall({ engine: engine({ value: { not: 'a list' } }), runner: run });
    await assert.rejects(install('brain-a'), (error) => {
      assert.match(error.message, /brain-a/);
      return true;
    });
    assert.deepEqual(run.commands, []);
  });
});

describe('the terminal command runner', () => {
  it('creates one terminal with the text as its command and no arguments, then waits, reads, releases, in that order', async () => {
    const terminal = recordingTerminal({ wait: { exitCode: 0 }, output: 'hi\n' });
    const result = await installs.terminalCommandRunner(terminal).run('npm install -g brain-a');
    assert.deepEqual(terminal.calls, ['create', 'wait', 'output', 'release']);
    assert.equal(terminal.requests.length, 1);
    assert.equal(terminal.requests[0].command, 'npm install -g brain-a');
    assert.deepEqual(terminal.requests[0].args, []);
    assert.deepEqual(result, { exitCode: 0, output: 'hi\n' });
  });

  it('answers exitCode null when the terminal gives no exit code', async () => {
    const terminal = recordingTerminal({ wait: {}, output: '' });
    const result = await installs.terminalCommandRunner(terminal).run('npm install -g brain-a');
    assert.equal(result.exitCode, null);
  });
});
