// The engine heap argument of the keystroke-lag window test (src/test-visual/lag-figures.ts, engineHeapArgument). No vscode host.
// The file is compiled alone with the package's TypeScript compiler into a fresh folder, and the compiled module is imported.
import { before, describe, it } from 'node:test';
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

let mod;

/** Compile the figures module alone and import it: the test asks only what the module answers. */
before(async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagheap-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'test-visual', 'lag-figures.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(pkgRoot, 'src', 'test-visual'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  mod = await import(pathToFileURL(path.join(outDir, 'lag-figures.js')).href);
});

describe('engineHeapArgument', () => {
  it('gives the default heap for an unset or empty value', () => {
    assert.equal(mod.engineHeapArgument(undefined), '-Xmx768m');
    assert.equal(mod.engineHeapArgument(''), '-Xmx768m');
  });

  it('gives the heap of a whole number with g', () => {
    assert.equal(mod.engineHeapArgument('3g'), '-Xmx3g');
  });

  it('gives the heap of a whole number with m', () => {
    assert.equal(mod.engineHeapArgument('768m'), '-Xmx768m');
  });

  it('accepts the capital letter G', () => {
    assert.equal(mod.engineHeapArgument('2G'), '-Xmx2G');
  });

  for (const raw of ['3', 'g', '0m', '3 g', 'abc']) {
    it(`throws, naming the raw value, for '${raw}'`, () => {
      assert.throws(
        () => mod.engineHeapArgument(raw),
        (err) => err instanceof Error
          && err.message === `JAWATA_Z16_ENGINE_HEAP must be a number and m or g, such as 768m or 3g, got '${raw}'`,
      );
    });
  }
});

// The window test's wiring (src/test-visual/s27-z16-lag.test.ts): read as text, since the window test runs only in a window.
const windowTestPath = path.join(pkgRoot, 'src', 'test-visual', 's27-z16-lag.test.ts');
const windowTest = fs.readFileSync(windowTestPath, 'utf8');

describe('the window test wiring', () => {
  it('takes the resident engine heap from JAWATA_Z16_ENGINE_HEAP', () => {
    assert.ok(windowTest.includes('engineHeapArgument(process.env.JAWATA_Z16_ENGINE_HEAP)'));
    assert.ok(!windowTest.includes("'-Xmx768m'"));
  });

  it('writes the resident engine log from after the typing', () => {
    assert.ok(windowTest.includes('engineLogAfter: resident ? resident.logTail(200) : null'));
  });

  it('lets the engine log tail take a count, defaulting to 60', () => {
    assert.ok(windowTest.includes('logTail(count = 60)'));
  });

  it('names JAWATA_Z16_ENGINE_HEAP in its header comment', () => {
    const header = windowTest.split('\n').slice(0, 5).join('\n');
    assert.ok(header.includes('JAWATA_Z16_ENGINE_HEAP'));
  });
});

describe('the window test wiring of the slash baseline', () => {
  it('names JAWATA_Z16_LAG_SLASH in the window test', () => {
    assert.ok(windowTest.includes('JAWATA_Z16_LAG_SLASH'));
  });

  it('types the text through typedText with the slash flag', () => {
    assert.ok(windowTest.includes("typedText(process.env.JAWATA_Z16_TEXT ?? 'fix the failing build and run the tests again after that ', slash)"));
  });

  it('checks the label with labelAllowed and the slash flag', () => {
    assert.ok(windowTest.includes('labelAllowed(label, slash)'));
  });

  it('writes the leading slash flag into the run figures', () => {
    assert.ok(windowTest.includes('leadingSlash: slash'));
  });

  it('names JAWATA_Z16_LAG_SLASH in its first six lines', () => {
    const header = windowTest.split('\n').slice(0, 6).join('\n');
    assert.ok(header.includes('JAWATA_Z16_LAG_SLASH'));
  });
});
