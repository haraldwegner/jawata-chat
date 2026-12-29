import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { ProjectSource } from '@jawata/project-view';
import { ProjectViewProvider, registerProjectView } from '../ui/ProjectViewProvider';
import { themeCss } from '../ui/theme';

const ID = 'jawata.jawata-chat';

/**
 * The project page as one category of the Explorer, Jawata Sprint Dashboard (signed 28i D2: "A fold/unfold category in VS Code's left side
 * bar"; ledger row 28i-UX-1, after it had been built as a side bar of its own): the view is contributed there, its provider is registered
 * under the view's id (proved by a fake registrar, not by a focus command, which resolves for any id), and the page's bundle is built
 * beside the chat's.
 */
suite('The project view as a category of the Explorer', function () {
  this.timeout(60000);
  const root = path.join(__dirname, '..', '..');

  test('package.json contributes the view jawataChat.project as a webview in the Explorer, and no container of its own', () => {
    const contributes = vscode.extensions.getExtension(ID)!.packageJSON.contributes as {
      views: Record<string, { id: string; name: string; type: string }[]>;
      viewsContainers: Record<string, { id: string }[]>;
    };
    const views = contributes.views.explorer ?? [];
    assert.ok(views.some(v => v.id === 'jawataChat.project' && v.name === 'Jawata Sprint Dashboard' && v.type === 'webview'), JSON.stringify(views));
    assert.strictEqual(contributes.views['jawata-project'], undefined, 'the view is still contributed to a container of its own');
    assert.deepStrictEqual(Object.values(contributes.viewsContainers).flat().filter(c => c.id === 'jawata-project'), [], 'a container jawata-project is still contributed');
  });

  test('registerProjectView registers the provider once, under jawataChat.project, and returns the registrar\'s disposable', () => {
    const calls: { viewId: string; provider: unknown }[] = [];
    const disposable = { dispose(): void { /* nothing to let go in a fake */ } };
    const registrar = {
      registerWebviewViewProvider(viewId: string, provider: unknown): { dispose(): void } {
        calls.push({ viewId, provider });
        return disposable;
      },
    };
    const provider = { resolveWebviewView(): void { /* a fake provider */ } };
    const result = registerProjectView(registrar, provider);
    assert.strictEqual(calls.length, 1, 'registered once');
    assert.strictEqual(calls[0].viewId, 'jawataChat.project');
    assert.strictEqual(calls[0].provider, provider, 'with the given provider');
    assert.strictEqual(result, disposable, 'returns the registrar\'s disposable');
  });

  test('the id registerProjectView registers under is the id of the view contributed in package.json in the Explorer', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { contributes: { views: { explorer: { id: string }[] } } };
    const ids: string[] = [];
    registerProjectView({ registerWebviewViewProvider(viewId: string): { dispose(): void } { ids.push(viewId); return { dispose(): void { /* nothing to let go in a fake */ } }; } }, { resolveWebviewView(): void { /* a fake provider */ } });
    assert.deepStrictEqual(ids, pkg.contributes.views.explorer.filter(v => v.id === 'jawataChat.project').map(v => v.id));
  });

  test('the provider\'s resolveWebviewView sets the page, answers a snapshot message over the source, and lets go when the view is disposed', async () => {
    const posted: unknown[] = [];
    const messageListeners: ((m: unknown) => void)[] = [];
    const disposeListeners: (() => void)[] = [];
    const scriptUris: string[] = [];
    const snapshot = { fake: 'snapshot' };
    let stopped = false;
    const source = {
      snapshot: (): Promise<unknown> => Promise.resolve(snapshot),
      onChanged: (): (() => void) => () => { stopped = true; },
      command: (): Promise<unknown> => Promise.resolve({ ok: true }),
      prompt(): void { /* not used here */ },
      open(): void { /* not used here */ },
    } as unknown as ProjectSource;
    const webview = {
      options: undefined as unknown,
      html: '',
      cspSource: 'vscode-resource:',
      asWebviewUri(uri: vscode.Uri): { toString(): string } {
        scriptUris.push(uri.path);
        return { toString: () => `https://webview.test${uri.path}` };
      },
      postMessage(message: unknown): Promise<boolean> {
        posted.push(message);
        return Promise.resolve(true);
      },
      onDidReceiveMessage(listener: (m: unknown) => void): { dispose(): void } {
        messageListeners.push(listener);
        return { dispose(): void { /* the listener stays callable, so the bridge's own stop is what is proved */ } };
      },
    };
    const view = {
      webview,
      onDidDispose(listener: () => void): { dispose(): void } {
        disposeListeners.push(listener);
        return { dispose(): void { /* nothing */ } };
      },
    };
    const provider = new ProjectViewProvider(vscode.Uri.file(root), source);
    provider.resolveWebviewView(view as unknown as vscode.WebviewView);

    assert.strictEqual(webview.options && (webview.options as { enableScripts?: boolean }).enableScripts, true, 'scripts are enabled');
    assert.ok(webview.html.includes('project-webview.js'), 'the html names the built page script');
    assert.ok(scriptUris.some(p => p.endsWith('/dist/project-webview.js')), 'the script uri is taken from dist/project-webview.js');
    assert.match(webview.html, /nonce="[A-Za-z0-9_-]+"/, 'the html carries a nonce');
    assert.ok(webview.html.includes(`<style>${themeCss()}</style>`), 'the html carries the editor\'s colours, as the chat\'s page does (28i-UX-2)');

    for (const listener of messageListeners) { listener({ type: 'snapshot', id: 1 }); }
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepStrictEqual(posted, [{ type: 'snapshot', id: 1, snapshot }], 'the snapshot answer is posted to the webview');

    for (const dispose of disposeListeners) { dispose(); }
    assert.ok(stopped, 'the bridge stops listening to the source when the view is disposed');
    posted.length = 0;
    for (const listener of messageListeners) { listener({ type: 'snapshot', id: 2 }); }
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepStrictEqual(posted, [], 'after dispose a delivered message posts nothing');
  });

  test('the extension is active and the view\'s focus command resolves (a smoke check that the view is contributed; it does not prove registration)', async () => {
    await vscode.extensions.getExtension(ID)!.activate();
    await vscode.commands.executeCommand('jawataChat.project.focus');
  });

  test('the project page bundle is built beside the chat\'s', () => {
    assert.ok(fs.existsSync(path.join(root, 'dist', 'project-webview.js')), 'dist/project-webview.js is built');
  });
});
