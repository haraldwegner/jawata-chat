// The screens host owner (src/host/screensHost.ts) on its own: no vscode host. The file is compiled alone with the package's
// TypeScript compiler into a fresh folder, and the compiled module is imported and driven with injected stand-ins.
import { before, beforeEach, after, describe, it } from 'node:test';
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

/** Node's ESM loader needs the .js extension on a relative import; the compiled file's relative imports have none. */
function addJsExtensions(source) {
  return source.replace(/(from\s+|import\s+)(['"])(\.{1,2}\/[^'"]*?)\2/g, (m, kw, q, spec) => (path.extname(spec) ? m : `${kw}${q}${spec}.js${q}`));
}

let screensHost;
let screensHostDialogs;
let vscodeStub;
let outDir;

/** A stand-in for the vscode module: Uri.file, a workspace whose folders the tests set, and a window that records the open dialog's options. */
const VSCODE_STUB = `export const Uri = { file(p) { return { scheme: 'file', fsPath: p, toString() { return 'file://' + p; } }; } };
export const workspace = { workspaceFolders: undefined };
export const window = { shown: [], async showOpenDialog(options) { window.shown.push(options); return undefined; } };
`;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenshost-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'host', 'screensHost.ts'), path.join(pkgRoot, 'src', 'host', 'screensHostDialogs.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck', '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  const stubDir = path.join(outDir, 'node_modules', 'vscode');
  fs.mkdirSync(stubDir, { recursive: true });
  fs.writeFileSync(path.join(stubDir, 'package.json'), JSON.stringify({ type: 'module', main: 'index.js' }));
  fs.writeFileSync(path.join(stubDir, 'index.js'), VSCODE_STUB);
  const dialogsJs = path.join(outDir, 'vscode', 'src', 'host', 'screensHostDialogs.js');
  fs.writeFileSync(dialogsJs, addJsExtensions(fs.readFileSync(dialogsJs, 'utf8')));
  vscodeStub = await import(pathToFileURL(path.join(stubDir, 'index.js')).href);
  screensHost = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensHost.js')).href);
  screensHostDialogs = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'host', 'screensHostDialogs.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

/** Stand-in dialogs: each records the options it was shown and answers the given result. */
function dialogs({ open, save } = {}) {
  const shown = { open: [], save: [] };
  return {
    shown,
    open: async (options) => { shown.open.push(options); return open; },
    save: async (options) => { shown.save.push(options); return save; },
  };
}

/** Stand-in documents: each records the calls it is asked, and answers what the given functions answer. */
function documents({ read = async () => '', write = async () => {} } = {}) {
  const seen = { read: [], write: [] };
  return {
    seen,
    read: async (path) => { seen.read.push(path); return read(path); },
    write: async (path, text, expected) => { seen.write.push([path, text, expected]); return write(path, text, expected); },
  };
}

function owner(d, extra = {}) {
  return screensHost.createScreensHost({ dialogs: d, documents: documents(), version: '1.2.3', editorTheme: () => null, ...extra });
}

describe('screens host owner', () => {
  it('(1) openDialog hands its options to the dialog and answers the first path as a string; cancel or no path answers null', async () => {
    const d = dialogs({ open: ['/a/b.md', '/c.md'] });
    const opts = { title: 'Open', extensions: ['md'] };
    assert.equal(await owner(d).call('openDialog', [opts]), '/a/b.md');
    assert.deepEqual(d.shown.open[0], opts);
    assert.equal(await owner(dialogs({ open: undefined })).call('openDialog', [opts]), null);
    assert.equal(await owner(dialogs({ open: [] })).call('openDialog', [opts]), null);
  });

  it('(2) saveDialog hands its options to the dialog and answers the chosen path; a cancel answers null', async () => {
    const d = dialogs({ save: '/out/plan.md' });
    const opts = { name: 'plan.md', title: 'Save' };
    assert.equal(await owner(d).call('saveDialog', [opts]), '/out/plan.md');
    assert.deepEqual(d.shown.save[0], opts);
    assert.equal(await owner(dialogs({ save: undefined })).call('saveDialog', [opts]), null);
  });

  it('saveDialog answers null when the dialog answers an empty path', async () => {
    const opts = { name: 'plan.md', title: 'Save' };
    assert.equal(await owner(dialogs({ save: '' })).call('saveDialog', [opts]), null);
  });

  it('(3) version answers the version string it was given', async () => {
    assert.equal(await owner(dialogs()).call('version', []), '1.2.3');
  });

  it('(4) editorTheme answers what the handed-in function returns, including null', async () => {
    assert.equal(await owner(dialogs(), { editorTheme: () => null }).call('editorTheme', []), null);
    assert.deepEqual(await owner(dialogs(), { editorTheme: () => ({ mode: 'dark' }) }).call('editorTheme', []), { mode: 'dark' });
  });

  it('(5) openFolders shows the dialog as a directory chooser, many only when multiple is true, and answers the paths or null', async () => {
    const d = dialogs({ open: ['/x', '/y'] });
    assert.deepEqual(await owner(d).call('openFolders', [{ multiple: true }]), ['/x', '/y']);
    assert.equal(d.shown.open[0].directory, true);
    assert.equal(d.shown.open[0].multiple, true);
    const single = dialogs({ open: ['/x'] });
    await owner(single).call('openFolders', [{}]);
    assert.equal(single.shown.open[0].directory, true);
    assert.notEqual(single.shown.open[0].multiple, true);
    assert.equal(await owner(dialogs({ open: undefined })).call('openFolders', [{}]), null);
  });

  it('(6) setAutostartOnBoot rejects with the not-applicable message', async () => {
    await assert.rejects(owner(dialogs()).call('setAutostartOnBoot', [true]), { message: 'setAutostartOnBoot: not applicable in this host' });
  });

  it('(7) getQuitPromptContext rejects with the not-applicable message', async () => {
    await assert.rejects(owner(dialogs()).call('getQuitPromptContext', []), { message: 'getQuitPromptContext: not applicable in this host' });
  });

  it('(8) performQuitAction rejects with the not-applicable message', async () => {
    await assert.rejects(owner(dialogs()).call('performQuitAction', ['quit']), { message: 'performQuitAction: not applicable in this host' });
  });

  it('(9) startupProblem answers null', async () => {
    assert.equal(await owner(dialogs()).call('startupProblem', []), null);
  });

  it('(10) readDocument with a string path answers exactly the text documents.read answers for it, and asks it once', async () => {
    const d = documents({ read: async () => '# Plan\nÄrger 🚀' });
    assert.equal(await owner(dialogs(), { documents: d }).call('readDocument', ['/p/plan.md']), '# Plan\nÄrger 🚀');
    assert.deepEqual(d.seen.read, ['/p/plan.md']);
  });

  it('(11) writeDocument with a string path, text and expected asks documents.write once with those three values in that order, and answers null', async () => {
    const d = documents();
    assert.equal(await owner(dialogs(), { documents: d }).call('writeDocument', ['/p/plan.md', 'new', 'old']), null);
    assert.deepEqual(d.seen.write, [['/p/plan.md', 'new', 'old']]);
  });

  it('(12) readDocument and writeDocument with an argument that is not a string reject with a message naming the call, and documents is not asked', async () => {
    const d = documents();
    const o = owner(dialogs(), { documents: d });
    await assert.rejects(o.call('readDocument', [5]), (e) => e.message.includes('readDocument') && e.message.includes('path') && e.message.includes('string'));
    await assert.rejects(o.call('writeDocument', [5, 'text', 'old']), (e) => e.message.includes('writeDocument') && e.message.includes('path') && e.message.includes('string'));
    await assert.rejects(o.call('writeDocument', ['/p/plan.md', 7, 'old']), (e) => e.message.includes('writeDocument') && e.message.includes('text') && e.message.includes('string'));
    await assert.rejects(o.call('writeDocument', ['/p/plan.md', 'text', null]), (e) => e.message.includes('writeDocument') && e.message.includes('expected') && e.message.includes('string'));
    assert.deepEqual(d.seen.read, []);
    assert.deepEqual(d.seen.write, []);
  });

  it('(13) a rejection of documents.read or documents.write reaches the caller unchanged', async () => {
    const failure = new Error('the file is not readable');
    await assert.rejects(owner(dialogs(), { documents: documents({ read: async () => { throw failure; } }) }).call('readDocument', ['/p/x.md']), failure);
    await assert.rejects(owner(dialogs(), { documents: documents({ write: async () => { throw failure; } }) }).call('writeDocument', ['/p/x.md', 't', 'e']), failure);
  });

  it('(14) openDialog whose dialog rejects rejects with the same error and calls notify once, naming the open dialog and the error', async () => {
    const failure = new Error('Unable to find the rootStat');
    const shown = [];
    const d = { open: async () => { throw failure; }, save: async () => undefined };
    await assert.rejects(owner(d, { notify: (m) => shown.push(m) }).call('openDialog', [{}]), failure);
    assert.equal(shown.length, 1);
    assert.ok(shown[0].includes('Could not open the file dialog'), shown[0]);
    assert.ok(shown[0].includes('Unable to find the rootStat'), shown[0]);
  });

  it('(15) openFolders whose dialog rejects rejects with the same error and calls notify once, naming the open dialog and the error', async () => {
    const failure = new Error('Unable to find the rootStat');
    const shown = [];
    const d = { open: async () => { throw failure; }, save: async () => undefined };
    await assert.rejects(owner(d, { notify: (m) => shown.push(m) }).call('openFolders', [{}]), failure);
    assert.equal(shown.length, 1);
    assert.ok(shown[0].includes('Could not open the file dialog'), shown[0]);
    assert.ok(shown[0].includes('Unable to find the rootStat'), shown[0]);
  });

  it('(16) saveDialog whose dialog rejects rejects with the same error and calls notify once, naming the save dialog and the error', async () => {
    const failure = new Error('Unable to find the rootStat');
    const shown = [];
    const d = { open: async () => undefined, save: async () => { throw failure; } };
    await assert.rejects(owner(d, { notify: (m) => shown.push(m) }).call('saveDialog', [{}]), failure);
    assert.equal(shown.length, 1);
    assert.ok(shown[0].includes('Could not open the save dialog'), shown[0]);
    assert.ok(shown[0].includes('Unable to find the rootStat'), shown[0]);
  });

  it('(17) a rejecting dialog with no notify given still rejects with the same error', async () => {
    const failure = new Error('Unable to find the rootStat');
    const d = { open: async () => { throw failure; }, save: async () => { throw failure; } };
    await assert.rejects(owner(d).call('openDialog', [{}]), failure);
    await assert.rejects(owner(d).call('saveDialog', [{}]), failure);
  });

  it('(18) notify is never called when a dialog answers a path, a cancel or an empty list', async () => {
    const shown = [];
    const notify = (m) => shown.push(m);
    await owner(dialogs({ open: ['/a.md'] }), { notify }).call('openDialog', [{}]);
    await owner(dialogs({ open: undefined }), { notify }).call('openDialog', [{}]);
    await owner(dialogs({ open: [] }), { notify }).call('openDialog', [{}]);
    await owner(dialogs({ save: '/o.md' }), { notify }).call('saveDialog', [{}]);
    await owner(dialogs({ save: undefined }), { notify }).call('saveDialog', [{}]);
    assert.deepEqual(shown, []);
  });
});

describe('window open dialog start folder', () => {
  beforeEach(() => {
    vscodeStub.window.shown.length = 0;
    vscodeStub.workspace.workspaceFolders = undefined;
  });

  it('(a) with no workspace folder, the open dialog starts in the home folder', async () => {
    await screensHostDialogs.windowDialogs().open({});
    assert.equal(vscodeStub.window.shown[0].defaultUri.fsPath, os.homedir());
  });

  it('(b) with workspace folders, the open dialog starts in the first one', async () => {
    vscodeStub.workspace.workspaceFolders = [{ uri: vscodeStub.Uri.file('/work/one') }, { uri: vscodeStub.Uri.file('/work/two') }];
    await screensHostDialogs.windowDialogs().open({});
    assert.equal(vscodeStub.window.shown[0].defaultUri.fsPath, '/work/one');
  });

  it('(c) the other options are unchanged: a file open carries its flags, title and filter; a directory open carries no start folder', async () => {
    await screensHostDialogs.windowDialogs().open({ title: 'T', multiple: true, extensions: ['md'] });
    const files = vscodeStub.window.shown[0];
    assert.equal(files.canSelectFolders, false);
    assert.equal(files.canSelectFiles, true);
    assert.equal(files.canSelectMany, true);
    assert.equal(files.title, 'T');
    assert.deepEqual(files.filters, { 'Markdown files': ['md'] });
    await screensHostDialogs.windowDialogs().open({ directory: true });
    const folders = vscodeStub.window.shown[1];
    assert.equal(folders.canSelectFolders, true);
    assert.equal(folders.canSelectFiles, false);
    assert.equal('defaultUri' in folders, false);
  });

  it('(d) an open dialog given extensions json carries the filter Files json, and one given md and markdown carries Markdown files md and markdown', async () => {
    await screensHostDialogs.windowDialogs().open({ extensions: ['json'] });
    assert.deepEqual(vscodeStub.window.shown[0].filters, { Files: ['json'] });
    await screensHostDialogs.windowDialogs().open({ extensions: ['md', 'markdown'] });
    assert.deepEqual(vscodeStub.window.shown[1].filters, { 'Markdown files': ['md', 'markdown'] });
  });
});

describe('startup problem answer', () => {
  it('(1) startupProblem answers the text the startupProblem dependency answers', async () => {
    assert.equal(await owner(dialogs(), { startupProblem: async () => 'the settings file is damaged' }).call('startupProblem', []), 'the settings file is damaged');
  });

  it('(2) startupProblem answers null when the dependency answers null', async () => {
    assert.equal(await owner(dialogs(), { startupProblem: async () => null }).call('startupProblem', []), null);
  });

  it('(3) startupProblem answers null with no dependency given', async () => {
    assert.equal(await owner(dialogs()).call('startupProblem', []), null);
  });

  it('(4) startupProblem answers null when the dependency answers an empty string', async () => {
    assert.equal(await owner(dialogs(), { startupProblem: async () => '' }).call('startupProblem', []), null);
  });

  it('(5) startupProblemOf answers the why of a failed handoff', () => {
    assert.equal(screensHost.startupProblemOf({ handoff: 'failed', why: 'x' }), 'x');
  });

  it('(6) startupProblemOf answers null for every other handoff value and for no handoff', () => {
    for (const handoff of ['ready', 'asking', 'declined', 'none', 'late', 'unanswered']) {
      assert.equal(screensHost.startupProblemOf({ handoff, why: 'x' }), null, handoff);
    }
    assert.equal(screensHost.startupProblemOf({ why: 'x' }), null, 'no handoff');
  });

  it('(7) startupProblemOf answers null for a failed handoff with an empty why', () => {
    assert.equal(screensHost.startupProblemOf({ handoff: 'failed', why: '' }), null);
  });
});

describe('no dialog diagnostic left in the sources', () => {
  it('no dialog trace is left in the five sources and the trace file is gone', () => {
    const sources = [
      path.join(pkgRoot, 'src', 'extension.ts'),
      path.join(pkgRoot, 'src', 'host', 'screensHostDialogs.ts'),
      path.join(pkgRoot, 'src', 'host', 'screensHost.ts'),
      path.join(pkgRoot, 'src', 'webview', 'screens.ts'),
    ];
    for (const file of sources) {
      const text = fs.readFileSync(file, 'utf8');
      assert.equal(text.includes('DIALOGTRACE'), false, `${path.basename(file)} still holds DIALOGTRACE`);
      assert.equal(text.includes('dialogTrace'), false, `${path.basename(file)} still holds dialogTrace`);
    }
    assert.equal(fs.existsSync(path.join(pkgRoot, 'src', 'host', 'dialogTrace.ts')), false, 'dialogTrace.ts still exists');
  });
});
