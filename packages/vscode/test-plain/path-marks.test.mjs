// The marks view (src/host/pathMarks.ts) on its own: no vscode host. The file is compiled alone with the package's TypeScript
// compiler into a fresh folder, and the compiled module is imported.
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

let marksMod;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pathmarks-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'pathMarks.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    // the host module reads node's file system: the compile runs in a fresh folder, so node's types are named from the repository
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  marksMod = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'pathMarks.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

const row = (p, mark, meaning, propagate) => ({ path: p, mark, meaning, propagate });

/** A view that records every fire call. */
function recordingView() {
  const fired = [];
  const view = new marksMod.PathMarksView(paths => fired.push(paths));
  return { view, fired };
}

describe('decorationFor', () => {
  it('a WAITS row answers the waiting badge, its colour, its meaning as tooltip and propagate true', () => {
    const { view } = recordingView();
    view.update([row('/p/plans/28i', 'WAITS', 'Waits for you.', true)]);
    assert.deepEqual(view.decorationFor('/p/plans/28i'), {
      badge: '☞', colour: 'list.warningForeground', tooltip: 'Waits for you.', propagate: true,
    });
  });

  it('a REFUSED row answers the refused badge and colour and propagate true', () => {
    const { view } = recordingView();
    view.update([row('/p/plans/28i', 'REFUSED', 'Refused.', true)]);
    const d = view.decorationFor('/p/plans/28i');
    assert.equal(d.badge, '✗');
    assert.equal(d.colour, 'list.errorForeground');
    assert.equal(d.propagate, true);
  });

  it('a RUNNING row answers the running badge and colour and propagate false', () => {
    const { view } = recordingView();
    view.update([row('/p/a.md', 'RUNNING', 'Runs.', false)]);
    const d = view.decorationFor('/p/a.md');
    assert.equal(d.badge, '⌛');
    assert.equal(d.colour, 'testing.iconPassed');
    assert.equal(d.propagate, false);
  });

  it('a BREAK row answers the break badge and colour and propagate false', () => {
    const { view } = recordingView();
    view.update([row('/p/a.md', 'BREAK', 'Breaks.', false)]);
    const d = view.decorationFor('/p/a.md');
    assert.equal(d.badge, '☕');
    assert.equal(d.colour, 'descriptionForeground');
    assert.equal(d.propagate, false);
  });

  it('a DONE row answers the done badge and colour and propagate false', () => {
    const { view } = recordingView();
    view.update([row('/p/a.md', 'DONE', 'Done.', false)]);
    const d = view.decorationFor('/p/a.md');
    assert.equal(d.badge, '✓');
    assert.equal(d.colour, 'gitDecoration.addedResourceForeground');
    assert.equal(d.propagate, false);
  });

  it('the badge of each of the five mark words, read through decorationFor, is one UTF-16 code unit', () => {
    const words = ['REFUSED', 'WAITS', 'RUNNING', 'BREAK', 'DONE'];
    for (const word of words) {
      const { view } = recordingView();
      view.update([row('/p/m.md', word, 'Means.', false)]);
      const decoration = view.decorationFor('/p/m.md');
      assert.ok(decoration, `${word} decoration`);
      assert.equal(decoration.badge.length, 1, `${word} badge`);
    }
    assert.equal(words.length, 5);
  });

  it('a Windows path with backslashes and an upper-case drive finds the row written with forward slashes and a lower-case drive', () => {
    const { view } = recordingView();
    view.update([row('c:/a/B/plans', 'WAITS', 'Waits.', true)]);
    assert.equal(view.decorationFor('C:\\a\\B\\plans').badge, '☞');
  });

  it('a path with no row answers undefined', () => {
    const { view } = recordingView();
    view.update([row('/p/a.md', 'DONE', 'Done.', false)]);
    assert.equal(view.decorationFor('/p/other.md'), undefined);
  });
});

describe('links: one host function reads a path as the engine does (links resolved)', () => {
  /** A real folder and a link to it under os.tmpdir(); the folder is removed after. */
  function withLink(run) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'marks-link-'));
    try {
      const real = path.join(base, 'real-plans');
      fs.mkdirSync(real);
      const link = path.join(base, 'link-plans');
      fs.symlinkSync(real, link, 'dir');
      run({ real, link });
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  }

  it('a mark whose path goes through the link is found by the real path', () => {
    withLink(({ real, link }) => {
      const { view } = recordingView();
      view.update([row(path.join(link, '28i'), 'WAITS', 'Waits for you.', true)]);
      assert.equal(view.decorationFor(path.join(real, '28i'))?.badge, '☞');
    });
  });

  it('a mark whose path is the real path is found by the path through the link', () => {
    withLink(({ real, link }) => {
      const { view } = recordingView();
      view.update([row(path.join(real, '28i'), 'DONE', 'Done.', false)]);
      assert.equal(view.decorationFor(path.join(link, '28i'))?.badge, '✓');
    });
  });

  it('a path that does not exist yet is read by its nearest existing ancestor, resolved, and the rest appended', () => {
    withLink(({ real, link }) => {
      const { view } = recordingView();
      view.update([row(path.join(link, 'not-yet', 'spec.md'), 'RUNNING', 'Runs.', false)]);
      assert.equal(view.decorationFor(path.join(real, 'not-yet', 'spec.md'))?.badge, '⌛');
    });
  });
});

describe('update', () => {
  it('two new rows fire once with both paths', () => {
    const { view, fired } = recordingView();
    view.update([row('/p/a.md', 'DONE', 'Done.', false), row('/p/b.md', 'RUNNING', 'Runs.', false)]);
    assert.deepEqual(fired, [['/p/a.md', '/p/b.md']]);
  });

  it('a second update with the same rows fires nothing', () => {
    const { view, fired } = recordingView();
    const rows = [row('/p/a.md', 'DONE', 'Done.', false), row('/p/b.md', 'RUNNING', 'Runs.', false)];
    view.update(rows);
    view.update(rows.map(r => ({ ...r })));
    assert.equal(fired.length, 1);
  });

  it('a second update with one row changed, one removed and one added fires once with exactly those three paths', () => {
    const { view, fired } = recordingView();
    view.update([row('/p/a.md', 'DONE', 'Done.', false), row('/p/b.md', 'RUNNING', 'Runs.', false), row('/p/c.md', 'BREAK', 'Breaks.', false)]);
    fired.length = 0;
    view.update([row('/p/a.md', 'WAITS', 'Waits.', true), row('/p/c.md', 'BREAK', 'Breaks.', false), row('/p/d.md', 'DONE', 'Done.', false)]);
    assert.equal(fired.length, 1);
    assert.deepEqual([...fired[0]].sort(), ['/p/a.md', '/p/b.md', '/p/d.md']);
  });

  it('a path that has a row twice keeps the last', () => {
    const { view } = recordingView();
    view.update([row('/p/a.md', 'DONE', 'First.', false), row('/p/a.md', 'BREAK', 'Last.', false)]);
    assert.equal(view.decorationFor('/p/a.md').badge, '☕');
  });
});

describe('followMarks', () => {
  /** A stand-in source: its snapshot answers the given value, and the registered listener is kept so a test can call it. */
  function standIn(answers) {
    const state = { listener: null, unsubscribed: 0, reads: 0 };
    const source = {
      snapshot: async () => {
        state.reads++;
        const next = answers.shift();
        if (next instanceof Error) { throw next; }
        return next;
      },
      onChanged(listener) {
        state.listener = listener;
        return () => { state.unsubscribed++; state.listener = null; };
      },
    };
    return { source, state };
  }

  it('reads once at once, then again after the news', async () => {
    const { source, state } = standIn([
      { marks: [row('/p/a.md', 'DONE', 'Done.', false)], plansFolder: '/p/plans' },
      { marks: [row('/p/a.md', 'BREAK', 'Breaks.', false)], plansFolder: '/p/plans' },
    ]);
    const { view } = recordingView();
    const sub = marksMod.followMarks(source, view);
    await new Promise(r => setTimeout(r, 5));
    assert.equal(state.reads, 1);
    state.listener();
    await new Promise(r => setTimeout(r, 5));
    assert.equal(state.reads, 2);
    assert.equal(view.decorationFor('/p/a.md').badge, '☕');
    sub.dispose();
  });

  it('passes plansFolder to onPlansFolder each time', async () => {
    const { source, state } = standIn([
      { marks: [], plansFolder: '/p/one' },
      { marks: [], plansFolder: '/p/two' },
    ]);
    const { view } = recordingView();
    const seen = [];
    const sub = marksMod.followMarks(source, view, folder => seen.push(folder));
    await new Promise(r => setTimeout(r, 5));
    state.listener();
    await new Promise(r => setTimeout(r, 5));
    assert.deepEqual(seen, ['/p/one', '/p/two']);
    sub.dispose();
  });

  it('ignores a rejecting snapshot without throwing', async () => {
    const { source, state } = standIn([new Error('the engine is busy')]);
    const { view } = recordingView();
    const sub = marksMod.followMarks(source, view);
    await new Promise(r => setTimeout(r, 5));
    assert.equal(state.reads, 1);
    sub.dispose();
  });

  it('after dispose the listener is unsubscribed', async () => {
    const { source, state } = standIn([{ marks: [], plansFolder: null }]);
    const { view } = recordingView();
    const sub = marksMod.followMarks(source, view);
    await new Promise(r => setTimeout(r, 5));
    sub.dispose();
    assert.equal(state.unsubscribed, 1);
  });
});
