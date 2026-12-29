import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { PORT_CALLS, PORT_EVENTS } from '@jawata/screens-port';
import { createScreensAdapter, type ScreensOwners } from '../host/screensAdapter';
import { createScreensBridge, type PageToScreensBridge } from '../host/screensBridge';
import { screensPageHtml } from './screensPage';
import { missingStudioPage } from './studioPage';
import { themeCss } from './theme';
import { postToPage } from './ViewPort';

/**
 * The screens view, one category of the Explorer: a webview that loads the built screens bundle, and answers its messages through the bridge
 * over the screens owners (the engine, the studio door and the host owner). The adapter and the bridge are made when the view is resolved
 * and let go when the view is disposed.
 */
export class ScreensViewProvider implements vscode.WebviewViewProvider {
  /**
   * @param extensionUri the extension's own folder, whose dist holds the screens bundle
   * @param owners the screens owners the adapter routes the page's calls to
   * @param screen the one screen the page shows alone, its name (the installation wizard is 'wizard'); absent for the whole screens page
   */
  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly owners: ScreensOwners,
    private readonly screen?: string,
  ) {}

  /**
   * Draws the page into the view and wires its messages to the bridge.
   * @param webviewView the view the editor opened
   */
  resolveWebviewView(webviewView: vscode.WebviewView): void {
    const webview = webviewView.webview;
    const dist = vscode.Uri.joinPath(this.extensionUri, 'dist');
    webview.options = { enableScripts: true, localResourceRoots: [dist] };
    const missing = missingStudioPage(dist.fsPath);
    if (missing !== null) {
      webview.html = `<!DOCTYPE html><html lang="en"><body><p>${missing}</p></body></html>`;
      return;
    }
    webview.html = screensPageHtml({
      scriptUri: webview.asWebviewUri(vscode.Uri.joinPath(dist, 'screens-webview.js')).toString(),
      pageScriptUri: webview.asWebviewUri(vscode.Uri.joinPath(dist, 'studio-page', 'screens-page.js')).toString(),
      pageStyleUri: webview.asWebviewUri(vscode.Uri.joinPath(dist, 'studio-page', 'screens-page.css')).toString(),
      helpUri: webview.asWebviewUri(vscode.Uri.joinPath(dist, 'studio-page', 'help')).toString(),
      cspSource: webview.cspSource,
      nonce: randomBytes(16).toString('base64url'),
      theme: themeCss(),
      screen: this.screen,
    });
    const adapter = createScreensAdapter({ calls: PORT_CALLS, events: PORT_EVENTS }, this.owners);
    const bridge = createScreensBridge(adapter, this.owners, message => { postToPage(webview, message); });
    const messages = webview.onDidReceiveMessage((message: PageToScreensBridge) => bridge.handle(message));
    webviewView.onDidDispose(() => {
      messages.dispose();
      bridge.dispose();
    });
  }
}

/** The id the screens view is contributed under in package.json (views.explorer, as one of its categories). */
const SCREENS_VIEW_ID = 'jawataChat.screens';

/**
 * Registers the provider under SCREENS_VIEW_ID through the registrar and returns what the registrar returns.
 * @param registrar the window, or a stand-in that has registerWebviewViewProvider
 * @param provider the screens view provider
 * @returns the registration, disposable
 */
export function registerScreensView(registrar: { registerWebviewViewProvider(viewId: string, provider: unknown): { dispose(): void } }, provider: unknown): { dispose(): void } {
  return registrar.registerWebviewViewProvider(SCREENS_VIEW_ID, provider);
}
