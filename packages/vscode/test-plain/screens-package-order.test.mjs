import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const pkg = JSON.parse(readFileSync(path.resolve(here, '..', 'package.json'), 'utf8'));
const scripts = pkg.scripts;

// The studio's page is taken from the jawata-studio commit studio.ref names, before webpack builds the bridge that loads it.
// build-studio-page.sh refuses a studio checkout that is missing, at another commit or holds uncommitted changes, so the page
// cannot be stale; the freshness check of the old Svelte copy (check-screens-fresh.mjs) is gone with the copy.
const EXPECTED_PACKAGE = 'bash ../../scripts/build-studio-page.sh && webpack --mode production --devtool hidden-source-map';

test('the package script equals the studio page step followed by webpack', () => {
  assert.equal(scripts.package, EXPECTED_PACKAGE);
});

test('in the package script the studio page step comes before webpack', () => {
  const s = scripts.package;
  const page = s.indexOf('build-studio-page.sh');
  const webpack = s.indexOf('webpack --mode production');
  assert.ok(page >= 0, 'studio page step found');
  assert.ok(webpack >= 0, 'webpack step found');
  assert.ok(page < webpack, 'studio page before webpack');
});

test('the vscode:prepublish script equals npm run package', () => {
  assert.equal(scripts['vscode:prepublish'], 'npm run package');
});

test('scripts/build-studio-page.sh exists and scripts/check-screens-fresh.mjs is gone', () => {
  assert.ok(existsSync(path.join(root, 'scripts', 'build-studio-page.sh')));
  assert.equal(existsSync(path.join(root, 'scripts', 'check-screens-fresh.mjs')), false);
});
