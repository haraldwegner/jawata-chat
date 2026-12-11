import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { AgentsPanel } from '../ui/AgentsPanel';

const ID = 'jawata.jawata-chat';
const COMMAND = 'jawataChat.openAgentControl';

/**
 * Agent Control as an editor tab beside the side panel (28h-z17): the command is contributed and registered; running it opens one tab
 * whose page is the Agent Control page, mounted on the chat the way the side panel is (one connection, one chat); a second run reveals
 * the one tab and opens no second one.
 */
suite('Agent Control in an editor tab', function () {
  this.timeout(60000);
  const root = path.join(__dirname, '..', '..');

  /** A fake editor panel: it records the reveals and holds a webview the page html is written to. */
  function fakePanel() {
    let reveals = 0;
    const webview = {
      html: '',
      cspSource: 'vscode-resource:',
      asWebviewUri: (uri: vscode.Uri) => uri,
      onDidReceiveMessage: () => ({ dispose(): void { /* none */ } }),
      postMessage: () => Promise.resolve(true),
    };
    const panel = {
      webview,
      visible: true,
      reveal(): void { reveals++; },
      onDidDispose: (): { dispose(): void } => ({ dispose(): void { /* none */ } }),
      onDidChangeViewState: (): { dispose(): void } => ({ dispose(): void { /* none */ } }),
      dispose(): void { /* none */ },
    };
    return { panel, reveals: () => reveals };
  }

  test('package.json contributes the command jawataChat.openAgentControl, titled Open Agent Control in Editor', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { contributes: { commands: { command: string; title: string }[] } };
    const entry = pkg.contributes.commands.find(c => c.command === COMMAND);
    assert.ok(entry, 'the command is declared');
    assert.strictEqual(entry!.title, 'jawata chat: Open Agent Control in Editor');
  });

  test('the extension registers the command once it is active', async () => {
    await vscode.extensions.getExtension(ID)!.activate();
    const registered = await vscode.commands.getCommands(true);
    assert.ok(registered.includes(COMMAND), `${COMMAND} is registered`);
  });

  test('running the command opens one editor panel whose page is the Agent Control page, mounted on the chat', () => {
    const made = fakePanel();
    const created: unknown[][] = [];
    const mounted: { webview: unknown }[] = [];
    const panels = new AgentsPanel(vscode.Uri.file(root), host => { mounted.push(host); }, (...args: unknown[]) => {
      created.push(args);
      return made.panel as unknown as vscode.WebviewPanel;
    });

    panels.open();

    assert.strictEqual(created.length, 1, 'one editor panel is created');
    assert.match(made.panel.webview.html, /data-role="agents"/, 'the page is the Agent Control page');
    assert.strictEqual(mounted.length, 1, 'the page is mounted on the chat once');
    assert.strictEqual(mounted[0].webview, made.panel.webview, 'the mounted page is the tab\'s webview');
  });

  test('running the command a second time reveals the one tab and opens no second panel', () => {
    const made = fakePanel();
    const created: unknown[][] = [];
    const mounted: unknown[] = [];
    const panels = new AgentsPanel(vscode.Uri.file(root), host => { mounted.push(host); }, (...args: unknown[]) => {
      created.push(args);
      return made.panel as unknown as vscode.WebviewPanel;
    });

    panels.open();
    panels.open();

    assert.strictEqual(created.length, 1, 'no second panel is created');
    assert.strictEqual(made.reveals(), 1, 'the one tab is revealed');
    assert.strictEqual(mounted.length, 1, 'the page is not mounted a second time');
  });

  test('the tab and the side panel mount the same Agent Control page on the chat (one mount function, one connection)', () => {
    const source = fs.readFileSync(path.join(root, 'src', 'extension.ts'), 'utf8');
    assert.match(source, /const mountAgents = \(host: PageHost\)/, 'the page is mounted by one function');
    assert.match(source, /registerWebviewViewProvider\('jawata-agents-view', new ChatWebviewProvider\(context\.extensionUri, mountAgents, 'agents'\)/, 'the side panel uses that function');
    assert.match(source, /new AgentsPanel\(context\.extensionUri, mountAgents\)/, 'the tab uses that same function');
    assert.strictEqual((source.match(/mountAgents/g) ?? []).length, 3, 'the function is defined once and used by the side panel and the tab');
  });
});
