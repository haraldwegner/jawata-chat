// The port package depends on no UI framework and on no other @jawata package, and its source imports no bare module.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const srcDir = new URL('src/', root);
const sources = readdirSync(srcDir, { recursive: true }).filter(f => /\.ts$/.test(String(f)))
  .map(f => ({ name: String(f), text: readFileSync(new URL(String(f), srcDir), 'utf8') }));

const SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

/** The names a manifest lists that are a UI framework or a jawata package. */
const forbiddenIn = (m) => SECTIONS.flatMap(s => Object.keys(m[s] ?? {}))
  .filter(n => n === 'react' || n === 'react-dom' || n.startsWith('@jawata/'));

/** The bare module names the files import. */
const bareImportsOf = (files) => new Set(files.flatMap(f =>
  [...f.text.matchAll(/(?<![\w'"$.])(?:from|import)\s*\(?\s*['"]([^'".][^'"]*)['"]/g)].map(m => m[1])));

test('the manifest lists neither react nor react-dom, and no @jawata package', () => {
  assert.deepEqual(forbiddenIn(manifest), []);
});

test('control: the manifest check names react when a manifest lists it under dependencies', () => {
  assert.deepEqual(forbiddenIn({ dependencies: { react: '^19.0.0' } }), ['react']);
});

test('no .ts file under src imports a bare module', () => {
  assert.deepEqual([...bareImportsOf(sources)], []);
});

test('control: the import check names react when a file imports it', () => {
  assert.deepEqual([...bareImportsOf([{ name: 'a.ts', text: "import { useState } from 'react';" }])], ['react']);
});
