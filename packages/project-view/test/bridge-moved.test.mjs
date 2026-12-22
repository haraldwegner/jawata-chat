// The project bridge (src/project-bridge.ts) on its own: no vscode host. The bridge is compiled alone with the package's
// TypeScript compiler into a fresh folder, and the compiled module is imported.
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');

let bridge;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'project-bridge.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  bridge = await import(pathToFileURL(path.join(outDir, 'project-view', 'src', 'project-bridge.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

/** Lets the bridge's promise chains finish before the posted messages are read. */
const settle = () => new Promise(resolve => setTimeout(resolve, 5));

/** A fake ProjectSource: each call is logged; the snapshot and command answers come from the state; the change listeners are kept for firing. */
function fakeSource(over = {}) {
  const log = { snapshots: 0, commands: [], prompts: [], opened: [], listeners: [], unsubscribes: 0 };
  const state = {
    snapshot: async () => ({ format: 1, fileState: 'clean' }),
    command: async () => ({ ok: true }),
  };
  const source = {
    snapshot: () => { log.snapshots++; return state.snapshot(); },
    onChanged: listener => {
      log.listeners.push(listener);
      return () => { log.unsubscribes++; };
    },
    command: command => { log.commands.push(command); return state.command(command); },
    prompt: text => { log.prompts.push(text); },
    open: p => { log.opened.push(p); },
    ...over,
  };
  return { source, log, state };
}

/** Starts a bridge over the fake source; the posted messages are kept in order. */
function start(source) {
  const posted = [];
  const made = bridge.createProjectBridge(source, message => { posted.push(message); });
  return { made, posted };
}

const snap = { format: 1, fileState: 'clean' };

describe('project bridge', () => {
  it('a snapshot request answers with the same id and the source snapshot', async () => {
    const { source, state } = fakeSource();
    state.snapshot = async () => snap;
    const { made, posted } = start(source);
    made.handle({ type: 'snapshot', id: 7 });
    await settle();
    assert.deepEqual(posted, [{ type: 'snapshot', id: 7, snapshot: snap }]);
  });

  it('a rejected snapshot answers with the error message and the same id', async () => {
    const { source, state } = fakeSource();
    state.snapshot = async () => { throw new Error('the engine is not connected'); };
    const { made, posted } = start(source);
    made.handle({ type: 'snapshot', id: 8 });
    await settle();
    assert.deepEqual(posted, [{ type: 'snapshot', id: 8, error: 'the engine is not connected' }]);
  });

  it('a command is passed to source.command and its result is posted with the same id', async () => {
    const { source, log, state } = fakeSource();
    state.command = async () => ({ ok: true });
    const { made, posted } = start(source);
    const command = { name: 'mark', arguments: { sprint: '28i', stage: '1.8b' } };
    made.handle({ type: 'command', id: 9, command });
    await settle();
    assert.deepEqual(log.commands, [command]);
    assert.deepEqual(posted, [{ type: 'command', id: 9, result: { ok: true } }]);
  });

  it('a rejected command is posted as a refusal with the message', async () => {
    const { source, state } = fakeSource();
    state.command = async () => { throw new Error('the record is closed'); };
    const { made, posted } = start(source);
    made.handle({ type: 'command', id: 10, command: { name: 'approve_plan', arguments: { sprint: '28i' } } });
    await settle();
    assert.deepEqual(posted, [{ type: 'command', id: 10, result: { ok: false, refused: 'the record is closed' } }]);
  });

  it('an open passes through to the source and posts nothing; a prompt message no longer exists: it is unknown and the source\'s prompt is not called', async () => {
    const { source, log } = fakeSource();
    const { made, posted } = start(source);
    made.handle({ type: 'prompt', text: 'go on' });
    made.handle({ type: 'open', path: '/work/plan.md' });
    await settle();
    assert.deepEqual(log.prompts, [], 'the page has no prompt channel any more');
    assert.deepEqual(log.opened, ['/work/plan.md']);
    assert.deepEqual(posted, []);
  });

  it('a plans-folder answer the host tells through the source is posted as plansFolderAnswer with its path and refusal, and nothing after dispose', async () => {
    const heard = [];
    let unsubscribed = 0;
    const { source } = fakeSource({ onPlansFolderAnswer: listener => { heard.push(listener); return () => { unsubscribed++; }; } });
    const { made, posted } = start(source);
    assert.equal(heard.length, 1, 'the bridge listens once');
    heard[0]({ path: '/x/other-plans', refusal: 'a run is open: the engine refuses the move' });
    assert.deepEqual(posted, [{ type: 'plansFolderAnswer', answer: { path: '/x/other-plans', refusal: 'a run is open: the engine refuses the move' } }]);
    made.dispose();
    assert.equal(unsubscribed, 1);
    heard[0]({ path: '/x/late', refusal: 'late' });
    assert.equal(posted.length, 1, 'nothing is posted after dispose');
  });

  it('each change of the source posts one changed message', async () => {
    const { source, log } = fakeSource();
    const { posted } = start(source);
    assert.equal(log.listeners.length, 1);
    log.listeners[0]();
    log.listeners[0]();
    assert.deepEqual(posted, [{ type: 'changed' }, { type: 'changed' }]);
  });

  it('after dispose a change posts nothing, a request posts nothing and the source is unsubscribed', async () => {
    const { source, log, state } = fakeSource();
    state.snapshot = async () => snap;
    const { made, posted } = start(source);
    made.dispose();
    assert.equal(log.unsubscribes, 1);
    log.listeners[0]();
    made.handle({ type: 'snapshot', id: 11 });
    made.handle({ type: 'command', id: 12, command: { name: 'run' } });
    await settle();
    assert.deepEqual(posted, []);
    assert.deepEqual(log.commands, []);
    assert.equal(log.snapshots, 0);
  });

  it('an unknown message type does nothing', async () => {
    const { source, log } = fakeSource();
    const { made, posted } = start(source);
    made.handle({ type: 'nonsense', id: 13 });
    await settle();
    assert.deepEqual(posted, []);
    assert.equal(log.snapshots, 0);
    assert.deepEqual(log.commands, []);
    assert.deepEqual(log.prompts, []);
    assert.deepEqual(log.opened, []);
  });

  it('a choosePlansFolder message makes one call of the source member and posts chosen with its id and path', async () => {
    let calls = 0;
    const { source } = fakeSource({ choosePlansFolder: async () => { calls++; return '/plans'; } });
    const { made, posted } = start(source);
    made.handle({ type: 'choosePlansFolder', id: 21 });
    await settle();
    assert.equal(calls, 1);
    assert.deepEqual(posted, [{ type: 'chosen', id: 21, path: '/plans' }]);
  });

  it('a choosePlansFolder message posts the answer of the source unchanged: a path with no refusal, a path with a refusal, and null', async () => {
    const answers = [{ path: '/p/plans', refusal: null }, { path: '/p/plans', refusal: 'a run exists' }, null];
    for (const [index, answer] of answers.entries()) {
      const { source } = fakeSource({ choosePlansFolder: async () => answer });
      const { made, posted } = start(source);
      made.handle({ type: 'choosePlansFolder', id: 40 + index });
      await settle();
      assert.deepEqual(posted, [{ type: 'chosen', id: 40 + index, path: answer }]);
    }
  });

  it('a chooseFile message makes one call of the source member with its title and posts chosen with its id and path', async () => {
    const titles = [];
    const { source } = fakeSource({ chooseFile: async title => { titles.push(title); return '/notes.md'; } });
    const { made, posted } = start(source);
    made.handle({ type: 'chooseFile', id: 22, title: 'Pick' });
    await settle();
    assert.deepEqual(titles, ['Pick']);
    assert.deepEqual(posted, [{ type: 'chosen', id: 22, path: '/notes.md' }]);
  });

  it('a chooser message with no such member on the source posts chosen with a null path', async () => {
    const { source } = fakeSource();
    const { made, posted } = start(source);
    made.handle({ type: 'choosePlansFolder', id: 23 });
    made.handle({ type: 'chooseFile', id: 24, title: 'Pick' });
    await settle();
    assert.deepEqual(posted, [{ type: 'chosen', id: 23, path: null }, { type: 'chosen', id: 24, path: null }]);
  });

  it('a chooser call that rejects posts chosen with a null path', async () => {
    const { source } = fakeSource({ chooseFile: async () => { throw new Error('the dialog failed'); } });
    const { made, posted } = start(source);
    made.handle({ type: 'chooseFile', id: 25, title: 'Pick' });
    await settle();
    assert.deepEqual(posted, [{ type: 'chosen', id: 25, path: null }]);
  });

  it('after dispose a chooser message posts nothing and calls no member', async () => {
    let calls = 0;
    const { source } = fakeSource({ choosePlansFolder: async () => { calls++; return '/plans'; } });
    const { made, posted } = start(source);
    made.dispose();
    made.handle({ type: 'choosePlansFolder', id: 26 });
    await settle();
    assert.deepEqual(posted, []);
    assert.equal(calls, 0);
  });
});
