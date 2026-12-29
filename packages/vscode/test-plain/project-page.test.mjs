// The project page's html (src/ui/projectPage.ts) on its own: no vscode host. The file is compiled alone with the package's
// TypeScript compiler into a fresh folder, and the compiled module is imported.
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');

let page;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'projpage-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'ui', 'projectPage.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  page = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'ui', 'projectPage.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

const scriptUri = 'https://webview.test/dist/project-webview.js';
const cspSource = 'vscode-resource:';
const nonce = 'Abc-123_xyz';
// the editor's colours as the extension hands them to a page of ours (src/ui/theme.ts): the inputs the chat's stylesheet reads
const theme = ':root { --jc-host-text: var(--vscode-foreground); --jc-host-accent: var(--vscode-button-background); }';

function html() {
  return page.projectPageHtml({ scriptUri, cspSource, nonce, theme });
}

describe('project page html', () => {
  it('loads the given script uri on a script tag with the given nonce', () => {
    assert.ok(html().includes(`<script nonce="${nonce}" src="${scriptUri}"></script>`), html());
  });

  it('the Content-Security-Policy allows scripts only by that nonce, with no unsafe-inline in script-src', () => {
    const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html())?.[1];
    assert.ok(csp, 'a Content-Security-Policy meta tag');
    const scriptSrc = /script-src ([^;]*)/.exec(csp)?.[1];
    assert.ok(scriptSrc, 'a script-src directive');
    assert.ok(scriptSrc.includes(`'nonce-${nonce}'`), scriptSrc);
    assert.ok(!scriptSrc.includes('unsafe-inline'), scriptSrc);
  });

  it('has the root element the entry mounts into, and the title Jawata Sprint Dashboard', () => {
    assert.ok(html().includes('<div id="root"></div>'), html());
    assert.ok(html().includes('<title>Jawata Sprint Dashboard</title>'), html());
  });

  it('carries the editor\'s colours it is given, in one style element in the head, and no other style (28i-UX-2: it carried none, so nothing followed the theme)', () => {
    const styles = [...html().matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]);
    assert.deepEqual(styles, [theme]);
    assert.ok(html().indexOf('<style>') < html().indexOf('</head>'), 'the style element is in the head');
    assert.ok(!/\sstyle="/.test(html()), 'no element of the html carries a style of its own');
  });

  it('has no inline script body: the only script is the one with a src', () => {
    const bodies = [...html().matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1].trim());
    assert.deepEqual(bodies, ['']);
  });
});
