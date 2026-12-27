/**
 * The editor's side of the project commands and the Java paste: builds the two doors (the engine call, the open folder, the
 * person's picks, the messages, the explorer's paste and the workspace edit) and registers each id that no other extension has
 * registered. The one new module of the two that touches the editor beside javaCommandsHost.ts.
 */
import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';

import { unclaimed } from './javaCommands';
import { engineCall } from './javaCommandsHost';
import { PASTE_COMMAND_ID, PROJECT_COMMANDS, pasteAndFix, runProjectCommand, type PasteDoor, type ProjectDoor } from './projectCommands';

/**
 * The open dialog for one pick: a library is one jar or zip file, a set of sources is one jar, zip or folder, a folder is one folder.
 * @param what the pick the person is asked for
 */
function pickOptions(what: 'library' | 'sources' | 'folder'): vscode.OpenDialogOptions {
  const canSelectMany = false;
  if (what === 'library') {
    return { canSelectFiles: true, canSelectFolders: false, canSelectMany, filters: { 'Java archives': ['jar', 'zip'] } };
  }
  if (what === 'sources') {
    return { canSelectFiles: true, canSelectFolders: true, canSelectMany, filters: { 'Sources': ['jar', 'zip'] } };
  }
  return { canSelectFiles: false, canSelectFolders: true, canSelectMany };
}

/**
 * The file uris the editor's own paste created: collected from the file-creation events while the paste runs.
 * @returns the uris as strings, file uris built from the paths the events named
 */
async function pasteCreatedFiles(): Promise<string[]> {
  const created: string[] = [];
  const listener = vscode.workspace.onDidCreateFiles(event => {
    for (const uri of event.files) {
      created.push(vscode.Uri.file(uri.fsPath).toString());
    }
  });
  try {
    await vscode.commands.executeCommand('filesExplorer.paste');
  } finally {
    listener.dispose();
  }
  return created;
}

/**
 * Registers the project commands and the Java paste, each id that no other extension has registered, and writes to the log each id
 * left to the extension that registered it first. Each registration is pushed into the context's subscriptions.
 * @param context the extension context that owns the registrations
 * @param getClient the running language client, or undefined when none runs
 * @param log the output channel the skipped ids are written to
 */
export async function registerProjectCommands(
  context: vscode.ExtensionContext,
  getClient: () => LanguageClient | undefined,
  log: vscode.OutputChannel,
): Promise<void> {
  const ids = [...Object.keys(PROJECT_COMMANDS), PASTE_COMMAND_ID];
  const registered = await vscode.commands.getCommands(true);
  const execute = engineCall(getClient);
  const tell = (text: string): void => { void vscode.window.showInformationMessage(`jawata Java: ${text}`); };
  const projectDoor: ProjectDoor = {
    execute,
    workspaceFolder: () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
    pick: async what => (await vscode.window.showOpenDialog(pickOptions(what)))?.[0]?.fsPath,
    tell,
    log: text => log.appendLine(text),
  };
  const pasteDoor: PasteDoor = {
    paste: pasteCreatedFiles,
    execute,
    apply: async edit => {
      const client = getClient();
      if (client === undefined) {
        throw new Error('the jawata language server is not running');
      }
      const converted = await client.protocol2CodeConverter.asWorkspaceEdit(
        edit as Parameters<LanguageClient['protocol2CodeConverter']['asWorkspaceEdit']>[0]);
      if (converted !== undefined) {
        await vscode.workspace.applyEdit(converted);
      }
    },
    tell,
  };
  for (const id of unclaimed(ids, registered)) {
    const command = id === PASTE_COMMAND_ID
      ? vscode.commands.registerCommand(id, () => pasteAndFix(pasteDoor))
      : vscode.commands.registerCommand(id, (first?: unknown) =>
        runProjectCommand(id, projectDoor, first instanceof vscode.Uri ? first.fsPath : undefined));
    context.subscriptions.push(command);
  }
  for (const id of ids.filter(i => registered.includes(i))) {
    log.appendLine(`java command ${id} left to the extension that registered it`);
  }
}
