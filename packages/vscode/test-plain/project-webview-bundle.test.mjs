// The project page's bundle (dist/project-webview.js, built from src/webview/project.ts) on its own: a built file checked
// without the vscode host. It mirrors the checks of src/test/webview-bundle.test.ts that apply to a page with no node globals.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const bundle = path.join(root, 'dist', 'project-webview.js');

describe('the project page bundle', () => {
  it('is built to dist/project-webview.js', () => {
    assert.ok(fs.existsSync(bundle), 'dist/project-webview.js is built');
  });

  it('holds none of the node-only markers and none of the core machinery strings', () => {
    const text = fs.readFileSync(bundle, 'utf8');
    for (const marker of ['process.env', '_jawata/hire/stop', 'session/set_model', 'Disconnected from the agent.', 'Opening the link to agent']) {
      assert.ok(!text.includes(marker), `the project page bundle holds "${marker}"`);
    }
  });

  it('runs in a page with no node globals, mounts the project page and asks the bridge for the snapshot with id 1', async () => {
    const { JSDOM } = await import('jsdom');
    const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true });
    const sent = [];
    const errors = [];
    dom.window.acquireVsCodeApi = () => ({ postMessage: m => { sent.push(m); } });
    dom.window.addEventListener('error', e => errors.push(String(e.message)));
    dom.window.eval(fs.readFileSync(bundle, 'utf8'));
    for (let i = 0; i < 100 && !sent.some(m => m.type === 'snapshot' && m.id === 1); i++) { await new Promise(r => setTimeout(r, 20)); }
    assert.deepStrictEqual(errors, []);
    assert.ok(sent.some(m => m.type === 'snapshot' && m.id === 1), `a snapshot request with id 1 was posted: ${JSON.stringify(sent)}`);
    dom.window.close();
  });
});
