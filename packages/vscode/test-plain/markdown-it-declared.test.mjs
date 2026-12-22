// The markdown-it library is declared as a devDependency of packages/vscode (wave B, task T3 of 28i Stage 2). The tests read the
// manifest and the lock as JSON: no vscode host, no compile. The plugin in src/markdown/criticMarkdownIt.ts stays free of the
// library; only the tests that require it from the repository's node_modules need it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');

const manifest = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package-lock.json'), 'utf8'));
const pluginSource = fs.readFileSync(path.join(pkgRoot, 'src', 'markdown', 'criticMarkdownIt.ts'), 'utf8');

describe('markdown-it is declared as a devDependency of packages/vscode', () => {
  it('names markdown-it in the manifest with a 14.x range that the installed 14.x copy satisfies', () => {
    const range = manifest.devDependencies?.['markdown-it'];
    assert.ok(range !== undefined, 'packages/vscode/package.json devDependencies names no markdown-it');
    assert.ok(range.startsWith('^14.'), `range ${range} does not start with ^14.`);
    const installed = lock.packages['node_modules/markdown-it']?.version;
    assert.ok(installed !== undefined, 'package-lock.json has no node_modules/markdown-it entry');
    assert.ok(installed.startsWith('14.'), `installed markdown-it ${installed} is not 14.x`);
  });

  it('records the same range in the lock entry of packages/vscode as the manifest', () => {
    const range = manifest.devDependencies?.['markdown-it'];
    assert.ok(range !== undefined, 'packages/vscode/package.json devDependencies names no markdown-it');
    const lockRange = lock.packages['packages/vscode']?.devDependencies?.['markdown-it'];
    assert.equal(lockRange, range);
  });
});

describe('the critic markdown-it plugin stays free of the library', () => {
  it('does not import or require markdown-it in src/markdown/criticMarkdownIt.ts', () => {
    assert.ok(!/from\s+['"]markdown-it['"]/.test(pluginSource), 'plugin imports markdown-it');
    assert.ok(!/require\(\s*['"]markdown-it['"]\s*\)/.test(pluginSource), 'plugin requires markdown-it');
  });
});
