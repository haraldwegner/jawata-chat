// The built package names StartupProblem beside App and setHost, so the studio's main.ts can mount it; the component loads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

const index = new URL('../dist/src/index.js', import.meta.url);
const text = readFileSync(index, 'utf8');

// A loader for .svelte files, registered here: each file is compiled for the client and handed to node as a module.
const COMPILER = import.meta.resolve('svelte/compiler');
const HOOKS = `
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from ${JSON.stringify(COMPILER)};
export async function load(url, context, nextLoad) {
  if (!url.endsWith('.svelte')) return nextLoad(url, context);
  const { js } = compile(readFileSync(new URL(url), 'utf8'), { generate: 'client', filename: fileURLToPath(url) });
  return { format: 'module', source: js.code, shortCircuit: true };
}
`;
register('data:text/javascript,' + encodeURIComponent(HOOKS));

test('the built index holds an export line naming StartupProblem from a .svelte file', () => {
  const match = text.match(/export \{ default as StartupProblem \} from "([^"]+\.svelte)";/);
  assert.equal(match !== null, true, 'the built index exports StartupProblem as a default from a .svelte file');
});

test('the file that the StartupProblem line names loads through the loader and its default export is a function', async () => {
  const match = text.match(/export \{ default as StartupProblem \} from "([^"]+\.svelte)";/);
  const path = match ? match[1] : null;
  assert.equal(typeof path, 'string', 'the StartupProblem line gives a path');
  const mod = await import(new URL(path, index).href);
  assert.equal(typeof mod.default, 'function', 'the default export of StartupProblem is a function');
});

test('the built index still holds the export lines of App and setHost', () => {
  assert.equal(/export \{ default as App \} from "\.\/App\.svelte";/.test(text), true, 'App is still exported');
  assert.equal(/export \{ setHost \} from "\.\/lib\/api\/port\.js";/.test(text), true, 'setHost is still exported');
});
