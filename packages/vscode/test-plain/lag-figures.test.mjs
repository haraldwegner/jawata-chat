// The lag figures (src/test-visual/lag-figures.ts): summaries of a measured list, the outcome of each blank-ending keystroke's
// phrase, and the verdict against the limit. No vscode host. The file is compiled alone with the package's TypeScript compiler
// into a fresh folder, and the compiled module is imported.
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
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagfigures-'));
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

/** The whole numbers from a to b, in order. */
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

describe('summarize', () => {
  it('gives the median of an odd and of an even list', () => {
    assert.equal(mod.summarize([3, 1, 2]).median, 2);
    assert.equal(mod.summarize([4, 1, 3, 2]).median, 2.5);
  });

  it('gives the nearest-rank 95th percentile: 19 of 1..20 and 95 of 1..100', () => {
    assert.equal(mod.summarize(range(1, 20)).slowest5, 19);
    assert.equal(mod.summarize(range(1, 100)).slowest5, 95);
  });

  it('gives count 0 and null figures for an empty list', () => {
    assert.deepEqual(mod.summarize([]), { count: 0, median: null, slowest5: null, max: null });
  });
});

describe('phraseOutcomes', () => {
  it('answers drawn-in-time with the delay when the phrase is drawn 80 ms after a blank and before the next key', () => {
    const keys = [
      { index: 0, downAt: 1000, endsWord: true, textAfter: 'a ' },
      { index: 1, downAt: 1200, endsWord: false, textAfter: 'a b' },
    ];
    const shown = [{ text: 'a ', phrase: 'x', at: 1080 }];
    assert.deepEqual(mod.phraseOutcomes(keys, shown, 200), [{ index: 0, outcome: 'drawn-in-time', delayMs: 80 }]);
  });

  it('answers drawn-late when the phrase is drawn after the next key went down', () => {
    const keys = [
      { index: 0, downAt: 1000, endsWord: true, textAfter: 'a ' },
      { index: 1, downAt: 1200, endsWord: false, textAfter: 'a b' },
    ];
    const shown = [{ text: 'a ', phrase: 'x', at: 1300 }];
    assert.equal(mod.phraseOutcomes(keys, shown, 200)[0].outcome, 'drawn-late');
  });

  it('answers none when no drawn phrase matches the text after the blank', () => {
    const keys = [{ index: 0, downAt: 1000, endsWord: true, textAfter: 'a ' }];
    const shown = [{ text: 'other ', phrase: 'x', at: 1050 }];
    assert.equal(mod.phraseOutcomes(keys, shown, 200)[0].outcome, 'none');
  });

  it('gives no outcome to a key that does not end a word', () => {
    const keys = [{ index: 0, downAt: 1000, endsWord: false, textAfter: 'a' }];
    assert.deepEqual(mod.phraseOutcomes(keys, [], 200), []);
  });
});

describe('verdict', () => {
  it('is within at 200 and over above 200, and no-figure for an empty summary', () => {
    assert.equal(mod.verdict({ count: 5, median: 10, slowest5: 200, max: 200 }, 200), 'within');
    assert.equal(mod.verdict({ count: 5, median: 10, slowest5: 200.1, max: 201 }, 200), 'over');
    assert.equal(mod.verdict({ count: 0, median: null, slowest5: null, max: null }, 200), 'no-figure');
  });
});

describe('typedText', () => {
  it('answers the text unchanged when the slash is off', () => {
    assert.equal(mod.typedText('fix the failing build ', false), 'fix the failing build ');
  });
  it('answers the text with a leading slash when the slash is on', () => {
    assert.equal(mod.typedText('fix the failing build ', true), '/fix the failing build ');
  });
  it('answers a text that already starts with a slash unchanged, with the slash on', () => {
    assert.equal(mod.typedText('/fix', true), '/fix');
  });
});

describe('labelAllowed', () => {
  it('allows model-on and model-off with the slash off and on', () => {
    for (const slash of [false, true]) {
      assert.equal(mod.labelAllowed('model-on', slash), true);
      assert.equal(mod.labelAllowed('model-off', slash), true);
    }
  });
  it('allows model-asked-nothing only with the slash on', () => {
    assert.equal(mod.labelAllowed('model-asked-nothing', false), false);
    assert.equal(mod.labelAllowed('model-asked-nothing', true), true);
  });
  it('refuses the empty label and an unknown label, with the slash on', () => {
    assert.equal(mod.labelAllowed('', true), false);
    assert.equal(mod.labelAllowed('model-maybe', true), false);
  });
});
