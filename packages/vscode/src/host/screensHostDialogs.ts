// The window dialogs of the screens host owner: the one file of the owner that imports `vscode`. It maps the port's dialog options
// onto VS Code's open and save dialogs and answers the chosen paths.
import * as vscode from 'vscode';
import * as os from 'node:os';
import type { Json } from '@jawata/screens-port';
import type { ScreensHostDialogs } from './screensHost';
import { dialogTrace } from './dialogTrace';

/** Reads a plain object's keys from a Json value, or an empty object when it is not one. */
function asRecord(options: Json): Record<string, Json> {
  return typeof options === 'object' && options !== null && !Array.isArray(options) ? (options as Record<string, Json>) : {};
}

/**
 * Builds the dialogs of the screens host owner on the VS Code window. An open dialog chooses a directory when options.directory is
 * true, otherwise files, and many paths only when options.multiple is true; its title and its extension filter come from the
 * options when given. A file open dialog starts in the first workspace folder, else in the home folder. A save dialog takes its
 * title and filter from the options and its default file from options.name.
 * @returns the dialogs that satisfy ScreensHostDialogs
 */
export function windowDialogs(): ScreensHostDialogs {
  return {
    async open(options: Json): Promise<readonly string[] | undefined> {
      const o = asRecord(options);
      let chosen: vscode.Uri[] | undefined;
      try {
        dialogTrace('DIALOGTRACE host-call showOpenDialog');
        chosen = await vscode.window.showOpenDialog({
        canSelectFolders: o.directory === true,
        canSelectFiles: o.directory !== true,
        canSelectMany: o.multiple === true,
        ...(o.directory !== true
          ? { defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(os.homedir()) }
          : {}),
        ...(typeof o.title === 'string' ? { title: o.title } : {}),
        ...(Array.isArray(o.extensions) && o.extensions.every((e) => typeof e === 'string')
          ? { filters: { Files: o.extensions as string[] } }
          : {}),
      });
      } catch (error) {
        dialogTrace(`DIALOGTRACE host-throw ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
      dialogTrace(chosen === undefined ? 'DIALOGTRACE host-result undefined' : `DIALOGTRACE host-result array ${chosen.length}`);
      return chosen?.map((uri) => uri.fsPath);
    },
    async save(options: Json): Promise<string | undefined> {
      const o = asRecord(options);
      const chosen = await vscode.window.showSaveDialog({
        ...(typeof o.title === 'string' ? { title: o.title } : {}),
        ...(typeof o.name === 'string' ? { defaultUri: vscode.Uri.file(o.name) } : {}),
        ...(Array.isArray(o.extensions) && o.extensions.every((e) => typeof e === 'string')
          ? { filters: { Files: o.extensions as string[] } }
          : {}),
      });
      return chosen?.fsPath;
    },
  };
}
