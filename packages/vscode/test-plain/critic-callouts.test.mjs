// The critic marks in VS Code's Markdown preview (spec D8, package C3-11) on their own: no vscode host. The markdown-it plugin
// (src/markdown/criticMarkdownIt.ts) and the reader it uses (src/markdown/criticMarkup.ts) are compiled alone with the package's
// TypeScript compiler into a fresh folder, and the compiled plugin is imported. markdown-it comes from the repository's node_modules.
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
const requireFromRepo = createRequire(path.join(repoRoot, 'package.json'));
const markdownIt = requireFromRepo('markdown-it');

const fixturePath = path.join(here, 'fixtures', 'callouts.md');

let outDir;
let pluginMod;

function countOf(html, cls) {
  return (html.match(new RegExp(`class="${cls}"`, 'g')) || []).length;
}

function freshMd(withPlugin) {
  const md = markdownIt();
  if (withPlugin) {
    pluginMod.extendMarkdownIt(md);
  }
  return md;
}

describe('the critic marks in the Markdown preview', () => {
  before(async () => {
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'criticcallouts-'));
    fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
    const run = spawnSync(process.execPath, [
      tsc, path.join(pkgRoot, 'src', 'markdown', 'criticMarkdownIt.ts'),
      '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
      '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
      '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
    ], { encoding: 'utf8', cwd: outDir });
    assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
    pluginMod = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'markdown', 'criticMarkdownIt.js')).href);
  });

  after(() => {
    if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
  });

  it('(a) the fixture with a comment, a suggested change, a hand-typed addition and removal shows five callouts, and the fenced mark stays text', async () => {
    const criticMup = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'markdown', 'criticMarkup.js')).href);
    const base = fs.readFileSync(fixturePath, 'utf8');
    const s1 = 'The first sentence gets a comment made with the command.';
    const commentEnd = base.indexOf(s1) + s1.length - 1;
    const afterComment = criticMup.applyEdit(base, criticMup.comment(commentEnd, 'shorten this'));
    const start = afterComment.indexOf('an old name');
    const end = start + 'an old name'.length;
    const text = criticMup.applyEdit(afterComment, criticMup.suggestChange(afterComment, start, end, 'a new name'));

    const html = freshMd(true).render(text);
    assert.equal(countOf(html, 'jawata-comment'), 1, 'one comment callout');
    assert.equal(countOf(html, 'jawata-removal'), 2, 'two removal callouts');
    assert.equal(countOf(html, 'jawata-addition'), 2, 'two addition callouts');
    assert.match(html, /<pre><code>/, 'the fenced block renders as code');
    assert.ok(html.includes('a mark inside code stays text&lt;&lt;}'), 'the mark inside the fenced block stays text');
    assert.equal((html.match(/class="jawata-/g) || []).length, 5, 'exactly five callouts in the preview');
  });

  it('(b) CONTROL: the same text rendered without the plugin holds no jawata callout class', () => {
    const text = fs.readFileSync(fixturePath, 'utf8');
    const html = freshMd(false).render(text);
    assert.equal(html.includes('jawata-'), false, 'no callout class without the plugin');
  });

  it('(c) a mark in an inline code span, an unclosed mark and a mark across a blank line stay plain text', () => {
    const md = freshMd(true);
    const code = md.render('Inline `{>>code only<<}` here.');
    assert.equal(code.includes('jawata-'), false, 'no callout inside an inline code span');
    const unclosed = md.render('Open {++never closed here');
    assert.equal(unclosed.includes('jawata-'), false, 'no callout for an unclosed mark');
    assert.ok(unclosed.includes('Open {++never closed here'), 'the unclosed mark stays as written');
    const blank = md.render('A {>>first\n\nsecond<<} end');
    assert.equal(blank.includes('jawata-'), false, 'no callout for a mark across a blank line');
  });

  it('(d) the text of a callout is HTML-escaped', () => {
    const html = freshMd(true).render('Fix {>>a < b & c > d<<} now');
    assert.ok(html.includes('a &lt; b &amp; c &gt; d'), 'the comment text is escaped');
    assert.equal(html.includes('a < b'), false, 'no raw < in the callout');
  });

  it('(e) the rendered HTML of each mark equals calloutHtml of the same mark from the reader', async () => {
    const criticMup = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'markdown', 'criticMarkup.js')).href);
    const text = 'One {>>note<<} two {++added++} three {--gone--} four.';
    const found = criticMup.marks(text);
    assert.equal(found.length, 3, 'the reader finds three marks');
    const html = freshMd(true).render(text);
    for (const mark of found) {
      assert.ok(html.includes(criticMup.calloutHtml(mark)), `rendered HTML holds calloutHtml of ${mark.kind}`);
    }
  });
});

describe('the contribution of the extension', () => {
  it('(f) the package contributes markdown.markdownItPlugins with the value true', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
    assert.equal(pkg.contributes['markdown.markdownItPlugins'], true);
  });

  it('(g) activate returns extendMarkdownIt in production as well as in test mode', () => {
    const src = fs.readFileSync(path.join(pkgRoot, 'src', 'extension.ts'), 'utf8');
    const at = src.lastIndexOf('return { ...apiFor(testMode');
    assert.ok(at >= 0, 'activate ends with the return that spreads the test-mode API');
    const ret = src.slice(at, src.indexOf(';', at) + 1);
    // extendMarkdownIt sits outside apiFor, so it is handed out whether or not the window runs in test mode
    assert.match(ret, /\}\), extendMarkdownIt \};$/, `extendMarkdownIt outside the test-mode hand-out: ${ret}`);
  });
});
