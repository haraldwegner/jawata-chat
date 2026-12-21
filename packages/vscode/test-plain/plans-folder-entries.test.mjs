// The two right-click entries' functions (src/host/plansFolderEntries.ts) on their own: no vscode host. The file is compiled alone with the
// package's TypeScript compiler into a fresh folder, and the compiled module is imported. Every stand-in dep records into one `events` array.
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
const sourceFile = path.join(pkgRoot, 'src', 'host', 'plansFolderEntries.ts');

let entries;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plansentries-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, sourceFile,
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  entries = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'plansFolderEntries.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

const QUESTION_USE = 'Use plans as the plans folder? The record of your sprints moves there.';
const BUTTON_USE = 'Use as plans folder';

/** Stand-in deps: every call is recorded into `events`; `answers` sets what the confirm, the command and the plans folder give. */
function deps({ confirmAnswer = true, commandResult = { ok: true } } = {}) {
  const events = [];
  return {
    events,
    // The engine decides what is inside the plans folder: an entry that reads the folder to decide is wrong, so reading it throws.
    plansFolder: () => { throw new Error('an entry must not read the plans folder; the engine decides'); },
    tellPage: (answer) => { events.push(`page:${JSON.stringify(answer)}`); },
    confirm: (question, button) => { events.push(`confirm:${question}|${button}`); return Promise.resolve(confirmAnswer); },
    say: (message) => { events.push(`say:${message}`); },
    command: (command) => { events.push(`engine:${command.name}:${JSON.stringify(command.arguments)}`); return Promise.resolve(commandResult); },
    tellStudio: async (folder) => { await new Promise(r => setTimeout(r, 5)); events.push(`studio:${folder}`); },
  };
}

describe('nameThePlansFolder', () => {
  it('tells the studio first and the engine second, in that order, even when the studio answers after a tick', async () => {
    const d = deps();
    await entries.nameThePlansFolder(d, '/p/plans');
    assert.deepEqual(d.events.filter(e => e.startsWith('studio:') || e.startsWith('engine:')),
      ['studio:/p/plans', 'engine:use_plans_folder:{"path":"/p/plans"}']);
  });

  it('with an ok result that has said, says it once and answers the folder with no refusal', async () => {
    const d = deps({ commandResult: { ok: true, said: 'S' } });
    const answer = await entries.nameThePlansFolder(d, '/p/plans');
    assert.deepEqual(d.events.filter(e => e.startsWith('say:')), ['say:S']);
    assert.deepEqual(answer, { path: '/p/plans', refusal: null });
  });

  it('with an ok result that has no said, says nothing', async () => {
    const d = deps({ commandResult: { ok: true } });
    await entries.nameThePlansFolder(d, '/p/plans');
    assert.deepEqual(d.events.filter(e => e.startsWith('say:')), []);
  });

  it('with a refused result, says the engine reason once and answers it as the refusal', async () => {
    const d = deps({ commandResult: { ok: false, refused: 'a run exists' } });
    const answer = await entries.nameThePlansFolder(d, '/p/plans');
    assert.deepEqual(d.events.filter(e => e.startsWith('say:')), ['say:a run exists']);
    assert.deepEqual(answer, { path: '/p/plans', refusal: 'a run exists' });
  });
});

describe('useAsPlansFolder', () => {
  it('asks with the exact question and button', async () => {
    const d = deps();
    await entries.useAsPlansFolder(d, '/p/plans');
    assert.equal(d.events[0], `confirm:${QUESTION_USE}|${BUTTON_USE}`);
  });

  it('on Cancel records nothing but the confirm', async () => {
    const d = deps({ confirmAnswer: false });
    await entries.useAsPlansFolder(d, '/p/plans');
    assert.deepEqual(d.events, [`confirm:${QUESTION_USE}|${BUTTON_USE}`]);
  });

  it('after the right click, a refusing engine: the page is told the answer {path, refusal} once, after the engine and the said refusal', async () => {
    const d = deps({ commandResult: { ok: false, refused: 'a run is open: the engine refuses the move' } });
    await entries.useAsPlansFolder(d, '/x/other-plans');
    assert.deepEqual(d.events.filter(e => e.startsWith('page:')), ['page:{"path":"/x/other-plans","refusal":"a run is open: the engine refuses the move"}']);
    assert.equal(d.events.at(-1), 'page:{"path":"/x/other-plans","refusal":"a run is open: the engine refuses the move"}');
  });

  it('an engine that moved the record tells the page the answer with a null refusal, once', async () => {
    const d = deps();
    await entries.nameThePlansFolder(d, '/p/plans');
    assert.deepEqual(d.events.filter(e => e.startsWith('page:')), ['page:{"path":"/p/plans","refusal":null}']);
  });

  it('on Confirm records the same events as nameThePlansFolder, the studio first', async () => {
    const viaEntry = deps();
    await entries.useAsPlansFolder(viaEntry, '/p/plans');
    const viaName = deps();
    await entries.nameThePlansFolder(viaName, '/p/plans');
    assert.deepEqual(viaEntry.events.slice(1), viaName.events);
  });
});

describe('startSprint', () => {
  it('inside the plans folder asks Start a sprint from spec.md? and on Cancel sends no command and says nothing', async () => {
    const d = deps({ confirmAnswer: false });
    await entries.startSprint(d, '/p/plans/28k/spec.md');
    assert.deepEqual(d.events, ['confirm:Start a sprint from spec.md?|Start a sprint']);
  });

  it('on Confirm sends exactly one start_sprint with the document, and says a refusal once', async () => {
    const d = deps({ commandResult: { ok: false, refused: 'not a brainstorm' } });
    await entries.startSprint(d, '/p/plans/28k/spec.md');
    assert.deepEqual(d.events.filter(e => e.startsWith('engine:')), ['engine:start_sprint:{"document":"/p/plans/28k/spec.md"}']);
    assert.deepEqual(d.events.filter(e => e.startsWith('say:')), ['say:not a brainstorm']);
  });

  it('a path outside the plans folder goes to the engine like any other, and the engine\'s refusal sentence is said as it is (no sentence of its own)', async () => {
    const refusal = 'start_sprint: /other/x is not inside the plans folder /p/plans; to start a sprint from it, name its folder with Use as plans folder';
    const d = deps({ commandResult: { ok: false, refused: refusal } });
    await entries.startSprint(d, '/other/x');
    assert.deepEqual(d.events, ['confirm:Start a sprint from x?|Start a sprint', 'engine:start_sprint:{"document":"/other/x"}', `say:${refusal}`]);
  });

  it('with no plans folder named, the engine is still asked and its sentence is said', async () => {
    const refusal = 'start_sprint: no plans folder is named, so a sprint cannot be started from /p/plans/28k/spec.md; use a plans folder first';
    const d = deps({ commandResult: { ok: false, refused: refusal } });
    await entries.startSprint(d, '/p/plans/28k/spec.md');
    assert.deepEqual(d.events.filter(e => e.startsWith('say:')), [`say:${refusal}`]);
  });

  it('a Windows path is sent to the engine as given, whatever the folder is spelled like', async () => {
    const d = deps();
    await entries.startSprint(d, 'C:\\p\\plans\\28k');
    assert.deepEqual(d.events.filter(e => e.startsWith('engine:')), ['engine:start_sprint:{"document":"C:\\\\p\\\\plans\\\\28k"}']);
  });
});

describe('the source', () => {
  it('holds neither a prompt nor a sendPrompt (PM5: no entry puts text into the chat input)', () => {
    const text = fs.readFileSync(sourceFile, 'utf8');
    assert.equal(/prompt/i.test(text), false);
    assert.equal(/sendPrompt/.test(text), false);
  });
});
