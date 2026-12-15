import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { createProjectBridge, type PageToBridge, type ProjectSource } from '@jawata/project-view';
import { projectPageHtml } from './projectPage';
import { themeCss } from './theme';
import { postToPage } from './ViewPort';

/**
 * The project page, one category of the Explorer (Jawata Project Manager): a webview that loads the built project-view bundle, and answers its messages through the bridge over the
 * host's ProjectSource. The bridge is made when the view is resolved and let go when the view is disposed.
 */
export class ProjectViewProvider implements vscode.WebviewViewProvider {
  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly source: ProjectSource,
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    const webview = webviewView.webview;
    const dist = vscode.Uri.joinPath(this.extensionUri, 'dist');
    webview.options = { enableScripts: true, localResourceRoots: [dist] };
    webview.html = projectPageHtml({
      scriptUri: webview.asWebviewUri(vscode.Uri.joinPath(dist, 'project-webview.js')).toString(),
      cspSource: webview.cspSource,
      nonce: randomBytes(16).toString('base64url'),
      theme: themeCss(),
    });
    const bridge = createProjectBridge(this.source, message => { postToPage(webview, message); });
    const messages = webview.onDidReceiveMessage((message: PageToBridge) => bridge.handle(message));
    webviewView.onDidDispose(() => {
      messages.dispose();
      bridge.dispose();
    });
  }
}

/** The id the project view is contributed under in package.json (contributes.views, in the Explorer, as one of its categories). */
const PROJECT_VIEW_ID = 'jawataChat.project';

/** Registers the provider under PROJECT_VIEW_ID through the registrar and returns what the registrar returns. */
export function registerProjectView(registrar: { registerWebviewViewProvider(viewId: string, provider: unknown): { dispose(): void } }, provider: unknown): { dispose(): void } {
  return registrar.registerWebviewViewProvider(PROJECT_VIEW_ID, provider);
}
