// The extension host's clients of the engine and the studio door (src/host/screensArgKeys.ts, screensTransport.ts,
// screensEngineClient.ts, screensManagerClient.ts) on their own: no vscode host, no network. The four files are compiled together
// with the package's TypeScript compiler into a fresh folder, the compiled modules are imported, and the transport is a stand-in
// that records what it is asked and holds the frames it is told to deliver.
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PORT_CALLS } from '@jawata/screens-port';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
const host = path.join(pkgRoot, 'src', 'host');
const portSource = path.join(repoRoot, 'packages', 'screens-port', 'src', 'port.ts');
const SOURCES = ['screensArgKeys.ts', 'screensTransport.ts', 'screensEngineClient.ts', 'screensManagerClient.ts'];

let outDir;
let keys;
let transport;
let engine;
let manager;

// Lets the clients settle their asynchronous starts.
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

// A stand-in transport: post answers the status and text the test sets; stream records what it is asked and returns a close
// that marks the stream closed. `log` keeps the order of stream and post calls.
function fakeTransport() {
  const t = {
    log: [],
    posts: [],
    streams: [],
    postStatus: 202,
    postText: '',
    post: async (url, headers, body) => {
      t.log.push('post');
      t.posts.push({ url, headers, body });
      return { status: t.postStatus, text: t.postText };
    },
    stream: async (url, headers, onFrame, onEnd) => {
      t.log.push('stream');
      const rec = { url, headers, onFrame, onEnd, closed: false };
      t.streams.push(rec);
      return { close() { rec.closed = true; } };
    },
  };
  return t;
}

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screensclients-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, ...SOURCES.map((f) => path.join(host, f)),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--lib', 'es2022,dom', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  const load = (name) => import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', name)).href);
  keys = await load('screensArgKeys.js');
  transport = await load('screensTransport.js');
  engine = await load('screensEngineClient.js');
  manager = await load('screensManagerClient.js');
});

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

const ownedCalls = Object.keys(PORT_CALLS).filter((name) => PORT_CALLS[name].owner === 'engine' || PORT_CALLS[name].owner === 'manager');

describe('(1) drift: SCREENS_ARG_KEYS holds the engine and manager calls with the parameter names of the port', () => {
  it('has exactly the calls of PORT_CALLS owned by engine or manager, each with the parameter names its method line writes', () => {
    assert.equal(ownedCalls.length, 59);
    assert.deepEqual(Object.keys(keys.SCREENS_ARG_KEYS).sort(), [...ownedCalls].sort());
    const source = fs.readFileSync(portSource, 'utf8');
    const lines = source.split('\n');
    for (const name of ownedCalls) {
      const line = lines.find((l) => new RegExp(`^\\s+${name}\\(`).test(l));
      assert.ok(line, `${name}: its method line is in the ScreensPort interface`);
      const m = /^\s+(\w+)\((.*)\)\s*:/.exec(line);
      assert.ok(m, `${name}: its method line parses`);
      const params = m[2].trim() === '' ? [] : m[2].split(',').map((p) => {
        const q = /^\s*(\w+)\??\s*:/.exec(p);
        assert.ok(q, `${name}: the parameter "${p.trim()}" parses`);
        return q[1];
      });
      assert.deepEqual(keys.SCREENS_ARG_KEYS[name], params, `${name}: the keys equal the parameter names`);
    }
  });
});

describe('(2) namedArgs turns positional arguments into the named parameters of a call', () => {
  it('returns the named object in the key order, drops nothing, throws naming the call on too many arguments, and throws naming the call when it has no entry', () => {
    assert.deepEqual(Object.keys(keys.namedArgs('seatChange', ['seat-1', { x: 1 }])), ['seat', 'change']);
    assert.deepEqual(keys.namedArgs('seatChange', ['seat-1', { x: 1 }]), { seat: 'seat-1', change: { x: 1 } });
    assert.deepEqual(keys.namedArgs('knowledgeStatus', []), {});
    assert.throws(() => keys.namedArgs('seatChange', [1, 2, 3]), (e) => e instanceof Error && e.message.includes('seatChange'));
    assert.throws(() => keys.namedArgs('noSuchCall', []), (e) => e instanceof Error && e.message.includes('noSuchCall'));
  });
});

describe('(3) sseFrames reads the complete frames of a text buffer', () => {
  it('returns complete frames and the unread rest, joins a frame cut across two chunks once, drops comment frames, and gives an undefined event to a frame without event line', () => {
    const plain = transport.sseFrames('data: {"a":1}\n\n');
    assert.deepEqual(plain, { frames: [{ event: undefined, data: '{"a":1}' }], rest: '' });
    const first = transport.sseFrames('event: x\ndata: {"n":');
    assert.deepEqual(first.frames, []);
    assert.equal(first.rest, 'event: x\ndata: {"n":');
    const second = transport.sseFrames(first.rest + '2}\n\n');
    assert.deepEqual(second, { frames: [{ event: 'x', data: '{"n":2}' }], rest: '' });
    assert.deepEqual(transport.sseFrames(': keepalive\n\n: keep-alive\n\n: open\n\n'), { frames: [], rest: '' });
  });
});

describe('(4) the engine client posts each call, opens the stream once and settles each call from its own frame', () => {
  it('posts one JSON-RPC request per call with the Bearer header and the named params, opens the stream once before the first post, settles two calls out of order and rejects an error frame', async () => {
    const t = fakeTransport();
    let locates = 0;
    const client = engine.createEngineClient({
      locate: async () => { locates += 1; return { url: 'http://e', key: 'K' }; },
      transport: t,
      connectionId: 'c1',
    });
    const a = client.call('seatChange', ['seat-1', { x: 1 }]);
    await tick();
    assert.equal(t.posts.length, 1);
    assert.equal(t.posts[0].url, 'http://e/screens?conn=c1');
    assert.equal(t.posts[0].headers.Authorization, 'Bearer K');
    const reqA = JSON.parse(t.posts[0].body);
    assert.equal(reqA.jsonrpc, '2.0');
    assert.equal(reqA.method, 'seatChange');
    assert.deepEqual(reqA.params, { seat: 'seat-1', change: { x: 1 } });
    const b = client.call('seatsView', []);
    await tick();
    assert.equal(t.streams.length, 1);
    assert.equal(t.streams[0].url, 'http://e/screens/events?conn=c1');
    assert.equal(t.streams[0].headers.Authorization, 'Bearer K');
    assert.deepEqual(t.log.slice(0, 2), ['stream', 'post']);
    assert.equal(locates, 1);
    const reqB = JSON.parse(t.posts[1].body);
    t.streams[0].onFrame({ event: undefined, data: JSON.stringify({ jsonrpc: '2.0', id: reqB.id, result: 'two' }) });
    t.streams[0].onFrame({ event: undefined, data: JSON.stringify({ jsonrpc: '2.0', id: reqA.id, result: 'one' }) });
    assert.equal(await a, 'one');
    assert.equal(await b, 'two');
    const c = client.call('seatsView', []);
    await tick();
    const reqC = JSON.parse(t.posts[2].body);
    t.streams[0].onFrame({ event: undefined, data: JSON.stringify({ jsonrpc: '2.0', id: reqC.id, error: { code: -32000, message: 'boom' } }) });
    await assert.rejects(c, (e) => e instanceof Error && e.message === 'boom');
    assert.equal(t.streams.length, 1);
  });

  it('posts fieldSetSilence with exactly the silenced key and no workspace key', async () => {
    const t = fakeTransport();
    const client = engine.createEngineClient({ locate: async () => ({ url: 'http://e', key: 'K' }), transport: t, connectionId: 'c1' });
    client.call('fieldSetSilence', [true]);
    await tick();
    assert.equal(t.posts.length, 1);
    const reqA = JSON.parse(t.posts[0].body);
    assert.equal(reqA.method, 'fieldSetSilence');
    assert.deepEqual(reqA.params, { silenced: true });
    assert.equal('workspace' in reqA.params, false);
    client.call('fieldSetSilence', [false]);
    await tick();
    const reqB = JSON.parse(t.posts[1].body);
    assert.deepEqual(reqB.params, { silenced: false });
    assert.equal('workspace' in reqB.params, false);
  });
});

describe('(5) the engine client refuses bad answers, ends waiting calls with the stream and serves no events', () => {
  it('rejects a post answer other than 202 naming the status, and 401 naming the refused key', async () => {
    const t = fakeTransport();
    t.postStatus = 500;
    const client = engine.createEngineClient({ locate: async () => ({ url: 'http://e', key: 'K' }), transport: t, connectionId: 'c1' });
    await assert.rejects(client.call('seatsView', []), (e) => e instanceof Error && e.message.includes('500'));
    t.postStatus = 401;
    await assert.rejects(client.call('seatsView', []), (e) => e instanceof Error && e.message.includes('refused the key'));
  });

  it('rejects every call still waiting when the stream ends, naming that the stream ended', async () => {
    const t = fakeTransport();
    const client = engine.createEngineClient({ locate: async () => ({ url: 'http://e', key: 'K' }), transport: t, connectionId: 'c1' });
    const waiting = client.call('seatsView', []);
    await tick();
    t.streams[0].onEnd();
    await assert.rejects(waiting, (e) => e instanceof Error && e.message.includes('stream ended'));
  });

  it('its subscribe throws an Error saying the engine serves no screen events', () => {
    const client = engine.createEngineClient({ locate: async () => ({ url: 'http://e', key: 'K' }), transport: fakeTransport(), connectionId: 'c1' });
    assert.throws(() => client.subscribe('jawata://settings-changed', () => {}), (e) => e instanceof Error && e.message.includes('no screen events'));
  });
});

describe('(6) the manager client calls the studio door with the named arguments and maps the answer', () => {
  it('posts the named arguments as a JSON object to call/<name> with the Bearer header and the JSON content type, and resolves with ok', async () => {
    const t = fakeTransport();
    t.postStatus = 200;
    t.postText = JSON.stringify({ ok: 42 });
    const client = manager.createManagerClient({ locate: async () => ({ url: 'http://m', key: 'M' }), transport: t });
    assert.equal(await client.call('deleteProject', ['p1']), 42);
    assert.equal(t.posts[0].url, 'http://m/call/deleteProject');
    assert.equal(t.posts[0].headers.Authorization, 'Bearer M');
    assert.equal(t.posts[0].headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(t.posts[0].body), { projectId: 'p1' });
  });

  it('rejects with an Error carrying the err text, and rejects a 401 naming that the door refused the key', async () => {
    const t = fakeTransport();
    t.postStatus = 200;
    t.postText = JSON.stringify({ err: 'nope' });
    const client = manager.createManagerClient({ locate: async () => ({ url: 'http://m', key: 'M' }), transport: t });
    await assert.rejects(client.call('deleteProject', ['p1']), (e) => e instanceof Error && e.message.includes('nope'));
    t.postStatus = 401;
    await assert.rejects(client.call('deleteProject', ['p1']), (e) => e instanceof Error && e.message.includes('refused the key'));
  });

  it('rejects naming the door, and posts nothing, when the door is not found or has an empty key', async () => {
    const t = fakeTransport();
    const absent = manager.createManagerClient({ locate: async () => undefined, transport: t });
    await assert.rejects(absent.call('deleteProject', ['p1']), (e) => e instanceof Error && e.message.includes('door'));
    const emptyKey = manager.createManagerClient({ locate: async () => ({ url: 'http://m', key: '' }), transport: t });
    await assert.rejects(emptyKey.call('deleteProject', ['p1']), (e) => e instanceof Error && e.message.includes('door'));
    assert.equal(t.posts.length, 0);
  });
});

describe('(7) the manager client subscribes through one shared stream', () => {
  it('returns an unsubscribe at once, opens one stream with the Bearer header, delivers X frames to the X handlers only, closes on the last handler, and calls no handler after its unsubscribe', async () => {
    const t = fakeTransport();
    const client = manager.createManagerClient({ locate: async () => ({ url: 'http://m', key: 'M' }), transport: t });
    const X = 'jawata://settings-changed';
    const Y = 'jawata://editor-prompts-changed';
    const seen1 = [];
    const seen2 = [];
    const seen3 = [];
    const unsub1 = client.subscribe(X, (p) => seen1.push(p));
    assert.equal(typeof unsub1, 'function');
    const unsub2 = client.subscribe(X, (p) => seen2.push(p));
    const unsub3 = client.subscribe(Y, (p) => seen3.push(p));
    await tick();
    assert.equal(t.streams.length, 1);
    assert.equal(t.streams[0].url, 'http://m/events');
    assert.equal(t.streams[0].headers.Authorization, 'Bearer M');
    t.streams[0].onFrame({ event: X, data: JSON.stringify({ a: 1 }) });
    assert.deepEqual(seen1, [{ a: 1 }]);
    assert.deepEqual(seen2, [{ a: 1 }]);
    assert.deepEqual(seen3, []);
    t.streams[0].onFrame({ event: Y, data: JSON.stringify({ c: 3 }) });
    assert.deepEqual(seen3, [{ c: 3 }]);
    assert.deepEqual(seen2, [{ a: 1 }]);
    unsub1();
    t.streams[0].onFrame({ event: X, data: JSON.stringify({ b: 2 }) });
    assert.deepEqual(seen1, [{ a: 1 }]);
    assert.deepEqual(seen2, [{ a: 1 }, { b: 2 }]);
    unsub2();
    await tick();
    assert.equal(t.streams[0].closed, false);
    unsub3();
    await tick();
    assert.equal(t.streams[0].closed, true);
  });
});

describe('(8) doorFromFile reads the studio door file', () => {
  it('returns url and key of the file, and undefined when the file is absent, is not JSON, or lacks a string url or key', async () => {
    const readPaths = [];
    const reading = (text) => async (p) => { readPaths.push(p); return text; };
    const good = await manager.doorFromFile(reading(JSON.stringify({ url: 'http://127.0.0.1:9', key: 'ab' })), '/handoff');
    assert.deepEqual(good, { url: 'http://127.0.0.1:9', key: 'ab' });
    assert.equal(readPaths[0], '/handoff/studio-door.json');
    assert.equal(await manager.doorFromFile(reading(undefined), '/handoff'), undefined);
    assert.equal(await manager.doorFromFile(reading('nope{'), '/handoff'), undefined);
    assert.equal(await manager.doorFromFile(reading(JSON.stringify({ key: 'k' })), '/handoff'), undefined);
    assert.equal(await manager.doorFromFile(reading(JSON.stringify({ url: 'u' })), '/handoff'), undefined);
    assert.equal(await manager.doorFromFile(reading(JSON.stringify({ url: 'u', key: 3 })), '/handoff'), undefined);
  });
});
