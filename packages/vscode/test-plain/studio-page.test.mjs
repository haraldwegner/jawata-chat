// Sprint 28l S7r step 7: the Screens view ships the studio's own built page (dist/studio-page), taken from the jawata-studio commit
// studio.ref names. Here: the view says when the page is missing (src/ui/studioPage.ts), the port check refuses a port that no longer
// answers the page's (scripts/port-compat.mjs), the studio checkout is refused when it lacks that commit (scripts/studio-checkout.mjs),
// and the page script refuses a missing checkout or one at another commit (scripts/build-studio-page.sh). No real studio is needed:
// every checkout here is a stand-in made in a fresh folder under the system's temp folder, and removed after.
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const require = createRequire(import.meta.url);
const tsc = require.resolve('typescript/bin/tsc', { paths: [repoRoot] });

let scratch;
let missingStudioPage;
let compat;
let checkout;

before(async () => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'studiopage-'));
  const out = path.join(scratch, 'out');
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(repoRoot, 'packages', 'vscode', 'src', 'ui', 'studioPage.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node', '--outDir', out,
  ], { encoding: 'utf8', cwd: out });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  missingStudioPage = (await import(pathToFileURL(path.join(out, 'studioPage.js')).href)).missingStudioPage;
  compat = await import(pathToFileURL(path.join(repoRoot, 'scripts', 'port-compat.mjs')).href);
  checkout = await import(pathToFileURL(path.join(repoRoot, 'scripts', 'studio-checkout.mjs')).href);
});

after(() => {
  if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
});

/** A stand-in jawata-studio checkout: a git repository with scripts/build-webview-page.sh and one commit; returns its folder and commit. */
function standInStudio(name) {
  const dir = path.join(scratch, name);
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'scripts', 'build-webview-page.sh'), '#!/usr/bin/env bash\nexit 3\n');
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=stand-in', '-c', 'user.email=stand-in@localhost', 'commit', '-q', '-m', 'stand-in');
  return { dir, commit: git('rev-parse', 'HEAD') };
}

/** A repository root holding only studio.ref with the given commit. */
function rootWithRef(name, ref) {
  const dir = path.join(scratch, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'studio.ref'), `${ref}\n`);
  return dir;
}

describe('missingStudioPage', () => {
  it('names the script when dist/studio-page is empty, the style sheet when only the script is there, and nothing when both are', () => {
    const dist = path.join(scratch, 'dist');
    fs.mkdirSync(path.join(dist, 'studio-page'), { recursive: true });
    assert.match(missingStudioPage(dist) ?? '', /dist\/studio-page\/screens-page\.js/);
    fs.writeFileSync(path.join(dist, 'studio-page', 'screens-page.js'), '');
    assert.match(missingStudioPage(dist) ?? '', /dist\/studio-page\/screens-page\.css/);
    fs.writeFileSync(path.join(dist, 'studio-page', 'screens-page.css'), '');
    assert.equal(missingStudioPage(dist), null);
  });
});

describe('port-compat', () => {
  const portDist = path.join(repoRoot, 'packages', 'screens-port', 'dist');

  it('a port answers itself and an equal copy of itself, as the studio\'s vendored copy is', async () => {
    const port = await compat.readPort(portDist);
    assert.deepEqual(compat.portProblems(port, port), []);
    const copy = { calls: structuredClone(port.calls), events: structuredClone(port.events), methods: new Map(port.methods) };
    assert.deepEqual(compat.portProblems(port, copy), []);
  });

  it('an event moved to another owner is named with both owners', async () => {
    const page = await compat.readPort(portDist);
    const [event] = Object.keys(page.events);
    const events = { ...structuredClone(page.events), [event]: { owner: 'elsewhere' } };
    const problems = compat.portProblems(page, { ...page, events });
    assert.deepEqual(problems, [`the event ${event} changed owner from ${page.events[event].owner} to elsewhere`]);
  });

  it('a call removed, a call moved to another owner and a method declared differently are each named', async () => {
    const page = await compat.readPort(portDist);
    const [first, second] = Object.keys(page.calls);
    const calls = { ...page.calls, [second]: { ...page.calls[second], owner: 'elsewhere' } };
    delete calls[first];
    const methods = new Map(page.methods);
    const [method] = methods.keys();
    methods.set(method, `${method}(changed: string): void;`);
    const problems = compat.portProblems(page, { calls, events: page.events, methods });
    assert.ok(problems.some((p) => p.includes(`the call ${first} of the page's port is missing`)), problems.join('\n'));
    assert.ok(problems.some((p) => p.includes(`the call ${second} changed`)), problems.join('\n'));
    assert.ok(problems.some((p) => p.includes(`the method ${method} is declared`)), problems.join('\n'));
  });

  it('additions pass: a call the page never makes cannot break it', async () => {
    const page = await compat.readPort(portDist);
    const calls = { ...page.calls, aCallOnlyThisCheckoutHas: { kind: 'promise', owner: 'manager' } };
    assert.deepEqual(compat.portProblems(page, { ...page, calls }), []);
  });
});

describe('studioCheckout', () => {
  it('refuses a missing checkout and names JAWATA_STUDIO', () => {
    const root = rootWithRef('root-missing', '0'.repeat(40));
    assert.throws(() => checkout.studioCheckout({ JAWATA_STUDIO: path.join(scratch, 'nowhere') }, root), /no jawata-studio checkout at .*JAWATA_STUDIO/);
  });

  it('refuses a checkout that does not hold the commit studio.ref names, and accepts one that does', () => {
    const studio = standInStudio('studio-a');
    const wrong = rootWithRef('root-wrong', 'f'.repeat(40));
    assert.throws(() => checkout.studioCheckout({ JAWATA_STUDIO: studio.dir }, wrong), /does not hold the commit f{40}/);
    const right = rootWithRef('root-right', studio.commit);
    assert.deepEqual(checkout.studioCheckout({ JAWATA_STUDIO: studio.dir }, right), { dir: studio.dir, ref: studio.commit });
    assert.equal(checkout.studioFileAtRef('scripts/build-webview-page.sh', { dir: studio.dir, ref: studio.commit }), '#!/usr/bin/env bash\nexit 3\n');
  });
});

describe('build-studio-page.sh', () => {
  const script = path.join(repoRoot, 'scripts', 'build-studio-page.sh');
  const run = (studio) => spawnSync('bash', [script], { encoding: 'utf8', env: { ...process.env, JAWATA_STUDIO: studio } });

  it('refuses a missing studio checkout and writes no page', () => {
    const result = run(path.join(scratch, 'nowhere'));
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /no jawata-studio checkout at/);
  });

  it('refuses a studio checkout at another commit than studio.ref, and names both commits', () => {
    const studio = standInStudio('studio-b');
    const ref = fs.readFileSync(path.join(repoRoot, 'studio.ref'), 'utf8').trim();
    const result = run(studio.dir);
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stderr.includes(`is at commit ${studio.commit} but studio.ref names ${ref}`), result.stderr);
  });
});
