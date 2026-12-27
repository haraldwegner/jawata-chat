import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';
import { engineSettingsChanged, sendEngineSettings, type SettingReader } from './engineSettings';

/**
 * The editor's configuration reader for the three engine keys: each full key is read from the section it lives in,
 * so jawata.formatter.profile and jawata.annotation.processing come from 'jawata', and jawataJava.runtimes from 'jawataJava'.
 *
 * @returns a reader that answers the editor's value for a full key, or undefined for any other key
 */
function editorSettingReader(): SettingReader {
  return (key: string): unknown => {
    switch (key) {
      case 'jawata.formatter.profile':
        return vscode.workspace.getConfiguration('jawata').get('formatter.profile');
      case 'jawata.annotation.processing':
        return vscode.workspace.getConfiguration('jawata').get('annotation.processing');
      case 'jawataJava.runtimes':
        return vscode.workspace.getConfiguration('jawataJava').get('runtimes');
      default:
        return undefined;
    }
  };
}

/**
 * Sends the editor's three settings to the running engine as one workspace/didChangeConfiguration message.
 *
 * @param client the running language client
 * @param log the output channel a failed send is written to
 * @returns a promise that resolves once the send has been attempted; it never rejects
 */
export function sendEngineSettingsOf(client: LanguageClient, log: vscode.OutputChannel): Promise<void> {
  return sendEngineSettings(client, editorSettingReader(), line => log.appendLine(line));
}

/**
 * Watches the editor's configuration and sends the settings again when one of the three keys changes, to the client
 * that is running at that moment.
 *
 * @param getClient answers the running client, or undefined when none is running
 * @param log the output channel a failed send is written to
 * @returns the disposable that stops the watch
 */
export function watchEngineSettings(
  getClient: () => LanguageClient | undefined,
  log: vscode.OutputChannel,
): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration(event => {
    if (!engineSettingsChanged(key => event.affectsConfiguration(key))) {
      return;
    }
    const client = getClient();
    if (client) {
      void sendEngineSettingsOf(client, log);
    }
  });
}
