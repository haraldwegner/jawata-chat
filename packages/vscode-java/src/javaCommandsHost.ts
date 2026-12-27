/**
 * The editor's side of the Java commands: registers the six commands this extension serves, each one that no other
 * extension has already registered, and gives the pure command and runtime modules the editor's folder pick, files,
 * settings, messages and language client. The only module of the two besides extension.ts that touches the editor.
 */
import * as vscode from 'vscode';
import { existsSync, readFileSync } from 'node:fs';
import { ExecuteCommandRequest, type LanguageClient } from 'vscode-languageclient/node';

import { JAVA_COMMANDS, runJavaCommand, unclaimed, type JavaDoor } from './javaCommands';
import { addJavaRuntime, type Runtime, type RuntimeFiles, type RuntimeHost } from './runtimes';

/** The settings section the runtimes are kept in. */
const SECTION = 'jawataJava';

/** The settings key the list of runtimes is kept under. */
const RUNTIMES_KEY = 'runtimes';

/** The command id that adds a Java runtime; it is served by runtimes.ts rather than by an engine tool. */
const RUNTIMES_ADD = 'java.runtimes.add';

/**
 * Asks the person for a folder with the editor's own dialog.
 * @returns the path of the folder picked, or undefined when the person cancelled
 */
async function pickFolder(): Promise<string | undefined> {
  const picked = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false });
  return picked?.[0]?.fsPath;
}

/** The file reads the runtime check runs on, from the disk; a file that cannot be read answers undefined. */
const diskFiles: RuntimeFiles = {
  exists: p => existsSync(p),
  read: p => {
    try {
      return readFileSync(p, 'utf8');
    } catch {
      return undefined;
    }
  },
};

/**
 * The one route to the engine's commands: sends a command with its arguments through the running language client and answers
 * the engine's answer. Rejects with 'the jawata language server is not running' when no client runs.
 * @param getClient the running language client, or undefined when none runs
 * @returns a function that sends one engine command with its arguments
 */
export function engineCall(getClient: () => LanguageClient | undefined): (command: string, args: Record<string, unknown>) => Promise<unknown> {
  return async (command, args) => {
    const client = getClient();
    if (client === undefined) {
      throw new Error('the jawata language server is not running');
    }
    return client.sendRequest(ExecuteCommandRequest.type, { command, arguments: [args] });
  };
}

/**
 * Registers the Java commands this extension serves and leaves to the extension that registered an id first. The five
 * engine-backed commands run through runJavaCommand, java.runtimes.add through addJavaRuntime. Each registration is pushed
 * into the context's subscriptions. An id skipped because another extension already has it is written to the log.
 * @param context the extension context that owns the registrations
 * @param getClient the running language client, or undefined when none runs
 * @param restart restarts the language client
 * @param log the output channel the skipped ids are written to
 */
export async function registerJavaCommands(
  context: vscode.ExtensionContext,
  getClient: () => LanguageClient | undefined,
  restart: () => Promise<void>,
  log: vscode.OutputChannel,
): Promise<void> {
  const ids = [...JAVA_COMMANDS.map(c => c.id), RUNTIMES_ADD];
  const registered = await vscode.commands.getCommands(true);
  const door: JavaDoor = {
    execute: engineCall(getClient),
    pickFolder,
    restart,
  };
  const host: RuntimeHost = {
    pickFolder,
    files: diskFiles,
    read: () => vscode.workspace.getConfiguration(SECTION).get<Runtime[]>(RUNTIMES_KEY, []),
    write: async list => {
      await vscode.workspace.getConfiguration(SECTION).update(RUNTIMES_KEY, list, vscode.ConfigurationTarget.Global);
    },
    tell: text => { void vscode.window.showInformationMessage(`jawata Java: ${text}`); },
  };
  for (const id of unclaimed(ids, registered)) {
    const command = id === RUNTIMES_ADD
      ? vscode.commands.registerCommand(id, () => addJavaRuntime(host))
      : vscode.commands.registerCommand(id, () => runJavaCommand(id, door));
    context.subscriptions.push(command);
  }
  for (const id of ids.filter(i => registered.includes(i))) {
    log.appendLine(`java command ${id} left to the extension that registered it`);
  }
}
