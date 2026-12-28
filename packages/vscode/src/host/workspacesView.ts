// The Workspaces view (Activity Bar, view jawataChat.workspaces): the studio's list of workspaces as this window sees it. The studio
// writes <handoffDir>/workspaces.json (the handoffDir of the setting jawataChat.studio); the rows are read there by the host-free
// module ../workspaces/workspacesList.ts. Two commands answer the row clicks: the module decides each click's outcome (clickOutcome),
// and this file carries it out. Rows carry the folders of their workspace from the studio's file. A row open in another window with one
// folder is brought to the front by asking VS Code to open that folder without a new window. A row open in another window with several
// folders asks VS Code to open its workspace file from the temp folder, without a new window, when that file was written by an earlier
// open of the row from this list; when it was not, the click tells the person to open the row once from this list. Whether this brings
// the window to the front is seen only in the live look 2d; no test proves it.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { StudioSetting } from '@jawata/studio-start';
import { clickOutcome, listRows, parseWorkspacesFile, type ListRow } from '../workspaces/workspacesList';

const VIEW_ID = 'jawataChat.workspaces';
const FILE_NAME = 'workspaces.json';
const NOT_WRITTEN = 'The studio has not written its workspaces list yet.';

/** The handoff folder of the studio setting, or undefined when the setting has none. */
function handoffFolder(): string | undefined {
  const setting = vscode.workspace.getConfiguration('jawataChat').get<StudioSetting>('studio');
  return setting?.handoffDir || undefined;
}

/** The list rows of the studio's file for this window, or undefined when there is no handoff folder, no file or a file that does not parse. */
function readRows(ownWindow: string): ListRow[] | undefined {
  const dir = handoffFolder();
  if (!dir) { return undefined; }
  let text: string;
  try {
    text = fs.readFileSync(path.join(dir, FILE_NAME), 'utf8');
  } catch {
    return undefined;
  }
  const rows = parseWorkspacesFile(text);
  return rows === undefined ? undefined : listRows(rows, ownWindow);
}

class WorkspacesTree implements vscode.TreeDataProvider<vscode.TreeItem> {
  private readonly changed = new vscode.EventEmitter<vscode.TreeItem | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private rows: ListRow[] | undefined;

  constructor(private readonly ownWindow: string) {
    this.rows = readRows(ownWindow);
  }

  refresh(): void {
    this.rows = readRows(this.ownWindow);
    this.changed.fire(undefined);
  }

  getTreeItem(element: vscode.TreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): vscode.TreeItem[] {
    if (this.rows === undefined) {
      return [new vscode.TreeItem(NOT_WRITTEN, vscode.TreeItemCollapsibleState.None)];
    }
    return this.rows.map(row => {
      const item = new vscode.TreeItem(row.label, vscode.TreeItemCollapsibleState.None);
      item.description = row.description;
      item.tooltip = row.tooltip;
      if (row.action === 'bringToFront') {
        item.command = { command: 'jawataChat.workspaceBringToFront', title: 'Bring to front', arguments: [row.name] };
      } else if (row.action === 'openNew') {
        item.command = { command: 'jawataChat.workspaceOpenNew', title: 'Open in a new window', arguments: [row.name] };
      }
      return item;
    });
  }

  /** The row of the list with this name, or undefined when no current row carries it. */
  rowNamed(name: string): ListRow | undefined {
    return this.rows?.find(row => row.name === name);
  }

  dispose(): void {
    this.changed.dispose();
  }
}

/** Answers a row click: the module decides the outcome, and this carries it out (a message, a folder in a new window, or a workspace file). */
async function answerClick(tree: WorkspacesTree, name: string): Promise<void> {
  const row = tree.rowNamed(name);
  if (!row) {
    void vscode.window.showInformationMessage(`The studio's list has no row for ${name} now.`);
    return;
  }
  const outcome = clickOutcome(row);
  if (outcome.kind === 'told') {
    void vscode.window.showInformationMessage(outcome.message);
  } else if (outcome.kind === 'openFolder') {
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(outcome.folder), { forceNewWindow: true });
  } else if (outcome.kind === 'bringWorkspaceFile') {
    const file = path.join(os.tmpdir(), 'jawata-workspaces', outcome.fileName);
    if (fs.existsSync(file)) {
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(file), { forceNewWindow: false });
    } else {
      void vscode.window.showInformationMessage(`The workspace file of ${row.name} is not written yet: open ${row.name} once from this list.`);
    }
  } else if (outcome.kind === 'bringToFront') {
    await vscode.commands.executeCommand(outcome.command, vscode.Uri.file(outcome.folder), { forceNewWindow: outcome.forceNewWindow });
  } else {
    const folder = path.join(os.tmpdir(), 'jawata-workspaces');
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, outcome.fileName);
    fs.writeFileSync(file, outcome.text);
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(file), { forceNewWindow: true });
  }
}

/** Registers the Workspaces view, its refresh on a change of the studio's file or of the window's folders, and the two row commands; returns what the extension disposes. */
export function registerWorkspacesView(): vscode.Disposable[] {
  const tree = new WorkspacesTree(vscode.env.sessionId);
  const view = vscode.window.createTreeView(VIEW_ID, { treeDataProvider: tree });
  let watcher: fs.FSWatcher | undefined;
  const dir = handoffFolder();
  if (dir) {
    try {
      watcher = fs.watch(dir, (_event, file) => {
        if (file === FILE_NAME) { tree.refresh(); }
      });
    } catch {
      // a folder that cannot be watched: the list is read again when the window's folders change
    }
  }
  return [
    view,
    { dispose: () => tree.dispose() },
    { dispose: () => watcher?.close() },
    vscode.workspace.onDidChangeWorkspaceFolders(() => tree.refresh()),
    vscode.commands.registerCommand('jawataChat.workspaceBringToFront', (name: string) => answerClick(tree, name)),
    vscode.commands.registerCommand('jawataChat.workspaceOpenNew', (name: string) => answerClick(tree, name)),
  ];
}
