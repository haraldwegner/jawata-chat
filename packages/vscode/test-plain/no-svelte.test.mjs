// RD32 (his ruling 2026-12-28): jawata-chat holds no Svelte. The studio's 16 Svelte screens live only in jawata-studio, and the
// Screens view takes the page the studio builds from them (scripts/build-studio-page.sh). This reads the tracked files of the
// repository and every package.json, so a Svelte source or a Svelte dependency that comes back fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const tracked = () => execFileSync('git', ['-C', repoRoot, 'ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean);
const FORBIDDEN = ['svelte', 'svelte-loader', 'svelte-check', '@sveltejs/vite-plugin-svelte', '@jawata/studio-screens'];

test('no tracked file of jawata-chat is a .svelte file', () => {
  const svelte = tracked().filter((file) => file.endsWith('.svelte'));
  assert.deepEqual(svelte, [], `jawata-chat holds Svelte sources: ${svelte.join(', ')}`);
});

test('no package.json of jawata-chat depends on Svelte or on the old Svelte copy of the screens', () => {
  const found = [];
  for (const file of tracked().filter((f) => path.basename(f) === 'package.json')) {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, file), 'utf8'));
    for (const group of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const name of Object.keys(pkg[group] ?? {})) {
        if (FORBIDDEN.includes(name)) found.push(`${file} ${group} ${name}`);
      }
    }
  }
  assert.deepEqual(found, [], `Svelte dependencies: ${found.join('; ')}`);
});
