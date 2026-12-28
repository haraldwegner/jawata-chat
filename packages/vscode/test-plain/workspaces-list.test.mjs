// The Workspaces list (src/workspaces/workspacesList.ts) on its own: no vscode host. The module is compiled with the package's TypeScript
// compiler into a fresh folder and imported. The manifest and the wiring are read as text in a second describe that loads nothing from
// the module, so they fail by assertion even while the module is missing.
import { after, before, describe, it } from 'node:test';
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

const file = (rows, version = 1) => JSON.stringify({ version, workspaces: rows });

describe('the Workspaces list, host-free', () => {
  let list;
  let outDir;

  before(async () => {
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workspaceslist-'));
    fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
    const run = spawnSync(process.execPath, [
      tsc, path.join(pkgRoot, 'src', 'workspaces', 'workspacesList.ts'),
      '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
      '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
      '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
    ], { encoding: 'utf8', cwd: outDir });
    assert.equal(run.status, 0, `tsc failed (module missing or not compiling):\n${run.stdout}${run.stderr}`);
    list = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'workspaces', 'workspacesList.js')).href);
  });

  after(() => {
    if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
  });

  it('parses the studio form: rows kept, agents null kept as null, and undefined for text that is not that form', () => {
    const rows = list.parseWorkspacesFile(file([
      { name: 'alpha', running: true, windows: ['w1'], agents: 3 },
      { name: 'beta', running: false, windows: [], agents: null },
    ]));
    assert.deepEqual(rows.map(r => [r.name, r.running, r.windows, r.agents]), [
      ['alpha', true, ['w1'], 3],
      ['beta', false, [], null],
    ]);
    assert.equal(list.parseWorkspacesFile('not json'), undefined);
    assert.equal(list.parseWorkspacesFile(file([], 2)), undefined);
    assert.equal(list.parseWorkspacesFile(file([{ name: 'alpha', running: true, windows: [], agents: '3' }])), undefined);
    assert.equal(list.parseWorkspacesFile(file([{ name: 'alpha', running: true, windows: [1], agents: 3 }])), undefined);
  });

  it('the state of a row is this window, another window or not open, and its action is none, bring to front or open new', () => {
    const rows = list.parseWorkspacesFile(file([
      { name: 'alpha', running: true, windows: ['w1'], agents: 3 },
      { name: 'beta', running: true, windows: ['w2'], agents: 5 },
      { name: 'gamma', running: false, windows: [], agents: null },
    ]));
    const listed = list.listRows(rows, 'w1');
    assert.equal(listed.length, 3);
    assert.deepEqual(listed.map(r => [r.name, r.state, r.action]), [
      ['alpha', 'thisWindow', 'none'],
      ['beta', 'otherWindow', 'bringToFront'],
      ['gamma', 'notOpen', 'openNew'],
    ]);
  });

  it('the tooltip of a row open in another window says it brings that window to the front', () => {
    const rows = list.parseWorkspacesFile(file([
      { name: 'alpha', running: true, windows: ['w1'], agents: 3 },
      { name: 'beta', running: true, windows: ['w2'], agents: 5 },
      { name: 'gamma', running: false, windows: [], agents: null },
    ]));
    const listed = list.listRows(rows, 'w1');
    assert.equal(listed.find(r => r.name === 'beta').tooltip,
      "Brings the window that holds this workspace's first folder to the front.");
    assert.equal(listed.find(r => r.name === 'alpha').tooltip, 'This is the workspace of this window.');
    assert.equal(listed.find(r => r.name === 'gamma').tooltip, 'Opens it in a new window.');
  });

  it('no entry opens a workspace in the window it is already in', () => {
    const files = [
      file([{ name: 'alpha', running: true, windows: ['w1'], agents: 3 }]),
      file([
        { name: 'alpha', running: true, windows: ['w2'], agents: 1 },
        { name: 'beta', running: false, windows: [], agents: null },
      ]),
      file([{ name: 'alpha', running: true, windows: ['w1', 'w2'], agents: 2 }]),
    ];
    for (const text of files) {
      for (const row of list.listRows(list.parseWorkspacesFile(text), 'w1')) {
        assert.ok(['none', 'bringToFront', 'openNew'].includes(row.action), `action ${row.action}`);
        for (const words of [row.label, row.description, row.tooltip]) {
          assert.doesNotMatch(words, /open in this window/i);
        }
      }
    }
  });

  it('the rows come this window first, then the open in another window, then not open, each group by name', () => {
    const rows = list.parseWorkspacesFile(file([
      { name: 'gamma', running: false, windows: [], agents: null },
      { name: 'beta', running: true, windows: ['w2'], agents: 5 },
      { name: 'mine', running: true, windows: ['w1'], agents: 1 },
      { name: 'alpha', running: true, windows: ['w2'], agents: 3 },
      { name: 'delta', running: false, windows: [], agents: null },
    ]));
    assert.deepEqual(list.listRows(rows, 'w1').map(r => r.name), ['mine', 'alpha', 'beta', 'delta', 'gamma']);
  });

  it('each open workspace shows its own engine count, and the two counts differ when two workspaces are open', () => {
    const rows = list.parseWorkspacesFile(file([
      { name: 'alpha', running: true, windows: ['w1'], agents: 3 },
      { name: 'beta', running: true, windows: ['w2'], agents: 5 },
    ]));
    const listed = list.listRows(rows, 'w1');
    const alpha = listed.find(r => r.name === 'alpha');
    const beta = listed.find(r => r.name === 'beta');
    assert.ok(alpha.description.endsWith('· 3 agents'), alpha.description);
    assert.ok(beta.description.endsWith('· 5 agents'), beta.description);
    assert.equal(new Set([alpha.description, beta.description]).size, 2, 'the two rows show two different counts');
  });

  it('one agent reads "1 agent", an open workspace with no count reported says so, and a workspace not open shows no count', () => {
    const rows = list.parseWorkspacesFile(file([
      { name: 'alpha', running: true, windows: ['w1'], agents: 1 },
      { name: 'beta', running: true, windows: ['w2'], agents: null },
      { name: 'gamma', running: false, windows: [], agents: 4 },
    ]));
    const listed = list.listRows(rows, 'w1');
    assert.ok(listed.find(r => r.name === 'alpha').description.endsWith('· 1 agent'));
    assert.ok(listed.find(r => r.name === 'beta').description.endsWith('· agents not reported'));
    assert.equal(listed.find(r => r.name === 'gamma').description, 'not open');
  });

  it('a row keeps its folders: a file row with folders parses with exactly those folders', () => {
    const rows = list.parseWorkspacesFile(file([
      { name: 'alpha', running: true, windows: ['w1'], agents: 3, folders: ['/a/one', '/a/two'] },
    ]));
    assert.deepEqual(rows[0].folders, ['/a/one', '/a/two']);
  });

  it('a row with no folders key, a file of the earlier form, parses with folders []', () => {
    const rows = list.parseWorkspacesFile(file([{ name: 'alpha', running: false, windows: [], agents: null }]));
    assert.deepEqual(rows[0].folders, []);
  });

  it('a row whose folders is a string, or holds a number, makes the file undefined', () => {
    assert.equal(list.parseWorkspacesFile(file([{ name: 'alpha', running: false, windows: [], agents: null, folders: '/a' }])), undefined);
    assert.equal(list.parseWorkspacesFile(file([{ name: 'alpha', running: false, windows: [], agents: null, folders: [1] }])), undefined);
  });

  it('listRows carries each row folders into its list row unchanged', () => {
    const rows = list.parseWorkspacesFile(file([
      { name: 'alpha', running: true, windows: ['w1'], agents: 3, folders: ['/a/one', '/a/two'] },
      { name: 'beta', running: false, windows: [], agents: null, folders: ['/b/proj'] },
    ]));
    const listed = list.listRows(rows, 'w1');
    assert.deepEqual(listed.find(r => r.name === 'alpha').folders, ['/a/one', '/a/two']);
    assert.deepEqual(listed.find(r => r.name === 'beta').folders, ['/b/proj']);
  });

  const rowOf = (overrides) => ({
    name: 'alpha', state: 'notOpen', label: 'alpha', description: 'not open', tooltip: '', action: 'openNew', folders: [], ...overrides,
  });

  it('a not-open row with one folder opens that folder in a new window', () => {
    assert.deepEqual(list.clickOutcome(rowOf({ folders: ['/a/one'] })), { kind: 'openFolder', folder: '/a/one' });
  });

  it('a not-open row with two folders opens a workspace file of them, named from the row name', () => {
    const outcome = list.clickOutcome(rowOf({ name: 'my ws/1', label: 'my ws/1', folders: ['/a/one', '/b two'] }));
    assert.equal(outcome.kind, 'openWorkspaceFile');
    assert.equal(outcome.fileName, 'my_ws_1.code-workspace');
    assert.deepEqual(JSON.parse(outcome.text), { folders: [{ path: '/a/one' }, { path: '/b two' }] });
  });

  it('a not-open row with no folder tells the person the list names none', () => {
    assert.deepEqual(list.clickOutcome(rowOf({ name: 'alpha', folders: [] })), {
      kind: 'told',
      message: "The studio's list does not name this workspace's folders yet.",
    });
  });

  it('a row open in another window with two folders carries the workspace file of them, as the open of that row gives', () => {
    const outcome = list.clickOutcome(rowOf({ name: 'beta', state: 'otherWindow', action: 'bringToFront', folders: ['/b/proj', '/c/other'] }));
    assert.notEqual(outcome.kind, 'bringToFront');
    assert.equal(outcome.kind, 'bringWorkspaceFile');
    assert.equal(outcome.fileName, 'beta.code-workspace');
    assert.deepEqual(JSON.parse(outcome.text), { folders: [{ path: '/b/proj' }, { path: '/c/other' }] });
  });

  it('a row open in another window with one folder asks VS Code to open that folder without a new window', () => {
    const outcome = list.clickOutcome(rowOf({ name: 'beta', state: 'otherWindow', action: 'bringToFront', folders: ['/b/proj'] }));
    assert.deepEqual(outcome, { kind: 'bringToFront', command: 'vscode.openFolder', folder: '/b/proj', forceNewWindow: false });
  });

  it('a row open in another window with no folder tells the person the list does not name them yet', () => {
    assert.deepEqual(list.clickOutcome(rowOf({ name: 'beta', state: 'otherWindow', action: 'bringToFront', folders: [] })), {
      kind: 'told',
      message: "The studio's list does not name this workspace's folders yet.",
    });
  });

  it('the row of this window tells the person it is the workspace of this window', () => {
    assert.deepEqual(list.clickOutcome(rowOf({ name: 'alpha', state: 'thisWindow', action: 'none' })), {
      kind: 'told',
      message: 'alpha is the workspace of this window.',
    });
  });

  it('a click on a row that carries the workspace file of the window that holds it opens that file with forceNewWindow false whatever the row\'s folders are; a row with several folders and no workspace file still gets the workspace file written from its folders', () => {
    const held = (extra) => list.listRows(list.parseWorkspacesFile(file([
      { name: 'ws', running: true, windows: ['w2'], agents: null, folders: ['/a', '/b'], ...extra },
    ])), 'w1')[0];
    const expected = { kind: 'bringToFront', command: 'vscode.openFolder', folder: '/h/ws.code-workspace', forceNewWindow: false };
    assert.deepEqual(list.clickOutcome(held({ workspaceFile: '/h/ws.code-workspace' })), expected);
    const oneFolder = list.listRows(list.parseWorkspacesFile(file([
      { name: 'ws', running: true, windows: ['w2'], agents: null, folders: ['/a'], workspaceFile: '/h/ws.code-workspace' },
    ])), 'w1')[0];
    assert.deepEqual(list.clickOutcome(oneFolder), expected);
    assert.equal(list.clickOutcome(held({})).kind, 'bringWorkspaceFile');
    assert.equal(list.parseWorkspacesFile(file([
      { name: 'ws', running: true, windows: ['w2'], agents: null, folders: ['/a'], workspaceFile: 5 },
    ])), undefined);
  });
});

describe('the Workspaces view: manifest and wiring, read as text', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  const extensionSource = fs.readFileSync(path.join(pkgRoot, 'src', 'extension.ts'), 'utf8');

  it('the activity bar holds a Workspaces container with its icon file', () => {
    const containers = pkg.contributes.viewsContainers.activitybar;
    const container = containers.find(c => c.id === 'jawata-workspaces');
    assert.ok(container, 'a container jawata-workspaces');
    assert.equal(container.title, 'Workspaces');
    assert.equal(container.icon, 'resources/workspaces-icon.svg');
    assert.ok(fs.existsSync(path.join(pkgRoot, 'resources', 'workspaces-icon.svg')), 'the icon file exists');
  });

  it('the container holds one view jawataChat.workspaces named Workspaces', () => {
    const views = pkg.contributes.views['jawata-workspaces'];
    assert.deepEqual(views.map(v => [v.id, v.name]), [['jawataChat.workspaces', 'Workspaces']]);
  });

  it('the two row commands are contributed, hidden from the palette, and no title says open in this window', () => {
    const ids = ['jawataChat.workspaceBringToFront', 'jawataChat.workspaceOpenNew'];
    for (const id of ids) {
      assert.ok(pkg.contributes.commands.some(c => c.command === id), `${id} is contributed`);
      assert.ok(pkg.contributes.menus.commandPalette.some(m => m.command === id && m.when === 'false'), `${id} is hidden from the palette`);
    }
    for (const c of pkg.contributes.commands) {
      assert.doesNotMatch(c.title, /open in this window/i);
    }
  });

  it('the extension calls registerWorkspacesView, so the view is wired and not only built', () => {
    assert.match(extensionSource, /registerWorkspacesView\(/);
  });
});
