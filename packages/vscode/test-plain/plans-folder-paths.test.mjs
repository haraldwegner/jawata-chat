// The list behind the right-click entry Start a sprint (src/host/plansFolderPaths.ts) on its own: no vscode host. The file is compiled
// alone with the package's TypeScript compiler into a fresh folder, and the compiled module is imported. Folders are made under os.tmpdir().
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

let listing;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plansfolderpaths-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'plansFolderPaths.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    // the host module reads node's file system: the compile runs in a fresh folder, so node's types are named from the repository
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  listing = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'plansFolderPaths.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

/** A plans folder with a sprint folder, two documents, a text file, a dot folder and a node_modules folder; removed after `run`. */
function withPlans(run) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'plansfolderpaths-tree-'));
  try {
    const plans = path.join(base, 'plans');
    fs.mkdirSync(path.join(plans, '28i'), { recursive: true });
    fs.mkdirSync(path.join(plans, '.git'));
    fs.mkdirSync(path.join(plans, 'node_modules'));
    fs.writeFileSync(path.join(plans, 'README.md'), '');
    fs.writeFileSync(path.join(plans, '28i', 'spec.md'), '');
    fs.writeFileSync(path.join(plans, '28i', 'notes.txt'), '');
    fs.writeFileSync(path.join(plans, '.git', 'hidden.md'), '');
    fs.writeFileSync(path.join(plans, 'node_modules', 'dep.md'), '');
    run(plans);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}

describe('listPlansFolderPaths', () => {
  it('holds the plans folder, its sub-folders and its .md files by whole path, and nothing else', () => {
    withPlans(plans => {
      const paths = listing.listPlansFolderPaths(plans);
      assert.deepEqual([...paths].sort(), [
        plans,
        path.join(plans, '28i'),
        path.join(plans, '28i', 'spec.md'),
        path.join(plans, 'README.md'),
      ].sort());
    });
  });

  it('is empty when no folder is named, and when the folder is not there', () => {
    assert.deepEqual(listing.listPlansFolderPaths(null), []);
    assert.deepEqual(listing.listPlansFolderPaths(path.join(os.tmpdir(), 'plansfolderpaths-no-such-folder-x')), []);
  });

  it('skips node_modules and dot folders, with what they hold', () => {
    withPlans(plans => {
      const paths = listing.listPlansFolderPaths(plans);
      assert.ok(!paths.some(p => p.includes('node_modules') || p.includes(`${path.sep}.git`)));
    });
  });

  it('holds at most the limit it is given', () => {
    withPlans(plans => {
      assert.equal(listing.listPlansFolderPaths(plans, 2).length, 2);
    });
  });
});
