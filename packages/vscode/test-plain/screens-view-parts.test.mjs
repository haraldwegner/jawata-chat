// 28l S7 e2b-1: the screens page's html (src/ui/screensPage.ts) and the owners of the screens adapter (src/host/screensOwners.ts), on
// their own: no vscode host, no network. Both files and the host modules they import are compiled together with the package's
// TypeScript compiler into a fresh folder, the compiled modules are imported, and the transport is a stand-in that records what it
// is asked and holds the frames it is told to deliver. The compile call and the stand-in follow screens-clients.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HOST_VARIABLES } from '@jawata/screens-port';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
const host = path.join(pkgRoot, 'src', 'host');
const ui = path.join(pkgRoot, 'src', 'ui');
const SOURCES = [
  path.join(ui, 'screensPage.ts'),
  path.join(host, 'screensArgKeys.ts'),
  path.join(host, 'screensTransport.ts'),
  path.join(host, 'screensAdapter.ts'),
  path.join(host, 'screensEngineClient.ts'),
  path.join(host, 'screensManagerClient.ts'),
  path.join(host, 'screensOwners.ts'),
];

let outDir;
let page;
let owners;

// Lets the clients settle their asynchronous starts.
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

// A stand-in transport: post answers the status and text the test sets; stream records what it is asked and returns a close
// that marks the stream closed.
function fakeTransport() {
  const t = {
    posts: [],
    streams: [],
    postStatus: 202,
    postText: '',
    post: async (url, headers, body) => {
      t.posts.push({ url, headers, body });
      return { status: t.postStatus, text: t.postText };
    },
    stream: async (url, headers, onFrame, onEnd) => {
      const rec = { url, headers, onFrame, onEnd, closed: false };
      t.streams.push(rec);
      return { close() { rec.closed = true; } };
    },
  };
  return t;
}

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screensparts-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, ...SOURCES,
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--lib', 'es2022,dom', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  const load = (rel) => import(pathToFileURL(path.join(outDir, 'vscode', 'src', rel)).href);
  page = await load('ui/screensPage.js');
  owners = await load('host/screensOwners.js');
});

after(() => {
  fs.rmSync(outDir, { recursive: true, force: true });
});

const PAGE = { scriptUri: 'https://x.test/screens.js', pageScriptUri: 'https://x.test/screens-page.js', pageStyleUri: 'https://x.test/screens-page.css', cspSource: 'https://csp.test', nonce: 'NONCE42', theme: 'body { color: red; }' };

test('(1) the page html has the root naming the studio page, one nonce script, the studio style sheet, the CSP, the title and the theme', () => {
  const html = page.screensPageHtml(PAGE);
  assert.ok(html.includes('<div id="root" data-page="https://x.test/screens-page.js">'), 'the page holds the root div naming the studio page script');
  assert.ok(html.includes('<link rel="stylesheet" href="https://x.test/screens-page.css">'), 'the page links the studio page style sheet');
  assert.ok(html.indexOf('<link rel="stylesheet"') < html.indexOf('<style>'), 'the studio style sheet comes before the editor theme, so the theme wins');
  assert.equal(html.split('<script').length - 1, 1, 'the page holds exactly one script tag');
  assert.ok(html.includes('<script nonce="NONCE42" src="https://x.test/screens.js">'), 'the one script carries the nonce and the script uri');
  const scriptSrc = /script-src ([^;"]*)/.exec(html);
  assert.ok(scriptSrc, 'the policy has a script-src directive');
  assert.equal(scriptSrc[1].trim(), "'nonce-NONCE42'", 'script-src is the nonce and nothing else');
  assert.ok(html.includes('<title>Jawata Screens</title>'), 'the title is Jawata Screens');
  assert.ok(html.includes('body { color: red; }'), 'the theme text is inside the style');
});

test('(2) the page style sets each host variable exactly once, to a var(--vscode-...) value', () => {
  const html = page.screensPageHtml(PAGE);
  const style = /<style[^>]*>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
  assert.ok(style.length > 0, 'the page holds a style');
  for (const name of HOST_VARIABLES) {
    assert.equal(style.split(`${name}:`).length - 1, 1, `${name} is set exactly once`);
    assert.match(style, new RegExp(`${name}:\\s*var\\(--vscode-[^)]+\\)`), `${name} is set to a var(--vscode-...) value`);
  }
});

test('(3) the engine owner posts a call to the engine with its key, and rejects with the outcome\'s why when there is no engine', async () => {
  const t = fakeTransport();
  const withEngine = owners.createScreensOwners({
    studioOutcome: Promise.resolve({ engine: { url: 'http://e', key: 'K' }, why: '' }),
    handoffDir: () => undefined,
    readFile: async () => undefined,
    transport: t,
    connectionId: 'c1',
  });
  try {
    const answer = withEngine.engine.call('seatsView', []);
    await tick();
    assert.equal(t.posts.length, 1, 'one call is posted');
    assert.equal(t.posts[0].url, 'http://e/screens?conn=c1', 'it posts to the engine address');
    assert.equal(t.posts[0].headers.Authorization, 'Bearer K', 'it carries the engine key');
    const req = JSON.parse(t.posts[0].body);
    t.streams[0].onFrame({ event: undefined, data: JSON.stringify({ jsonrpc: '2.0', id: req.id, result: 'one' }) });
    assert.equal(await answer, 'one', 'the answer frame settles the call');
  } finally {
    withEngine.dispose();
  }

  const quiet = fakeTransport();
  const withoutEngine = owners.createScreensOwners({
    studioOutcome: Promise.resolve({ why: 'no studio is running' }),
    handoffDir: () => undefined,
    readFile: async () => undefined,
    transport: quiet,
    connectionId: 'c2',
  });
  try {
    await assert.rejects(
      () => withoutEngine.engine.call('seatsView', []),
      (e) => e instanceof Error && e.message.includes('no studio is running'),
      'the call rejects with the outcome\'s why',
    );
    assert.equal(quiet.posts.length, 0, 'nothing is posted');
  } finally {
    withoutEngine.dispose();
  }
});

test('(4) the manager owner rejects with no handoff folder and posts nothing; with one it reads the door file and posts to the door', async () => {
  const none = fakeTransport();
  const noFolder = owners.createScreensOwners({
    studioOutcome: Promise.resolve({ why: '' }),
    handoffDir: () => undefined,
    readFile: async () => undefined,
    transport: none,
    connectionId: 'c3',
  });
  try {
    await assert.rejects(() => noFolder.manager.call('updateSettings', []), (e) => e instanceof Error);
    assert.equal(none.posts.length, 0, 'nothing is posted without a handoff folder');
  } finally {
    noFolder.dispose();
  }

  const t = fakeTransport();
  const reads = [];
  t.postStatus = 200;
  t.postText = JSON.stringify({ ok: true });
  const withDoor = owners.createScreensOwners({
    studioOutcome: Promise.resolve({ why: '' }),
    handoffDir: () => '/h',
    readFile: async (p) => {
      reads.push(p);
      return p === '/h/studio-door.json' ? JSON.stringify({ url: 'http://d', key: 'DK' }) : undefined;
    },
    transport: t,
    connectionId: 'c4',
  });
  try {
    const answer = await withDoor.manager.call('updateSettings', []);
    assert.equal(answer, true, 'the door answer is returned');
    assert.ok(reads.includes('/h/studio-door.json'), 'the door file is read through the injected reader');
    assert.equal(t.posts.length, 1, 'one call is posted to the door');
    assert.ok(t.posts[0].url.startsWith('http://d/call/updateSettings'), 'it posts to the door url');
    assert.equal(t.posts[0].headers.Authorization, 'Bearer DK', 'it carries the door key');
  } finally {
    withDoor.dispose();
  }
});

test('(5) the host owner answers nothing: its calls, its at-once call and its event name the call or event', async () => {
  const owner = owners.createScreensOwners({
    studioOutcome: Promise.resolve({ why: '' }),
    handoffDir: () => undefined,
    readFile: async () => undefined,
    transport: fakeTransport(),
    connectionId: 'c5',
  });
  try {
    await assert.rejects(
      () => owner.host.call('openDialog', []),
      (e) => e instanceof Error && e.message.includes('openDialog'),
      'call rejects naming openDialog',
    );
    assert.throws(
      () => owner.host.callNow('theme', []),
      (e) => e instanceof Error && e.message.includes('theme'),
      'callNow throws naming theme',
    );
    assert.throws(
      () => owner.host.subscribe('jawata://quit-requested', () => {}),
      (e) => e instanceof Error && e.message.includes('jawata://quit-requested'),
      'subscribe throws naming the event',
    );
  } finally {
    owner.dispose();
  }
});

test('(6) dispose closes the engine stream and the manager stream', async () => {
  const t = fakeTransport();
  const both = owners.createScreensOwners({
    studioOutcome: Promise.resolve({ engine: { url: 'http://e', key: 'K' }, why: '' }),
    handoffDir: () => '/h',
    readFile: async (p) => (p === '/h/studio-door.json' ? JSON.stringify({ url: 'http://d', key: 'DK' }) : undefined),
    transport: t,
    connectionId: 'c6',
  });
  both.engine.call('seatsView', []);
  both.manager.subscribe('jawata://settings-changed', () => {});
  await tick();
  const engineStream = t.streams.find((s) => s.url === 'http://e/screens/events?conn=c6');
  const managerStream = t.streams.find((s) => s.url === 'http://d/events');
  assert.ok(engineStream, 'the engine stream is open');
  assert.ok(managerStream, 'the manager stream is open');
  both.dispose();
  await tick();
  assert.equal(engineStream.closed, true, 'the engine stream is closed by dispose');
  assert.equal(managerStream.closed, true, 'the manager stream is closed by dispose');
});
