// The title bar's refresh and import functions (src/host/titleBarCommands.ts) on their own: no vscode host. The file is compiled alone with the
// package's TypeScript compiler into a fresh folder, and the compiled module is imported. Every stand-in dep records into its own array.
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
const sourceFile = path.join(pkgRoot, 'src', 'host', 'titleBarCommands.ts');

let titleBar;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'titlebar-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, sourceFile,
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  titleBar = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'titleBarCommands.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

/** Stand-in deps: each call is recorded; the options set what the plans folder, the confirm and the snapshot give. */
function deps({ plans = '/p/plans', confirmAnswer = true, chooserAnswer = '/p/chosen', snapshot = () => Promise.resolve({ refresh: { state: 'done' } }) } = {}) {
  const commands = [];
  const confirms = [];
  const running = [];
  const opened = [];
  const choosers = [];
  return {
    commands,
    confirms,
    running,
    opened,
    choosers,
    plansFolder: () => plans,
    command: (c) => { commands.push(c); return Promise.resolve({ ok: true }); },
    confirm: (question, button) => { confirms.push([question, button]); return Promise.resolve(confirmAnswer); },
    snapshot,
    setRefreshRunning: (value) => { running.push(value); },
    open: (file) => { opened.push(file); },
    choosePlansFolder: () => { choosers.push(true); return Promise.resolve(chooserAnswer); },
  };
}

describe('openPlansFolderNow', () => {
  it('opens the plans folder once when it ends in no slash', () => {
    const d = deps({ plans: '/p/plans' });
    titleBar.openPlansFolderNow(d);
    assert.deepEqual(d.opened, ['/p/plans']);
  });

  it('opens the plans folder with the trailing slashes removed when it ends in a slash', () => {
    const d = deps({ plans: '/p/plans/' });
    titleBar.openPlansFolderNow(d);
    assert.deepEqual(d.opened, ['/p/plans']);
  });

  it('opens nothing while no plans folder is named, null or the empty string', () => {
    const none = deps({ plans: null });
    titleBar.openPlansFolderNow(none);
    const empty = deps({ plans: '' });
    titleBar.openPlansFolderNow(empty);
    assert.equal(none.opened.length, 0);
    assert.equal(empty.opened.length, 0);
  });
});

describe('openWorkflowFileNow', () => {
  it('opens project-control.json in the plans folder once, for a plans folder with and without a trailing slash', () => {
    const slash = deps({ plans: '/p/plans/' });
    titleBar.openWorkflowFileNow(slash);
    assert.deepEqual(slash.opened, ['/p/plans/project-control.json']);
    const bare = deps({ plans: '/p/plans' });
    titleBar.openWorkflowFileNow(bare);
    assert.deepEqual(bare.opened, ['/p/plans/project-control.json']);
  });

  it('opens nothing while no plans folder is named', () => {
    const none = deps({ plans: null });
    titleBar.openWorkflowFileNow(none);
    assert.equal(none.opened.length, 0);
  });
});

describe('changePlansFolderNow', () => {
  it('calls the chooser once and sends no command', async () => {
    const d = deps();
    await titleBar.changePlansFolderNow(d);
    assert.equal(d.choosers.length, 1);
    assert.equal(d.commands.length, 0);
  });

  it('resolves when the chooser answers null, the person having cancelled', async () => {
    const d = deps({ chooserAnswer: null });
    await titleBar.changePlansFolderNow(d);
    assert.equal(d.choosers.length, 1);
  });
});

describe('refreshProjectNow', () => {
  it('sends exactly one give_order of kind REFRESH with the plans folder the engine named', () => {
    const d = deps({ plans: '/p/plans' });
    titleBar.refreshProjectNow(d);
    assert.deepEqual(d.commands, [{ name: 'give_order', arguments: { kind: 'REFRESH', subject: '/p/plans' } }]);
  });

  it('sends nothing while no plans folder is named, null or the empty string', () => {
    const none = deps({ plans: null });
    titleBar.refreshProjectNow(none);
    const empty = deps({ plans: '' });
    titleBar.refreshProjectNow(empty);
    assert.equal(none.commands.length, 0);
    assert.equal(empty.commands.length, 0);
  });
});

describe('readRefreshRunning', () => {
  it('sets the running flag true for the refresh states waiting and running', async () => {
    for (const state of ['waiting', 'running']) {
      const d = deps({ snapshot: () => Promise.resolve({ refresh: { state } }) });
      titleBar.readRefreshRunning(d);
      await new Promise(r => setTimeout(r, 0));
      assert.deepEqual(d.running, [true], `state ${state}`);
    }
  });

  it('sets the running flag false for another state and for no refresh at all', async () => {
    const done = deps({ snapshot: () => Promise.resolve({ refresh: { state: 'done' } }) });
    titleBar.readRefreshRunning(done);
    const none = deps({ snapshot: () => Promise.resolve({ refresh: null }) });
    titleBar.readRefreshRunning(none);
    await new Promise(r => setTimeout(r, 0));
    assert.deepEqual(done.running, [false]);
    assert.deepEqual(none.running, [false]);
  });

  it('sets nothing when the snapshot read is rejected', async () => {
    const d = deps({ snapshot: () => Promise.reject(new Error('no engine')) });
    titleBar.readRefreshRunning(d);
    await new Promise(r => setTimeout(r, 0));
    assert.equal(d.running.length, 0);
  });
});

describe('importExistingSprintsNow', () => {
  it('asks the question with the Import button and sends nothing when the answer is no', async () => {
    const d = deps({ confirmAnswer: false });
    await titleBar.importExistingSprintsNow(d);
    assert.deepEqual(d.confirms, [['Import the existing sprints of this project?', 'Import']]);
    assert.equal(d.commands.length, 0);
  });

  it('sends exactly one give_order of kind IMPORT with the plans folder as subject when the answer is yes', async () => {
    const d = deps({ plans: '/p/plans', confirmAnswer: true });
    await titleBar.importExistingSprintsNow(d);
    assert.deepEqual(d.commands, [{ name: 'give_order', arguments: { kind: 'IMPORT', subject: '/p/plans' } }]);
  });

  it('sends the import with the empty string as subject when no plans folder is named', async () => {
    const d = deps({ plans: null, confirmAnswer: true });
    await titleBar.importExistingSprintsNow(d);
    assert.deepEqual(d.commands, [{ name: 'give_order', arguments: { kind: 'IMPORT', subject: '' } }]);
  });

  const OLD = 'Import the existing sprints of this project?';
  const withWords = (IMPORT) => () => Promise.resolve({ refresh: null, orderWords: { IMPORT } });

  it('asks the engine sentence of orderWords.IMPORT with the Import button, and sends one give_order IMPORT when the answer is yes', async () => {
    const d = deps({ plans: '/p/plans', confirmAnswer: true, snapshot: withWords('Bring in the sprints made before?') });
    await titleBar.importExistingSprintsNow(d);
    assert.deepEqual(d.confirms, [['Bring in the sprints made before?', 'Import']]);
    assert.deepEqual(d.commands, [{ name: 'give_order', arguments: { kind: 'IMPORT', subject: '/p/plans' } }]);
  });

  it('asks a different engine sentence when the engine names one, the title bar holding no sentence of its own for it', async () => {
    const d = deps({ confirmAnswer: false, snapshot: withWords('Take over the older sprints?') });
    await titleBar.importExistingSprintsNow(d);
    assert.deepEqual(d.confirms, [['Take over the older sprints?', 'Import']]);
  });

  it('asks the old sentence when orderWords.IMPORT is absent, when orderWords is absent, when it is the empty string, and when it is not text', async () => {
    const snapshots = [
      () => Promise.resolve({ refresh: null, orderWords: {} }),
      () => Promise.resolve({ refresh: null }),
      withWords(''),
      withWords(42),
    ];
    for (const snapshot of snapshots) {
      const d = deps({ confirmAnswer: false, snapshot });
      await titleBar.importExistingSprintsNow(d);
      assert.deepEqual(d.confirms, [[OLD, 'Import']]);
    }
  });

  it('asks the old sentence and still asks Import when the snapshot read is rejected; a yes then sends the import', async () => {
    const d = deps({ plans: '/p/plans', confirmAnswer: true, snapshot: () => Promise.reject(new Error('no engine')) });
    await titleBar.importExistingSprintsNow(d);
    assert.deepEqual(d.confirms, [[OLD, 'Import']]);
    assert.deepEqual(d.commands, [{ name: 'give_order', arguments: { kind: 'IMPORT', subject: '/p/plans' } }]);
  });

  it('sends nothing on no when the engine words are asked', async () => {
    const d = deps({ plans: '/p/plans', confirmAnswer: false, snapshot: withWords('Bring in the sprints made before?') });
    await titleBar.importExistingSprintsNow(d);
    assert.equal(d.commands.length, 0);
  });
});

describe('the exports', () => {
  it('exports the refresh and import functions and no releaseNow and no readReleaseBound', () => {
    assert.equal(typeof titleBar.refreshProjectNow, 'function');
    assert.equal(typeof titleBar.importExistingSprintsNow, 'function');
    assert.equal(typeof titleBar.readRefreshRunning, 'function');
    assert.equal(typeof titleBar.openPlansFolderNow, 'function');
    assert.equal(typeof titleBar.changePlansFolderNow, 'function');
    assert.equal(typeof titleBar.openWorkflowFileNow, 'function');
    assert.equal(titleBar.releaseNow, undefined);
    assert.equal(titleBar.readReleaseBound, undefined);
  });
});
