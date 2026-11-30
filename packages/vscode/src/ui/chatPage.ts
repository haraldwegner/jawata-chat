import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { themeCss } from './theme';

/** Where the chat's page lives: a webview, and what to do when it goes and when it is asked to show itself. A view and an editor panel both fit. */
export interface PageHost {
  webview: vscode.Webview;
  onDidDispose: vscode.Event<void>;
  show?(preserveFocus?: boolean): void;
  /** Told whenever the page is shown again after it was hidden (another place was chosen and then this one again); the chat then serves it again. */
  onDidShow?(listener: () => void): { dispose(): void };
}

/** The page: an empty root and the one script of the built view, allowed to run by a nonce and nothing else. */
export function pageHtml(webview: vscode.Webview, extensionUri: vscode.Uri, role: 'chat' | 'agents' | 'side' | 'consult' = 'chat'): string {
  const nonce = randomBytes(16).toString('base64url');
  const script = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', 'webview.js'));
  // a picture the person pasted is shown as a data URL, and nothing else is loaded as an image (28h D57 (b))
  const policy = [`default-src 'none'`, `style-src ${webview.cspSource} 'unsafe-inline'`, `script-src 'nonce-${nonce}'`, `img-src data:`].join('; ');
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    `<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="${policy};"><title>jawata chat</title><style>${themeCss()}</style></head>`,
    `<body data-role="${role}"><div id="root"></div><script nonce="${nonce}" src="${script}"></script></body>`,
    '</html>',
  ].join('\n');
}
