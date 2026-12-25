// The extension host's screens bridge (src/host/screensBridge.ts) on its own: no vscode host, no studio-screens. The file is
// compiled alone with the package's TypeScript compiler into a fresh folder, the compiled module is imported, and the adapter and
// the owners are fakes that record what they receive.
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
const bridgeSource = path.join(pkgRoot, 'src', 'host', 'screensBridge.ts');

let bridgeModule;
let outDir;

// A fake adapter: `port` holds the functions the test sets; on(event, handler) records each call in onCalls, and a successful
// subscription in subs with its handler and a count of its unsubscribe calls; an event named in `refused` is rejected.
function makeAdapter(port = {}, refused = []) {
  const adapter = {
    port,
    onCalls: [],
    subs: [],
    on(event, handler) {
      adapter.onCalls.push(event);
      if (refused.includes(event)) return Promise.reject(new Error(`event ${event} is not served`));
      const sub = { event, handler, unsubscribed: 0 };
      sub.unsubscribe = () => { sub.unsubscribed += 1; };
      adapter.subs.push(sub);
      return Promise.resolve(sub.unsubscribe);
    },
  };
  return adapter;
}

// A fake owner: records every call it receives and answers { from, name }.
function makeOwner(from) {
  const seen = [];
  return {
    seen,
    call(name, args) {
      seen.push({ name, args });
      return Promise.resolve({ from, name });
    },
    subscribe() {
      return () => {};
    },
  };
}

function freshOwners() {
  return { engine: makeOwner('engine'), manager: makeOwner('manager'), host: makeOwner('host') };
}

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screensbridge-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, bridgeSource,
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  bridgeModule = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensBridge.js')).href);
});

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

describe('screensBridge', () => {
  it('a call posts its answer under the same id, once, with the args spread, and nothing else', async () => {
    const seen = [];
    const adapter = makeAdapter({ seatsView: (...args) => { seen.push(args); return { seats: 2 }; } });
    const owners = freshOwners();
    const posted = [];
    const bridge = bridgeModule.createScreensBridge(adapter, owners, (m) => posted.push(m));
    await bridge.handle({ type: 'call', id: 7, name: 'seatsView', args: [1, 'a'] });
    assert.equal(seen.length, 1);
    assert.deepEqual(seen[0], [1, 'a']);
    assert.deepEqual(posted, [{ type: 'answer', id: 7, value: { seats: 2 } }]);
    assert.equal(owners.engine.seen.length, 0);
    assert.equal(owners.manager.seen.length, 0);
    assert.equal(owners.host.seen.length, 0);
  });

  it('a call whose port function throws or rejects posts a failure with its id and no answer; an unknown name posts a failure naming it', async () => {
    const adapter = makeAdapter({
      boom: () => { throw new Error('boom'); },
      nope: () => Promise.reject(new Error('nope failed')),
    });
    const posted = [];
    const bridge = bridgeModule.createScreensBridge(adapter, freshOwners(), (m) => posted.push(m));
    await bridge.handle({ type: 'call', id: 8, name: 'boom', args: [] });
    assert.deepEqual(posted, [{ type: 'failure', id: 8, message: 'boom' }]);
    posted.splice(0);
    await bridge.handle({ type: 'call', id: 9, name: 'nope', args: [] });
    assert.deepEqual(posted, [{ type: 'failure', id: 9, message: 'nope failed' }]);
    posted.splice(0);
    await bridge.handle({ type: 'call', id: 10, name: 'noSuchName', args: [] });
    assert.equal(posted.length, 1);
    assert.equal(posted[0].type, 'failure');
    assert.equal(posted[0].id, 10);
    assert.equal(posted[0].message.includes('noSuchName'), true);
  });

  it('a subscribe calls the adapter once, posts subscribed after it resolved, and an event posts once; a second subscribe to the same event does not subscribe again; a refused event posts a failure', async () => {
    const adapter = makeAdapter({}, ['nope']);
    const posted = [];
    const bridge = bridgeModule.createScreensBridge(adapter, freshOwners(), (m) => posted.push(m));
    await bridge.handle({ type: 'subscribe', id: 3, event: 'e1' });
    assert.equal(adapter.onCalls.length, 1);
    assert.equal(adapter.onCalls[0], 'e1');
    assert.deepEqual(posted, [{ type: 'subscribed', id: 3 }]);
    adapter.subs[0].handler({ n: 1 });
    assert.deepEqual(posted[1], { type: 'event', event: 'e1', payload: { n: 1 } });
    assert.equal(posted.length, 2);

    await bridge.handle({ type: 'subscribe', id: 4, event: 'e1' });
    assert.equal(adapter.onCalls.length, 1);
    assert.deepEqual(posted[2], { type: 'subscribed', id: 4 });
    posted.splice(0);
    adapter.subs[0].handler({ n: 2 });
    assert.equal(posted.length, 1);
    assert.deepEqual(posted[0], { type: 'event', event: 'e1', payload: { n: 2 } });

    posted.splice(0);
    await bridge.handle({ type: 'subscribe', id: 5, event: 'nope' });
    assert.equal(posted.length, 1);
    assert.equal(posted[0].type, 'failure');
    assert.equal(posted[0].id, 5);
    assert.equal(posted[0].message.includes('nope'), true);
  });

  it('after two subscribes the owner subscription stays until the second unsubscribe, and dispose calls every remaining unsubscribe once and posts nothing', async () => {
    const adapter = makeAdapter();
    const posted = [];
    const bridge = bridgeModule.createScreensBridge(adapter, freshOwners(), (m) => posted.push(m));
    await bridge.handle({ type: 'subscribe', id: 1, event: 'e1' });
    await bridge.handle({ type: 'subscribe', id: 2, event: 'e1' });
    await bridge.handle({ type: 'unsubscribe', event: 'e1' });
    assert.equal(adapter.subs[0].unsubscribed, 0);
    await bridge.handle({ type: 'unsubscribe', event: 'e1' });
    assert.equal(adapter.subs[0].unsubscribed, 1);
    posted.splice(0);
    adapter.subs[0].handler({ x: 1 });
    assert.equal(posted.length, 0);

    await bridge.handle({ type: 'subscribe', id: 6, event: 'e2' });
    await bridge.handle({ type: 'subscribe', id: 7, event: 'e3' });
    posted.splice(0);
    bridge.dispose();
    assert.equal(adapter.subs[1].unsubscribed, 1);
    assert.equal(adapter.subs[2].unsubscribed, 1);
    assert.equal(adapter.subs[0].unsubscribed, 1);
    adapter.subs[1].handler({ y: 1 });
    adapter.subs[2].handler({ y: 2 });
    assert.equal(posted.length, 0);
  });

  it('an openFolders message calls owners.host once with its options, posts its answer, and calls no other owner nor any port function', async () => {
    let portCalls = 0;
    const adapter = makeAdapter({
      seatsView: () => { portCalls += 1; return null; },
      openFolders: () => { portCalls += 1; return null; },
    });
    const owners = freshOwners();
    const posted = [];
    const bridge = bridgeModule.createScreensBridge(adapter, owners, (m) => posted.push(m));
    await bridge.handle({ type: 'openFolders', id: 5, options: { x: 1 } });
    assert.equal(owners.host.seen.length, 1);
    assert.equal(owners.host.seen[0].name, 'openFolders');
    assert.deepEqual(owners.host.seen[0].args, [{ x: 1 }]);
    assert.equal(owners.engine.seen.length, 0);
    assert.equal(owners.manager.seen.length, 0);
    assert.equal(portCalls, 0);
    assert.deepEqual(posted, [{ type: 'answer', id: 5, value: { from: 'host', name: 'openFolders' } }]);
  });

  it('an unknown message type makes handle reject naming the type, and posts nothing and calls no owner nor port function', async () => {
    let portCalls = 0;
    const adapter = makeAdapter({ seatsView: () => { portCalls += 1; return null; } });
    const owners = freshOwners();
    const posted = [];
    const bridge = bridgeModule.createScreensBridge(adapter, owners, (m) => posted.push(m));
    await assert.rejects(
      bridge.handle({ type: 'quit', id: 9 }),
      (err) => err instanceof Error && err.message.includes('quit'),
    );
    assert.equal(posted.length, 0);
    assert.equal(owners.engine.seen.length, 0);
    assert.equal(owners.manager.seen.length, 0);
    assert.equal(owners.host.seen.length, 0);
    assert.equal(portCalls, 0);
  });

  it('two subscribes to one event sent before the owner subscription resolves subscribe the owner once, each posts subscribed under its own id, an event reaches the page once, and a refused subscription posts a failure under each id', async () => {
    const adapter = makeAdapter();
    let resolveOn;
    const gate = new Promise((resolve) => { resolveOn = resolve; });
    adapter.on = (event, handler) => {
      adapter.onCalls.push(event);
      return gate.then(() => {
        const sub = { event, handler, unsubscribed: 0 };
        sub.unsubscribe = () => { sub.unsubscribed += 1; };
        adapter.subs.push(sub);
        return sub.unsubscribe;
      });
    };
    const posted = [];
    const bridge = bridgeModule.createScreensBridge(adapter, freshOwners(), (m) => posted.push(m));
    const first = bridge.handle({ type: 'subscribe', id: 11, event: 'e7' });
    const second = bridge.handle({ type: 'subscribe', id: 12, event: 'e7' });
    resolveOn();
    await Promise.all([first, second]);
    assert.equal(adapter.onCalls.length, 1);
    assert.equal(posted.filter((m) => m.type === 'subscribed' && m.id === 11).length, 1);
    assert.equal(posted.filter((m) => m.type === 'subscribed' && m.id === 12).length, 1);
    posted.splice(0);
    adapter.subs[0].handler({ z: 1 });
    assert.equal(posted.length, 1);
    assert.deepEqual(posted[0], { type: 'event', event: 'e7', payload: { z: 1 } });
    await bridge.handle({ type: 'unsubscribe', event: 'e7' });
    assert.equal(adapter.subs[0].unsubscribed, 0);
    await bridge.handle({ type: 'unsubscribe', event: 'e7' });
    assert.equal(adapter.subs[0].unsubscribed, 1);

    const refusing = makeAdapter();
    let rejectOn;
    const refusal = new Promise((_, reject) => { rejectOn = reject; });
    refusing.on = (event) => {
      refusing.onCalls.push(event);
      return refusal;
    };
    const postedRefused = [];
    const refusedBridge = bridgeModule.createScreensBridge(refusing, freshOwners(), (m) => postedRefused.push(m));
    const refA = refusedBridge.handle({ type: 'subscribe', id: 13, event: 'e8' });
    const refB = refusedBridge.handle({ type: 'subscribe', id: 14, event: 'e8' });
    rejectOn(new Error('e8 refused'));
    await Promise.all([refA, refB]);
    assert.equal(postedRefused.filter((m) => m.type === 'failure' && m.id === 13).length, 1);
    assert.equal(postedRefused.filter((m) => m.type === 'failure' && m.id === 14).length, 1);
  });
});
