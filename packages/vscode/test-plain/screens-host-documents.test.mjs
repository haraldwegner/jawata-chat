// The file documents of the screens host (src/host/screensHostDocuments.ts) on their own: node's fs only, no vscode host. The module is
// compiled alone with the package's TypeScript compiler into a fresh folder, and each test uses its own scratch folder under the
// system temp folder, removed afterwards.
import { describe, it } from 'node:test';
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

let outDir;
let fileDocuments;

const compile = () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenshostdocs-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'screensHostDocuments.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  if (run.status !== 0) {
    throw new Error(`tsc failed:\n${run.stdout}${run.stderr}`);
  }
};

/** A scratch folder of the test; the caller removes it in a finally. */
const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), 'screenshostdocs-case-'));

let loaded = false;
async function load() {
  if (!loaded) {
    compile();
    const mod = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensHostDocuments.js')).href);
    fileDocuments = mod.fileDocuments;
    loaded = true;
  }
  return fileDocuments();
}

describe('the file documents of the screens host', () => {
  it('(1) read answers the whole text of a .md file exactly, line breaks, an umlaut and an emoji included', async () => {
    const dir = scratch();
    try {
      const text = '# Plan\nÄrger über Ölwechsel 🚀\n\nlast line';
      const file = path.join(dir, 'plan.md');
      fs.writeFileSync(file, text, 'utf8');
      const docs = await load();
      assert.equal(await docs.read(file), text);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('(2) read of a .md file that does not exist rejects with a message containing the path', async () => {
    const dir = scratch();
    try {
      const file = path.join(dir, 'missing.md');
      const docs = await load();
      await assert.rejects(docs.read(file), (e) => e.message.includes(file));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('(3) read and write of a path that does not end in .md or .markdown reject with a message containing the path, and write neither creates nor changes that file', async () => {
    const dir = scratch();
    try {
      const txt = path.join(dir, 'notes.txt');
      fs.writeFileSync(txt, 'kept', 'utf8');
      const fresh = path.join(dir, 'other.txt');
      const docs = await load();
      await assert.rejects(docs.read(txt), (e) => e.message.includes(txt));
      await assert.rejects(docs.write(txt, 'changed', 'kept'), (e) => e.message.includes(txt));
      assert.equal(fs.readFileSync(txt, 'utf8'), 'kept');
      await assert.rejects(docs.write(fresh, 'x', ''), (e) => e.message.includes(fresh));
      assert.equal(fs.existsSync(fresh), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('(3b) the extension is compared without regard to case: a .MD and a .Markdown path are accepted', async () => {
    const dir = scratch();
    try {
      const upper = path.join(dir, 'PLAN.MD');
      const mixed = path.join(dir, 'notes.Markdown');
      fs.writeFileSync(upper, 'a', 'utf8');
      fs.writeFileSync(mixed, 'b', 'utf8');
      const docs = await load();
      assert.equal(await docs.read(upper), 'a');
      assert.equal(await docs.read(mixed), 'b');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('(4) write replaces the whole content with text when the file holds exactly expected, byte for byte', async () => {
    const dir = scratch();
    try {
      const file = path.join(dir, 'plan.md');
      const expected = 'line one\r\nÄ\n';
      fs.writeFileSync(file, expected, 'utf8');
      const docs = await load();
      await docs.write(file, 'new text 🚀', expected);
      assert.equal(fs.readFileSync(file, 'utf8'), 'new text 🚀');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('(5) write when the file holds anything other than expected rejects with a message containing the path, and the file is unchanged', async () => {
    const dir = scratch();
    try {
      const file = path.join(dir, 'plan.md');
      fs.writeFileSync(file, 'changed meanwhile', 'utf8');
      const docs = await load();
      await assert.rejects(docs.write(file, 'mine', 'the old text'), (e) => e.message.includes(file));
      assert.equal(fs.readFileSync(file, 'utf8'), 'changed meanwhile');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('(6) write to a .md path that does not exist rejects with a message containing the path and creates no file', async () => {
    const dir = scratch();
    try {
      const file = path.join(dir, 'absent.md');
      const docs = await load();
      await assert.rejects(docs.write(file, 'x', ''), (e) => e.message.includes(file));
      assert.equal(fs.existsSync(file), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
