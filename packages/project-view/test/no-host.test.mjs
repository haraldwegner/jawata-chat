// The project page knows no host: nothing from a host is imported, and the package depends on React only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../src/', import.meta.url);
const sources = readdirSync(dir, { recursive: true }).filter(f => /\.(ts|tsx)$/.test(String(f)))
  .map(f => ({ name: String(f), text: readFileSync(new URL(String(f), dir), 'utf8') }));

/** The names of the files that reach a host. */
const reachHost = (files) => files
  .filter(f => /from\s+['"]vscode['"]|acquireVsCodeApi|@tauri-apps|org\.eclipse|jawataHostCall|--vscode-/.test(f.text))
  .map(f => f.name);

/** The bare module names the files import, statically or dynamically. */
const importsOf = (files) => new Set(files.flatMap(f => [...f.text.matchAll(/(?<![\w'"$.])(?:from|import)\s*\(?\s*['"]([^'".][^'"]*)['"]/g)].map(m => m[1])));

test('the project page reaches no host', () => {
  assert.deepEqual(reachHost(sources), []);
});

test('the project page imports nothing but React and its own files', () => {
  assert.deepEqual([...importsOf(sources)].filter(name => name !== 'react' && name !== 'react-dom/client'), []);
});

test('the port names the two choosers, each optional, and neither mentions a host', () => {
  const port = sources.find(f => f.name === 'ProjectSource.ts').text;
  assert.match(port, /choosePlansFolder\?\(\)\s*:\s*Promise<PlansFolderAnswer \| null>/);
  assert.match(port, /chooseFile\?\(title: string\)\s*:\s*Promise<string \| null>/);
  assert.doesNotMatch(port, /\bvscode\b/i);
});

test('the package depends on React only, on no host', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}).filter(d => d !== 'react'), []);
  assert.ok(Object.keys(pkg.dependencies ?? {}).includes('react'), 'React is the dependency');
  const hosts = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(d => d === 'vscode' || d.startsWith('@vscode/') || d.startsWith('@tauri-apps/'));
  assert.deepEqual(hosts, []);
});
