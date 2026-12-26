import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const pkg = JSON.parse(readFileSync(path.resolve(here, '..', 'package.json'), 'utf8'));
const scripts = pkg.scripts;

const EXPECTED_PACKAGE =
  'npm --prefix ../.. run build --workspace @jawata/studio-screens && node ../../scripts/check-screens-fresh.mjs built && webpack --mode production --devtool hidden-source-map && node ../../scripts/check-screens-fresh.mjs bundle';

test('the package script equals the ordered build, built check, webpack, bundle check chain', () => {
  assert.equal(scripts.package, EXPECTED_PACKAGE);
});

test('in the package script the studio-screens build comes before the built check, which comes before webpack, which comes before the bundle check', () => {
  const s = scripts.package;
  const build = s.indexOf('run build --workspace @jawata/studio-screens');
  const built = s.indexOf('check-screens-fresh.mjs built');
  const webpack = s.indexOf('webpack --mode production');
  const bundle = s.indexOf('check-screens-fresh.mjs bundle');
  assert.ok(build >= 0, 'studio-screens build step found');
  assert.ok(built >= 0, 'built check found');
  assert.ok(webpack >= 0, 'webpack step found');
  assert.ok(bundle >= 0, 'bundle check found');
  assert.ok(build < built, 'build before built check');
  assert.ok(built < webpack, 'built check before webpack');
  assert.ok(webpack < bundle, 'webpack before bundle check');
});

test('the vscode:prepublish script equals npm run package', () => {
  assert.equal(scripts['vscode:prepublish'], 'npm run package');
});

test('the file scripts/check-screens-fresh.mjs exists under the repository root', () => {
  assert.ok(existsSync(path.join(root, 'scripts', 'check-screens-fresh.mjs')));
});
