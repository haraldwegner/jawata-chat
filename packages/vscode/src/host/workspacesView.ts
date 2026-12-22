// The Workspaces view (Activity Bar, view jawataChat.workspaces): the studio's list of workspaces as this window sees it. The studio
// writes <handoffDir>/workspaces.json (the handoffDir of the setting jawataChat.studio); the rows are read there by the host-free
// module ../workspaces/workspacesList.ts. Two commands answer the row clicks. The studio's list does not name the folders of a
// workspace yet, so a click that would open or bring a window cannot be carried out: the person is told so, and nothing else happens.

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { StudioSetting } from '../studio';
import { listRows, parseWorkspacesFile, type ListRow } from '../workspaces/workspacesList';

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

  dispose(): void {
    this.changed.dispose();
  }
}

/** The words the person is told when a row's click cannot be carried out: the studio's list names no folders of the workspace yet. */
function notCarriedOut(name: string, verb: string): void {
  void vscode.window.showInformationMessage(
    `The studio's list does not name the folders of ${name} yet, so this window cannot ${verb} it.`,
  );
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
    vscode.commands.registerCommand('jawataChat.workspaceBringToFront', (name: string) => notCarriedOut(name, 'bring to the front')),
    vscode.commands.registerCommand('jawataChat.workspaceOpenNew', (name: string) => notCarriedOut(name, 'open')),
  ];
}
