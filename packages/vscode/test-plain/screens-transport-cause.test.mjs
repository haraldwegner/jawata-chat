// The transport over the global fetch (src/host/screensTransport.ts) on its own: when fetch rejects before any HTTP status, the
// message names the cause (its code, or else its message), so a refusal reads as ECONNREFUSED and not as a bare "fetch failed".
// The file is compiled with the package's TypeScript compiler into a fresh folder and imported; globalThis.fetch is replaced by a
// fake for each test and restored afterwards.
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
const host = path.join(pkgRoot, 'src', 'host');

let outDir;
let transport;
const realFetch = globalThis.fetch;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenstransportcause-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(host, 'screensTransport.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--lib', 'es2022,dom', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  transport = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensTransport.js')).href);
});

after(() => {
  globalThis.fetch = realFetch;
  fs.rmSync(outDir, { recursive: true, force: true });
});

// Replaces globalThis.fetch with one that rejects with the given error.
function failingFetch(error) {
  globalThis.fetch = async () => {
    throw error;
  };
}

// The message of the error a promise rejects with; fails the test when it resolves.
async function rejectionMessage(promise) {
  try {
    await promise;
  } catch (error) {
    return error.message;
  }
  assert.fail('the call was expected to reject');
}

const withCode = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });

describe('fetchTransport names the cause of a fetch that rejects before any status', () => {
  it('post rejects with a message that contains fetch failed: ECONNREFUSED when the cause has that code', async () => {
    failingFetch(withCode());
    const message = await rejectionMessage(transport.fetchTransport.post('http://127.0.0.1:1/x', {}, '{}'));
    assert.ok(message.includes('fetch failed: ECONNREFUSED'), message);
  });

  it('post names the cause message when the cause has no code: fetch failed: self signed certificate', async () => {
    failingFetch(Object.assign(new TypeError('fetch failed'), { cause: new Error('self signed certificate') }));
    const message = await rejectionMessage(transport.fetchTransport.post('http://127.0.0.1:1/x', {}, '{}'));
    assert.ok(message.includes('fetch failed: self signed certificate'), message);
  });

  it('post keeps the message exactly fetch failed when there is no cause', async () => {
    failingFetch(new TypeError('fetch failed'));
    const message = await rejectionMessage(transport.fetchTransport.post('http://127.0.0.1:1/x', {}, '{}'));
    assert.equal(message, 'fetch failed');
  });

  it('stream rejects with a message that contains fetch failed: ECONNREFUSED when the cause has that code', async () => {
    failingFetch(withCode());
    const message = await rejectionMessage(
      transport.fetchTransport.stream('http://127.0.0.1:1/events', {}, () => {}, () => {}),
    );
    assert.ok(message.includes('fetch failed: ECONNREFUSED'), message);
  });
});
