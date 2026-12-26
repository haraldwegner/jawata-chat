// The IDE update owner (src/host/screensIdeUpdate.ts) on its own: no vscode host. The file is compiled alone with the
// package's TypeScript compiler into a fresh folder, and the compiled module is imported and driven with stand-ins.
// Nothing is opened: the open stand-in only records the address it is asked to open.
import { before, after, it } from 'node:test';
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
const DEFAULT_PAGE = 'https://jawata.org/download.html';
const AGENT_PROGRAMS = ['cursor-agent', 'agent', 'claude', 'agy', 'copilot', 'codex', 'gemini', 'npm'];

// First act of the file: PATH is an empty folder made here, so no agent program and no npm can be found by the test.
const savedPath = process.env.PATH;
const emptyBin = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-update-path-'));
process.env.PATH = emptyBin;

let mod;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideupdate-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'screensIdeUpdate.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  mod = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensIdeUpdate.js')).href);
});

after(() => {
  process.env.PATH = savedPath;
  fs.rmSync(emptyBin, { recursive: true, force: true });
  if (outDir) {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});

/** Builds the owner with a page the test can change, and an open stand-in that records each address and answers what it is given. */
function make({ open = async () => true } = {}) {
  const state = { page: DEFAULT_PAGE };
  const opened = [];
  const update = mod.createIdeUpdate({
    page: () => state.page,
    open: async (url) => {
      opened.push(url);
      return open(url);
    },
  });
  return { update, state, opened };
}

it('opens the page once and answers opened true with its url', async () => {
  const h = make();
  const r = await h.update();
  assert.deepEqual(h.opened, [DEFAULT_PAGE]);
  assert.deepEqual(r, { opened: true, url: DEFAULT_PAGE });
});

it('rejects with the url and did not open when the editor answers false', async () => {
  const h = make({ open: async () => false });
  await assert.rejects(h.update(), (e) => e.message.includes(DEFAULT_PAGE) && e.message.includes('did not open'));
});

it('rejects with the url and the cause when the editor rejects', async () => {
  const h = make({ open: async () => { throw new Error('no browser'); } });
  await assert.rejects(h.update(), (e) => e.message.includes(DEFAULT_PAGE) && e.message.includes('no browser'));
});

it('rejects with jawataChat.ideDownloadPage is empty and opens nothing when the page is undefined or empty', async () => {
  for (const value of [undefined, '']) {
    const h = make();
    h.state.page = value;
    await assert.rejects(h.update(), (e) => e.message.includes('jawataChat.ideDownloadPage is empty'));
    assert.deepEqual(h.opened, []);
  }
});

it('rejects with only a web address and the page text, and opens nothing, for a file or a javascript address', async () => {
  for (const value of ['file:///etc/passwd', 'javascript:alert(1)']) {
    const h = make();
    h.state.page = value;
    await assert.rejects(h.update(), (e) => e.message.includes('only a web address') && e.message.includes(value));
    assert.deepEqual(h.opened, []);
  }
});

it('reads the page at each call, so a changed page is opened on the next call', async () => {
  const h = make();
  await h.update();
  h.state.page = 'https://example.org/next';
  const r = await h.update();
  assert.deepEqual(h.opened, [DEFAULT_PAGE, 'https://example.org/next']);
  assert.equal(r.url, 'https://example.org/next');
});

it('package.json declares jawataChat.ideDownloadPage as a string with the default page', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  const setting = pkg.contributes.configuration.properties['jawataChat.ideDownloadPage'];
  assert.equal(setting.type, 'string');
  assert.equal(setting.default, DEFAULT_PAGE);
});

it('the PATH of the test names none of the agent programs or npm', () => {
  const dirs = (process.env.PATH ?? '').split(path.delimiter);
  for (const program of AGENT_PROGRAMS) {
    for (const dir of dirs) {
      assert.equal(fs.existsSync(path.join(dir, program)), false, `${program} found in ${dir}`);
    }
  }
});
