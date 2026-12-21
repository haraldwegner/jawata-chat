// The project plug (src/project-plug.ts) on its own: no vscode host. The source is compiled alone with the package's
// TypeScript compiler into a fresh folder, and the compiled module is imported. The three moved sources live in project-view now:
// no file under packages/vscode/src defines them, and the built package exports each one.
import { before, after, describe, it, test } from 'node:test';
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

const vscodeSrc = new URL('../../vscode/src/', import.meta.url);
const definition = /function (createProjectSource|createProjectBridge|createProxySource)\b/;

test('no file under packages/vscode/src defines the three moved functions, and the package exports each one', async () => {
  const defined = fs.readdirSync(vscodeSrc, { recursive: true })
    .filter(f => /\.ts$/.test(String(f)))
    .filter(f => definition.test(fs.readFileSync(new URL(String(f), vscodeSrc), 'utf8')))
    .map(String);
  assert.deepEqual(defined, []);

  const exported = await import('../dist/index.js');
  for (const name of ['createProjectSource', 'createProjectBridge', 'createProxySource']) {
    assert.equal(typeof exported[name], 'function', `${name} is exported from project-view`);
  }
});

let plug;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plug-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'project-plug.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  plug = await import(pathToFileURL(path.join(outDir, 'project-view', 'src', 'project-plug.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Fake deps: request answers by the state's answer function; the subscription's listener is kept for firing. */
function fakeDeps(over = {}) {
  const log = { requests: [], opened: [], subscribes: 0, disposes: 0, updateListeners: [] };
  const state = { connected: true, active: 'sess-1', answer: () => ({ ok: true }) };
  const deps = {
    request: async (method, params) => {
      log.requests.push({ method, params });
      return state.answer(method, params);
    },
    isConnected: () => state.connected,
    activeSessionId: () => state.active,
    onSessionUpdate: listener => {
      log.subscribes++;
      log.updateListeners.push(listener);
      return { dispose() { log.disposes++; } };
    },
    open: p => { log.opened.push(p); },
    waitMs: 200,
    pollMs: 5,
    ...over,
  };
  return { deps, log, state };
}

const newsNotification = {
  sessionId: 'sess-1',
  update: { sessionUpdate: 'session_info_update', _meta: { 'jawata/project': { changed: true } } },
};

describe('project plug', () => {
  it('snapshot sends _jawata/project/snapshot once and answers the engine\'s parsed snapshot', async () => {
    const { deps, log, state } = fakeDeps();
    const snap = { format: 1, fileState: 'clean' };
    state.answer = () => snap;
    const src = plug.createProjectSource(deps);
    assert.deepEqual(await src.snapshot(), snap);
    assert.deepEqual(log.requests.map(r => r.method), ['_jawata/project/snapshot']);
  });

  it('snapshot while not connected sends nothing until isConnected turns true, then sends once', async () => {
    const { deps, log, state } = fakeDeps({ waitMs: 1000 });
    state.connected = false;
    state.answer = () => ({ format: 1 });
    const src = plug.createProjectSource(deps);
    const pending = src.snapshot();
    await sleep(15);
    assert.equal(log.requests.length, 0);
    state.connected = true;
    await pending;
    assert.deepEqual(log.requests.map(r => r.method), ['_jawata/project/snapshot']);
  });

  it('snapshot rejects with the plain message when the wait ends and sends nothing', async () => {
    const { deps, log, state } = fakeDeps({ waitMs: 40 });
    state.connected = false;
    const src = plug.createProjectSource(deps);
    await assert.rejects(src.snapshot(), { message: 'The chat is not connected to the engine yet.' });
    assert.equal(log.requests.length, 0);
  });

  it('command mark is sent as {name, arguments} and answers {ok:true}', async () => {
    const { deps, log } = fakeDeps();
    const src = plug.createProjectSource(deps);
    const answer = await src.command({ name: 'mark', arguments: { sprint: '28i', stage: '1.8b' } });
    assert.deepEqual(answer, { ok: true });
    assert.deepEqual(log.requests, [{
      method: '_jawata/project/command',
      params: { name: 'mark', arguments: { sprint: '28i', stage: '1.8b' } },
    }]);
  });

  it('command run carries the active sessionId and no arguments', async () => {
    const { deps, log } = fakeDeps();
    const src = plug.createProjectSource(deps);
    const answer = await src.command({ name: 'run' });
    assert.deepEqual(answer, { ok: true });
    assert.deepEqual(log.requests, [{
      method: '_jawata/project/command',
      params: { name: 'run', sessionId: 'sess-1' },
    }]);
    assert.equal('arguments' in log.requests[0].params, false);
  });

  it('a command without arguments is sent without an arguments key', async () => {
    const { deps, log } = fakeDeps();
    const src = plug.createProjectSource(deps);
    assert.deepEqual(await src.command({ name: 'retry_push' }), { ok: true });
    assert.deepEqual(log.requests[0], { method: '_jawata/project/command', params: { name: 'retry_push' } });
    assert.equal('arguments' in log.requests[0].params, false);
    await src.command({ name: 'mark', arguments: { sprint: 's', stage: '1' } });
    assert.deepEqual(log.requests[1], { method: '_jawata/project/command', params: { name: 'mark', arguments: { sprint: 's', stage: '1' } } });
  });

  it('command run with no active session answers refused without sending', async () => {
    const { deps, log, state } = fakeDeps();
    state.active = null;
    const src = plug.createProjectSource(deps);
    assert.deepEqual(await src.command({ name: 'run' }), { ok: false, refused: 'No chat session is open.' });
    assert.equal(log.requests.length, 0);
  });

  it('an engine {ok:false, refused} is passed on', async () => {
    const { deps, state } = fakeDeps();
    state.answer = () => ({ ok: false, refused: 'the record is closed' });
    const src = plug.createProjectSource(deps);
    assert.deepEqual(await src.command({ name: 'close_plan', arguments: { plan: 'P1' } }),
      { ok: false, refused: 'the record is closed' });
  });

  it('an engine answer with said and sprintsLeftBehind is passed on', async () => {
    const { deps, state } = fakeDeps();
    state.answer = () => ({ ok: true, said: 'S', sprintsLeftBehind: 2 });
    const src = plug.createProjectSource(deps);
    assert.deepEqual(await src.command({ name: 'run' }), { ok: true, said: 'S', sprintsLeftBehind: 2 });
  });

  it('an engine {ok:true} with no said keys gives exactly {ok:true}', async () => {
    const { deps, state } = fakeDeps();
    state.answer = () => ({ ok: true });
    const src = plug.createProjectSource(deps);
    assert.deepEqual(await src.command({ name: 'run' }), { ok: true });
  });

  it('a rejected request answers {ok:false, refused: its message}', async () => {
    const { deps, state } = fakeDeps();
    state.answer = () => { throw new Error('the engine is busy'); };
    const src = plug.createProjectSource(deps);
    assert.deepEqual(await src.command({ name: 'approve_plan', arguments: { sprint: '28i' } }),
      { ok: false, refused: 'the engine is busy' });
  });

  it('a session_info_update with _meta jawata/project changed calls the listener once', async () => {
    const { deps, log } = fakeDeps();
    const src = plug.createProjectSource(deps);
    let count = 0;
    src.onChanged(() => { count++; });
    log.updateListeners.at(-1)(newsNotification);
    assert.equal(count, 1);
  });

  it('the flag only at the notification top-level _meta does not call the listener', async () => {
    const { deps, log } = fakeDeps();
    const src = plug.createProjectSource(deps);
    let count = 0;
    src.onChanged(() => { count++; });
    log.updateListeners.at(-1)({
      sessionId: 'sess-1',
      update: { sessionUpdate: 'session_info_update' },
      _meta: { 'jawata/project': { changed: true } },
    });
    assert.equal(count, 0);
  });

  it('a session_info_update without the flag and an agent_message_chunk do not call the listener', async () => {
    const { deps, log } = fakeDeps();
    const src = plug.createProjectSource(deps);
    let count = 0;
    src.onChanged(() => { count++; });
    const fire = log.updateListeners.at(-1);
    fire({ sessionId: 'sess-1', update: { sessionUpdate: 'session_info_update' }, _meta: {} });
    fire({ sessionId: 'sess-1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } } });
    assert.equal(count, 0);
  });

  it('unsubscribing stops the listener and disposes the subscription once none is left', async () => {
    const { deps, log } = fakeDeps();
    const src = plug.createProjectSource(deps);
    let count = 0;
    const off = src.onChanged(() => { count++; });
    assert.equal(log.subscribes, 1);
    off();
    assert.equal(log.disposes, 1);
    log.updateListeners.at(-1)(newsNotification);
    assert.equal(count, 0);
  });

  it('open passes through to the host, and the plug has no prompt channel', () => {
    const { deps, log } = fakeDeps();
    const src = plug.createProjectSource(deps);
    src.open('/work/plan.md');
    assert.deepEqual(log.opened, ['/work/plan.md']);
    assert.equal('prompt' in src, false);
  });

  it('plansFolderAnswered, which the host calls, tells every plans-folder listener the answer once; the unsubscribe stops only that listener', () => {
    const { deps } = fakeDeps();
    const src = plug.createProjectSource(deps);
    const seen = [];
    const stopFirst = src.onPlansFolderAnswer(answer => { seen.push(['first', answer]); });
    src.onPlansFolderAnswer(answer => { seen.push(['second', answer]); });
    const answer = { path: '/x/other-plans', refusal: 'a run is open' };
    src.plansFolderAnswered(answer);
    assert.deepEqual(seen, [['first', answer], ['second', answer]]);
    stopFirst();
    seen.length = 0;
    src.plansFolderAnswered(answer);
    assert.deepEqual(seen, [['second', answer]]);
  });

  it('a plug built without a chooser has neither choosePlansFolder nor chooseFile', () => {
    const { deps } = fakeDeps();
    const src = plug.createProjectSource(deps);
    assert.equal('choosePlansFolder' in src, false);
    assert.equal('chooseFile' in src, false);
  });

  it('choosePlansFolder answers the dep\'s answer unchanged: a path with no refusal, a path with a refusal, and null', async () => {
    const answers = [{ path: '/p/plans', refusal: null }, { path: '/p/plans', refusal: 'a run exists' }, null];
    for (const answer of answers) {
      const { deps } = fakeDeps({ choosePlansFolder: async () => answer });
      const src = plug.createProjectSource(deps);
      assert.deepEqual(await src.choosePlansFolder(), answer);
    }
  });

  it('with the choosers each is offered and answers the dep\'s answer unchanged, chooseFile passing its title', async () => {
    const titles = [];
    const { deps } = fakeDeps({
      choosePlansFolder: async () => '/plans',
      chooseFile: async title => { titles.push(title); return title === 'Cancel me' ? null : '/notes.md'; },
    });
    const src = plug.createProjectSource(deps);
    assert.equal(await src.choosePlansFolder(), '/plans');
    assert.equal(await src.chooseFile('Pick'), '/notes.md');
    assert.equal(await src.chooseFile('Cancel me'), null);
    assert.deepEqual(titles, ['Pick', 'Cancel me']);
  });

  it('changed() calls every registered listener once', () => {
    const { deps } = fakeDeps();
    const src = plug.createProjectSource(deps);
    let a = 0;
    let b = 0;
    src.onChanged(() => { a++; });
    src.onChanged(() => { b++; });
    src.changed();
    assert.equal(a, 1);
    assert.equal(b, 1);
  });

  it('changed() does not call a listener that has been unsubscribed', () => {
    const { deps } = fakeDeps();
    const src = plug.createProjectSource(deps);
    let calls = 0;
    const stop = src.onChanged(() => { calls++; });
    stop();
    src.changed();
    assert.equal(calls, 0);
  });

  it('changed() with no listener does nothing and throws nothing', () => {
    const { deps } = fakeDeps();
    const src = plug.createProjectSource(deps);
    assert.doesNotThrow(() => src.changed());
  });

  it('changed() sends no request to the engine by itself', () => {
    const { deps, log } = fakeDeps();
    const src = plug.createProjectSource(deps);
    src.onChanged(() => {});
    src.changed();
    assert.equal(log.requests.length, 0);
  });
});
