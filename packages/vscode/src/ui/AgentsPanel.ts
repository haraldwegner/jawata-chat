import * as vscode from 'vscode';
import { pageHtml, type PageHost } from './chatPage';

/** Makes the editor tab; the test replaces it with a fake. */
export type CreateAgentsPanel = (
  viewType: string,
  title: string,
  column: vscode.ViewColumn,
  options: vscode.WebviewPanelOptions & vscode.WebviewOptions,
) => vscode.WebviewPanel;

/** Agent Control as an editor tab beside the side panel (28h-z17): one tab at most, shown again when asked for. */
export class AgentsPanel {
  private panel?: vscode.WebviewPanel;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly mount: (host: PageHost) => void,
    private readonly create: CreateAgentsPanel = (viewType, title, column, options) =>
      vscode.window.createWebviewPanel(viewType, title, column, options),
  ) {}

  open(): void {
    if (this.panel) { this.panel.reveal(); return; }
    const panel = this.create('jawata-agents-tab', 'Agent Control', vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [this.extensionUri],
    });
    panel.webview.html = pageHtml(panel.webview, this.extensionUri, 'agents');
    panel.onDidDispose(() => { if (this.panel === panel) { this.panel = undefined; } });
    this.panel = panel;
    this.mount({
      webview: panel.webview,
      onDidDispose: panel.onDidDispose,
      show: () => panel.reveal(),
      onDidShow: listener => panel.onDidChangeViewState(() => { if (panel.visible) { listener(); } }),
    });
  }
}
