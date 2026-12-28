// The screens page's bundle (dist/screens-webview.js, built from src/webview/screens.ts) on its own: a built file checked
// without the vscode host. It mirrors the checks of project-webview-bundle.test.mjs that apply to a page with no node globals.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const bundle = path.join(root, 'dist', 'screens-webview.js');

describe('the screens page bundle', () => {
  it('is built to dist/screens-webview.js', () => {
    assert.ok(fs.existsSync(bundle), 'dist/screens-webview.js is built');
  });

  it('holds none of the node-only marker process.env', () => {
    const text = fs.readFileSync(bundle, 'utf8');
    assert.ok(!text.includes('process.env'), 'the screens page bundle holds "process.env"');
  });

  it('runs in a page with no node globals and posts a call of the screens port with a numeric id within two seconds', async () => {
    const { JSDOM } = await import('jsdom');
    const { PORT_CALLS } = await import('@jawata/screens-port');
    const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true });
    // browser apis the page needs and jsdom lacks; stubbed here, never in the bundle
    dom.window.matchMedia = () => ({ matches: false, media: '', addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    dom.window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
    const sent = [];
    const errors = [];
    dom.window.acquireVsCodeApi = () => ({ postMessage: m => { sent.push(m); } });
    dom.window.addEventListener('error', e => errors.push(String(e.message)));
    dom.window.eval(fs.readFileSync(bundle, 'utf8'));
    const isCall = m => m && m.type === 'call' && typeof m.id === 'number' && typeof m.name === 'string' && Object.prototype.hasOwnProperty.call(PORT_CALLS, m.name);
    for (let i = 0; i < 100 && !sent.some(isCall); i++) { await new Promise(r => setTimeout(r, 20)); }
    assert.deepStrictEqual(errors, []);
    assert.ok(sent.some(isCall), `a call of the screens port with a numeric id was posted: ${JSON.stringify(sent)}`);
    dom.window.close();
  });
});
