// The Workspaces list, host-free: it imports nothing from vscode. The studio writes <handoff dir>/workspaces.json (its own form: the
// rows of its open and known workspaces, with the windows that hold each and the agent count an engine reported, or null); this module
// reads that text and draws the list rows. The host file (host/workspacesView.ts) reads the file and shows these rows.

export type WorkspaceState = 'thisWindow' | 'otherWindow' | 'notOpen';
export type WorkspaceAction = 'none' | 'bringToFront' | 'openNew';

/** One row of the studio's file, as the studio writes it. */
export interface WorkspaceFileRow {
  name: string;
  running: boolean;
  windows: string[];
  agents: number | null;
  folders: string[];
  workspaceFile?: string;
}

/** One row of the list as the view draws it. */
export interface ListRow {
  name: string;
  state: WorkspaceState;
  label: string;
  description: string;
  tooltip: string;
  action: WorkspaceAction;
  folders: string[];
  workspaceFile?: string;
}

/** The rows of the studio's file, or undefined when the text is not that form (not JSON, another version, a row of the wrong shape). */
export function parseWorkspacesFile(text: string): WorkspaceFileRow[] | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!parsed || typeof parsed !== 'object') { return undefined; }
  const doc = parsed as { version?: unknown; workspaces?: unknown };
  if (doc.version !== 1 || !Array.isArray(doc.workspaces)) { return undefined; }
  const rows: WorkspaceFileRow[] = [];
  for (const raw of doc.workspaces) {
    if (!raw || typeof raw !== 'object') { return undefined; }
    const row = raw as Record<string, unknown>;
    if (typeof row.name !== 'string' || typeof row.running !== 'boolean') { return undefined; }
    if (!Array.isArray(row.windows) || !row.windows.every(w => typeof w === 'string')) { return undefined; }
    if (row.agents !== null && typeof row.agents !== 'number') { return undefined; }
    let folders: string[] = [];
    if (row.folders !== undefined) {
      if (!Array.isArray(row.folders) || !row.folders.every(f => typeof f === 'string')) { return undefined; }
      folders = row.folders as string[];
    }
    let workspaceFile: string | undefined;
    if (row.workspaceFile !== undefined && row.workspaceFile !== null) {
      if (typeof row.workspaceFile !== 'string') { return undefined; }
      workspaceFile = row.workspaceFile;
    }
    rows.push({ name: row.name, running: row.running, windows: row.windows as string[], agents: row.agents as number | null, folders, workspaceFile });
  }
  return rows;
}

/** The state of a row for the window with this id: this window holds it, another window holds it, or none does. */
export function stateFor(row: WorkspaceFileRow, ownWindow: string): WorkspaceState {
  if (row.windows.includes(ownWindow)) { return 'thisWindow'; }
  if (row.windows.length > 0) { return 'otherWindow'; }
  return 'notOpen';
}

/** What a click on a list row carries out: a message, a folder opened in a new window, or a workspace file opened in one. */
export type ClickOutcome =
  | { kind: 'told'; message: string }
  | { kind: 'openFolder'; folder: string }
  | { kind: 'bringToFront'; command: 'vscode.openFolder'; folder: string; forceNewWindow: false }
  | { kind: 'bringWorkspaceFile'; fileName: string; text: string }
  | { kind: 'openWorkspaceFile'; fileName: string; text: string };

const NO_FOLDERS_YET = "The studio's list does not name this workspace's folders yet.";

/** The workspace file of a row's folders: its file name and its text. Shared by the open of a row and the bring-to-front of a row with several folders. */
function workspaceFileOf(row: ListRow): { fileName: string; text: string } {
  const fileName = row.name.replace(/[^A-Za-z0-9._-]/g, '_') + '.code-workspace';
  const text = JSON.stringify({ folders: row.folders.map(path => ({ path })) });
  return { fileName, text };
}

/** What a click on a row carries out, by the row's action and its folders. */
export function clickOutcome(row: ListRow): ClickOutcome {
  if (row.action === 'bringToFront') {
    if (row.workspaceFile) {
      return { kind: 'bringToFront', command: 'vscode.openFolder', folder: row.workspaceFile, forceNewWindow: false };
    }
    if (row.folders.length === 0) {
      return { kind: 'told', message: NO_FOLDERS_YET };
    }
    if (row.folders.length > 1) {
      return { kind: 'bringWorkspaceFile', ...workspaceFileOf(row) };
    }
    return { kind: 'bringToFront', command: 'vscode.openFolder', folder: row.folders[0], forceNewWindow: false };
  }
  if (row.action === 'none') {
    return { kind: 'told', message: `${row.name} is the workspace of this window.` };
  }
  if (row.folders.length === 0) {
    return { kind: 'told', message: NO_FOLDERS_YET };
  }
  if (row.folders.length === 1) {
    return { kind: 'openFolder', folder: row.folders[0] };
  }
  return { kind: 'openWorkspaceFile', ...workspaceFileOf(row) };
}

const STATE_WORDS: Record<WorkspaceState, string> = {
  thisWindow: 'this window',
  otherWindow: 'open in another window',
  notOpen: 'not open',
};

const ACTION: Record<WorkspaceState, WorkspaceAction> = {
  thisWindow: 'none',
  otherWindow: 'bringToFront',
  notOpen: 'openNew',
};

const TOOLTIP: Record<WorkspaceState, string> = {
  thisWindow: 'This is the workspace of this window.',
  otherWindow: "Brings the window that holds this workspace's first folder to the front.",
  notOpen: 'Opens it in a new window.',
};

const GROUP_ORDER: Record<WorkspaceState, number> = { thisWindow: 0, otherWindow: 1, notOpen: 2 };

/** The count part of an open workspace's description; a workspace not open shows none. */
function countPart(row: WorkspaceFileRow, state: WorkspaceState): string | undefined {
  if (state === 'notOpen') { return undefined; }
  if (row.agents === null) { return 'agents not reported'; }
  return row.agents === 1 ? '1 agent' : `${row.agents} agents`;
}

/** The list rows of the file for the window with this id: this window's workspace first, then those open in another window, then those not open, each group by name. */
export function listRows(rows: WorkspaceFileRow[], ownWindow: string): ListRow[] {
  const listed = rows.map(row => {
    const state = stateFor(row, ownWindow);
    const count = countPart(row, state);
    const description = count === undefined ? STATE_WORDS[state] : `${STATE_WORDS[state]} · ${count}`;
    return { name: row.name, state, label: row.name, description, tooltip: TOOLTIP[state], action: ACTION[state], folders: row.folders, workspaceFile: row.workspaceFile };
  });
  return listed.sort((a, b) => GROUP_ORDER[a.state] - GROUP_ORDER[b.state] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
