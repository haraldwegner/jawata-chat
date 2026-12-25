// The screens reach the host only through the port: no file of src imports the Tauri API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../src/', import.meta.url);
const sources = readdirSync(dir, { recursive: true })
  .filter(f => /\.(svelte|ts)$/.test(String(f)))
  .map(f => ({ name: String(f), text: readFileSync(new URL(String(f), dir), 'utf8') }));

/** The import paths of a file: static `from "..."` and dynamic `import("...")`. */
const importPaths = (text) => [
  ...[...text.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)],
  ...[...text.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)],
].map(m => m[1]);

/** Each file and import path that the test picks out. */
const offending = (files, picks) => files.flatMap(f => importPaths(f.text).filter(picks).map(p => ({ file: f.name, path: p })));

/** One line per offending import: the file and its import path. */
const report = (list) => list.map(o => `${o.file}: ${o.path}`).join('\n');

const isTauriApi = (p) => p.includes('api/tauri');
const isTauriScope = (p) => p.startsWith('@tauri-apps');

test('no file under src imports a path that contains api/tauri', () => {
  const list = offending(sources, isTauriApi);
  assert.equal(list.length, 0, `${list.length} import(s) of api/tauri:\n${report(list)}`);
});

test('no file under src imports a path that starts with @tauri-apps', () => {
  const list = offending(sources, isTauriScope);
  assert.equal(list.length, 0, `${list.length} import(s) of @tauri-apps:\n${report(list)}`);
});

test('the failure message lists each offending file and its import path', () => {
  const planted = [
    { name: 'x.svelte', text: "import { a } from '../lib/api/tauri.ts';" },
    { name: 'y.ts', text: "const m = await import('@tauri-apps/api/core');" },
    { name: 'z.ts', text: "import { b } from './local.ts';" },
  ];
  assert.equal(report(offending(planted, p => isTauriApi(p) || isTauriScope(p))),
    'x.svelte: ../lib/api/tauri.ts\ny.ts: @tauri-apps/api/core');
});
