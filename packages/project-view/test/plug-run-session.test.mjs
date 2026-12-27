// F9 of round 7: the page's run command carries the id of the chat session that is active at the click, read when the click happens.
// The project plug (src/project-plug.ts) on its own, with no vscode host: compiled alone with the package's TypeScript compiler into a
// fresh folder, then driven through fake deps. Pins: no session refuses with 'No chat session is open.' and sends nothing; an active
// session is sent as sessionId; the id is read at each click, so a change of the active session between two clicks is what the second
// click sends.
import { before, after, test } from 'node:test';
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
const COMMAND_METHOD = '_jawata/project/command';

let plug;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plug-run-'));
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

/** Fake deps: the active session is read from state at each call; every request is logged; the engine answers ok. */
function fakeDeps(state) {
  const log = { requests: [] };
  const deps = {
    isConnected: () => true,
    activeSessionId: () => state.active,
    request: async (method, params) => {
      log.requests.push({ method, params });
      return { ok: true };
    },
    waitMs: 50,
    pollMs: 5,
  };
  return { deps, log };
}

test('run with no chat session open is refused with the sentence, and sends no request', async () => {
  const state = { active: null };
  const { deps, log } = fakeDeps(state);
  const source = plug.createProjectSource(deps);
  const result = await source.command({ name: 'run' });
  assert.deepEqual(result, { ok: false, refused: 'No chat session is open.' });
  assert.deepEqual(log.requests, []);
});

test('run with an active chat session sends the command with that session id', async () => {
  const state = { active: 'chat-2' };
  const { deps, log } = fakeDeps(state);
  const source = plug.createProjectSource(deps);
  const result = await source.command({ name: 'run' });
  assert.equal(result.ok, true);
  assert.deepEqual(log.requests, [{ method: COMMAND_METHOD, params: { name: 'run', sessionId: 'chat-2' } }]);
});

test('the session id is read at each click: a change of the active session between two clicks is what the second click sends', async () => {
  const state = { active: 'chat-1' };
  const { deps, log } = fakeDeps(state);
  const source = plug.createProjectSource(deps);
  await source.command({ name: 'run' });
  state.active = 'chat-2';
  await source.command({ name: 'run' });
  assert.deepEqual(
    log.requests.map(r => r.params.sessionId),
    ['chat-1', 'chat-2'],
  );
});
