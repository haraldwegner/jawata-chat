// The recorder of the extension host (src/host/screensRecorder.ts) on its own, with the adapter it feeds (src/host/screensAdapter.ts):
// no vscode host, no studio-screens. The two files are compiled together with the package's TypeScript compiler into a fresh folder,
// the compiled modules are imported, and the owners are stubs that record what they receive.
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PORT_CALLS, PORT_EVENTS } from '@jawata/screens-port';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
const host = path.join(pkgRoot, 'src', 'host');
const SOURCES = ['screensRecorder.ts', 'screensAdapter.ts'];
const ANSWER_FILE = '/tmp/x/answers.json';

let outDir;
let rec;
let adapterModule;

// The answer a stub owner gives for a name: an object with three top-level keys and one nested key.
const answerFor = (name) => ({ from: name, count: 2, inner: { deep: name } });

// A stub owner: records every call it receives and answers with answerFor(name), or rejects with rejectWith when it is set.
function makeOwner() {
  const owner = { seen: [], subscribed: [], unsubscribe: () => {}, rejectWith: null };
  owner.call = (name, args) => {
    owner.seen.push({ name, args });
    if (owner.rejectWith) return Promise.reject(owner.rejectWith);
    return Promise.resolve(answerFor(name));
  };
  owner.subscribe = (event, handler) => {
    owner.subscribed.push({ event, handler });
    return owner.unsubscribe;
  };
  return owner;
}

// The host stub also answers the at-once calls, at once and not as a promise.
function makeHostStub() {
  const stub = makeOwner();
  stub.callNow = (name, args) => {
    stub.seen.push({ name, args });
    if (stub.rejectWith) throw stub.rejectWith;
    return answerFor(name);
  };
  return stub;
}

// A stand-in for the recorder's AnswersIo: records the folders and the files it is asked to make and write.
function fakeIo() {
  const io = {
    dirs: [],
    writes: [],
    failWrite: false,
    makeDir(folder) {
      io.dirs.push(folder);
    },
    writeFile(file, text) {
      if (io.failWrite) throw new Error('disk full');
      io.writes.push({ file, text });
    },
  };
  return io;
}

const lastWritten = (io) => JSON.parse(io.writes[io.writes.length - 1].text);

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screensrecorder-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, ...SOURCES.map((f) => path.join(host, f)),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  rec = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensRecorder.js')).href);
  adapterModule = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensAdapter.js')).href);
});

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

describe('screensRecorder', () => {
  it('a call through each recorded owner reaches the underlying owner once with the same name and args and returns its answer', async () => {
    const io = fakeIo();
    const sink = rec.createAnswersFile(ANSWER_FILE, io);
    const engine = makeOwner();
    const manager = makeOwner();
    const hostOwner = makeHostStub();
    const owners = rec.recordScreensOwners({ engine, manager, host: hostOwner }, sink);
    const a = await owners.engine.call('seatsView', ['w1', 2]);
    const b = await owners.manager.call('workflowView', ['x']);
    const c = await owners.host.call('theme', []);
    const d = owners.host.callNow('editorTheme', []);
    assert.deepEqual(a, answerFor('seatsView'));
    assert.deepEqual(b, answerFor('workflowView'));
    assert.deepEqual(c, answerFor('theme'));
    assert.deepEqual(d, answerFor('editorTheme'));
    assert.deepEqual(engine.seen, [{ name: 'seatsView', args: ['w1', 2] }]);
    assert.deepEqual(manager.seen, [{ name: 'workflowView', args: ['x'] }]);
    assert.deepEqual(hostOwner.seen, [{ name: 'theme', args: [] }, { name: 'editorTheme', args: [] }]);
  });

  it('an answered call is recorded as source and ok true with the answer, source engine for the engine, studio for the manager, host for the host', async () => {
    const io = fakeIo();
    const sink = rec.createAnswersFile(ANSWER_FILE, io);
    const owners = rec.recordScreensOwners({ engine: makeOwner(), manager: makeOwner(), host: makeHostStub() }, sink);
    await owners.engine.call('seatsView', []);
    let map = lastWritten(io);
    assert.deepEqual(map.seatsView, { source: 'engine', ok: true, answer: answerFor('seatsView') });
    await owners.manager.call('workflowView', []);
    map = lastWritten(io);
    assert.deepEqual(map.workflowView, { source: 'studio', ok: true, answer: answerFor('workflowView') });
    await owners.host.call('theme', []);
    map = lastWritten(io);
    assert.deepEqual(map.theme, { source: 'host', ok: true, answer: answerFor('theme') });
    owners.host.callNow('editorTheme', []);
    map = lastWritten(io);
    assert.deepEqual(map.editorTheme, { source: 'host', ok: true, answer: answerFor('editorTheme') });
    assert.equal(map.seatsView.answer.inner.deep, 'seatsView');
  });

  it('a rejected call is recorded as source and ok false with the message, and the very same Error reaches the caller', async () => {
    const io = fakeIo();
    const sink = rec.createAnswersFile(ANSWER_FILE, io);
    const engine = makeOwner();
    const owners = rec.recordScreensOwners({ engine, manager: makeOwner(), host: makeHostStub() }, sink);
    const err = new Error('boom');
    engine.rejectWith = err;
    await assert.rejects(owners.engine.call('seatsView', []), (e) => e === err);
    const map = lastWritten(io);
    assert.deepEqual(map.seatsView, { source: 'engine', ok: false, error: 'boom' });
  });

  it('a second call of the same name replaces the first entry', async () => {
    const io = fakeIo();
    const sink = rec.createAnswersFile(ANSWER_FILE, io);
    const engine = makeOwner();
    const owners = rec.recordScreensOwners({ engine, manager: makeOwner(), host: makeHostStub() }, sink);
    await owners.engine.call('seatsView', []);
    engine.rejectWith = new Error('second');
    await assert.rejects(owners.engine.call('seatsView', []));
    const map = lastWritten(io);
    assert.deepEqual(map.seatsView, { source: 'engine', ok: false, error: 'second' });
    assert.equal(Object.keys(map).filter((k) => k === 'seatsView').length, 1);
  });

  it('after a call the io has been asked to make the folder of the path and to write the path with the map as indented JSON and one newline', async () => {
    const io = fakeIo();
    const sink = rec.createAnswersFile(ANSWER_FILE, io);
    const owners = rec.recordScreensOwners({ engine: makeOwner(), manager: makeOwner(), host: makeHostStub() }, sink);
    await owners.engine.call('seatsView', []);
    assert.ok(io.dirs.includes('/tmp/x'));
    const expected = { seatsView: { source: 'engine', ok: true, answer: answerFor('seatsView') } };
    assert.equal(io.writes[io.writes.length - 1].file, ANSWER_FILE);
    assert.equal(io.writes[io.writes.length - 1].text, JSON.stringify(expected, null, 2) + '\n');
  });

  it('an io whose writeFile throws changes neither the answer nor the rejection a caller gets', async () => {
    const io = fakeIo();
    io.failWrite = true;
    const sink = rec.createAnswersFile(ANSWER_FILE, io);
    const engine = makeOwner();
    const owners = rec.recordScreensOwners({ engine, manager: makeOwner(), host: makeHostStub() }, sink);
    assert.deepEqual(await owners.engine.call('seatsView', []), answerFor('seatsView'));
    const err = new Error('boom');
    engine.rejectWith = err;
    await assert.rejects(owners.engine.call('seatsView', []), (e) => e === err);
  });

  it('subscribe returns what the owner subscribe returns, passes the event and handler, and records nothing', () => {
    const io = fakeIo();
    const sink = rec.createAnswersFile(ANSWER_FILE, io);
    const engine = makeOwner();
    const owners = rec.recordScreensOwners({ engine, manager: makeOwner(), host: makeHostStub() }, sink);
    const handler = () => {};
    const unsub = owners.engine.subscribe('jawata://settings-changed', handler);
    assert.equal(unsub, engine.unsubscribe);
    assert.equal(engine.subscribed.length, 1);
    assert.equal(engine.subscribed[0].event, 'jawata://settings-changed');
    assert.equal(engine.subscribed[0].handler, handler);
    assert.equal(io.writes.length, 0);
  });

  it('through createScreensAdapter every one of the 73 names of PORT_CALLS is recorded once, under its owner source', async () => {
    const io = fakeIo();
    const sink = rec.createAnswersFile(ANSWER_FILE, io);
    const engine = makeOwner();
    const manager = makeOwner();
    const hostOwner = makeHostStub();
    const owners = rec.recordScreensOwners({ engine, manager, host: hostOwner }, sink);
    const adapter = adapterModule.createScreensAdapter({ calls: PORT_CALLS, events: PORT_EVENTS }, owners);
    for (const name of Object.keys(PORT_CALLS)) {
      const result = adapter.port[name]('a1', 2);
      if (PORT_CALLS[name].kind === 'promise') await result;
    }
    const map = lastWritten(io);
    const names = Object.keys(PORT_CALLS);
    assert.equal(names.length, 73);
    assert.deepEqual(Object.keys(map).sort(), [...names].sort());
    const sourceOf = { engine: 'engine', manager: 'studio', host: 'host' };
    for (const name of names) {
      assert.equal(map[name].source, sourceOf[PORT_CALLS[name].owner], `${name} recorded under its owner`);
      assert.equal(map[name].ok, true, `${name} answered`);
    }
    const reached = [engine, manager, hostOwner].reduce((n, o) => n + o.seen.length, 0);
    assert.equal(reached, 73);
  });

  it('recordingOwnersFromEnv returns the same owners when the variable is absent or empty, and records to the named path when it is set', async () => {
    const io = fakeIo();
    const owners = { engine: makeOwner(), manager: makeOwner(), host: makeHostStub() };
    assert.equal(rec.recordingOwnersFromEnv(owners, {}, io), owners);
    assert.equal(rec.recordingOwnersFromEnv(owners, { JAWATA_SCREENS_RECORD: '' }, io), owners);
    const recorded = rec.recordingOwnersFromEnv(owners, { JAWATA_SCREENS_RECORD: ANSWER_FILE }, io);
    assert.notEqual(recorded, owners);
    await recorded.engine.call('seatsView', []);
    assert.ok(io.dirs.includes('/tmp/x'));
    assert.equal(io.writes[io.writes.length - 1].file, ANSWER_FILE);
  });
});
