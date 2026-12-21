// The project proxy (src/project-proxy.ts) on its own: no webview, no vscode host. The file is compiled alone with the
// package's TypeScript compiler into a fresh folder, and the compiled module is imported.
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

let proxy;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proxy-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'project-proxy.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  proxy = await import(pathToFileURL(path.join(outDir, 'project-view', 'src', 'project-proxy.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

const snap = { format: 1, fileState: 'clean' };

/** A proxy whose posted messages are kept in order. */
function start() {
  const posted = [];
  const made = proxy.createProxySource(message => { posted.push(message); });
  return { made, posted };
}

describe('project proxy', () => {
  it('snapshot posts id 1 and resolves with the answer of id 1; a second snapshot posts id 2', async () => {
    const { made, posted } = start();
    const first = made.source.snapshot();
    assert.deepEqual(posted, [{ type: 'snapshot', id: 1 }]);
    made.receive({ type: 'snapshot', id: 1, snapshot: snap });
    assert.deepEqual(await first, snap);
    made.source.snapshot();
    assert.deepEqual(posted[1], { type: 'snapshot', id: 2 });
  });

  it('a snapshot answered with an error rejects with its text', async () => {
    const { made } = start();
    const pending = made.source.snapshot();
    made.receive({ type: 'snapshot', id: 1, error: 'the engine is not connected' });
    await assert.rejects(pending, { message: 'the engine is not connected' });
  });

  it('command posts its id and the command, and resolves with the result of that id', async () => {
    const { made, posted } = start();
    const command = { name: 'mark', arguments: { sprint: '28i', stage: '1.8b' } };
    const pending = made.source.command(command);
    assert.deepEqual(posted, [{ type: 'command', id: 1, command }]);
    made.receive({ type: 'command', id: 1, result: { ok: false, refused: 'the record is closed' } });
    assert.deepEqual(await pending, { ok: false, refused: 'the record is closed' });
  });

  it('two requests answered out of order each resolve with their own answer', async () => {
    const { made } = start();
    const a = made.source.snapshot();
    const b = made.source.command({ name: 'run' });
    made.receive({ type: 'command', id: 2, result: { ok: true } });
    made.receive({ type: 'snapshot', id: 1, snapshot: snap });
    assert.deepEqual(await a, snap);
    assert.deepEqual(await b, { ok: true });
  });

  it('a change calls every listener, and the unsubscribe a listener got stops only that one', () => {
    const { made } = start();
    const seen = [];
    const stopFirst = made.source.onChanged(() => { seen.push('first'); });
    made.source.onChanged(() => { seen.push('second'); });
    made.receive({ type: 'changed' });
    assert.deepEqual(seen, ['first', 'second']);
    stopFirst();
    seen.length = 0;
    made.receive({ type: 'changed' });
    assert.deepEqual(seen, ['second']);
  });

  it('open posts its path, and the proxy has no prompt channel', () => {
    const { made, posted } = start();
    made.source.open('/work/plan.md');
    assert.deepEqual(posted, [{ type: 'open', path: '/work/plan.md' }]);
    assert.equal('prompt' in made.source, false);
  });

  it('a plansFolderAnswer from the bridge calls every plans-folder listener with the answer, and the unsubscribe stops only that one', () => {
    const { made } = start();
    const seen = [];
    const stopFirst = made.source.onPlansFolderAnswer(answer => { seen.push(['first', answer]); });
    made.source.onPlansFolderAnswer(answer => { seen.push(['second', answer]); });
    const answer = { path: '/x/other-plans', refusal: 'a run is open' };
    made.receive({ type: 'plansFolderAnswer', answer });
    assert.deepEqual(seen, [['first', answer], ['second', answer]]);
    stopFirst();
    seen.length = 0;
    made.receive({ type: 'plansFolderAnswer', answer });
    assert.deepEqual(seen, [['second', answer]]);
  });

  it('an answer with an unknown id does nothing, and the pending request is still answered by its own id', async () => {
    const { made } = start();
    let settled = false;
    const pending = made.source.snapshot().then(s => { settled = true; return s; });
    made.receive({ type: 'snapshot', id: 99, snapshot: { format: 1, fileState: 'stale' } });
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(settled, false);
    made.receive({ type: 'snapshot', id: 1, snapshot: snap });
    assert.deepEqual(await pending, snap);
  });

  it('choosePlansFolder posts its id and resolves with the path of the chosen answer with that id', async () => {
    const { made, posted } = start();
    const pending = made.source.choosePlansFolder();
    assert.deepEqual(posted, [{ type: 'choosePlansFolder', id: 1 }]);
    made.receive({ type: 'chosen', id: 1, path: '/plans' });
    assert.equal(await pending, '/plans');
  });

  it('chooseFile posts its id and title and resolves with the path of the chosen answer with that id', async () => {
    const { made, posted } = start();
    const pending = made.source.chooseFile('t');
    assert.deepEqual(posted, [{ type: 'chooseFile', id: 1, title: 't' }]);
    made.receive({ type: 'chosen', id: 1, path: '/notes.md' });
    assert.equal(await pending, '/notes.md');
  });

  it('choosePlansFolder resolves each plans-folder answer unchanged: a path with no refusal, a path with a refusal, and null', async () => {
    const answers = [{ path: '/p/plans', refusal: null }, { path: '/p/plans', refusal: 'a run exists' }, null];
    for (const answer of answers) {
      const { made } = start();
      const pending = made.source.choosePlansFolder();
      made.receive({ type: 'chosen', id: 1, path: answer });
      assert.deepEqual(await pending, answer);
    }
  });

  it('a chosen answer with another id changes nothing, and a null path resolves null', async () => {
    const { made } = start();
    let settled = false;
    const pending = made.source.chooseFile('t').then(path => { settled = true; return path; });
    made.receive({ type: 'chosen', id: 9, path: '/other' });
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(settled, false);
    made.receive({ type: 'chosen', id: 1, path: null });
    assert.equal(await pending, null);
  });

  it('two asks at once are answered by their own ids', async () => {
    const { made, posted } = start();
    const a = made.source.choosePlansFolder();
    const b = made.source.chooseFile('t');
    assert.deepEqual(posted, [{ type: 'choosePlansFolder', id: 1 }, { type: 'chooseFile', id: 2, title: 't' }]);
    made.receive({ type: 'chosen', id: 2, path: '/notes.md' });
    made.receive({ type: 'chosen', id: 1, path: '/plans' });
    assert.equal(await a, '/plans');
    assert.equal(await b, '/notes.md');
  });
});
