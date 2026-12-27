// The profile reader and the block verdict of the window test (src/test-visual/cpu-profile.ts): no vscode host. The file is
// compiled alone with the package's TypeScript compiler into a fresh folder, and the compiled module is imported.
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

let mod;
let outDir;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nrharness-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'test-visual', 'cpu-profile.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  mod = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'test-visual', 'cpu-profile.js')).href);
});

after(() => {
  if (outDir) { fs.rmSync(outDir, { recursive: true, force: true }); }
});

/** The hand-built profile of the tests: outer (node 3) calls inner (node 4); idle (2), garbage collector (5), root (1). */
function handProfile() {
  const nodes = [
    { id: 1, callFrame: { functionName: '(root)', url: '', lineNumber: -1, columnNumber: -1 }, children: [2, 3, 5] },
    { id: 2, callFrame: { functionName: '(idle)', url: '', lineNumber: -1, columnNumber: -1 }, children: [] },
    { id: 3, callFrame: { functionName: 'outer', url: 'file:///a.js', lineNumber: 9, columnNumber: 0 }, children: [4] },
    { id: 4, callFrame: { functionName: 'inner', url: 'file:///a.js', lineNumber: 19, columnNumber: 0 }, children: [] },
    { id: 5, callFrame: { functionName: '(garbage collector)', url: '', lineNumber: -1, columnNumber: -1 }, children: [] },
  ];
  // Leaves: outer, inner, inner, idle, garbage collector, inner, idle, outer.
  const samples = [3, 4, 4, 2, 5, 4, 2, 3];
  // Microseconds: sample i lasts timeDeltas[i + 1]; the last sample lasts timeDeltas[last].
  const timeDeltas = [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000];
  return { nodes, startTime: 0, endTime: 44000, samples, timeDeltas };
}

describe('the summary of a large profile', () => {
  it('answers a profile of 300,000 samples over 40 nodes in a chain of depth 6 in under 3000 ms', (t) => {
    const nodes = [{ id: 1, callFrame: { functionName: '(root)', url: '', lineNumber: -1, columnNumber: -1 }, children: [] }];
    for (let id = 2; id <= 41; id++) {
      const parentId = id - 7 >= 2 ? id - 7 : 1;
      nodes.push({ id, callFrame: { functionName: `f${id}`, url: 'file:///big.js', lineNumber: id, columnNumber: 0 }, children: [] });
      nodes[parentId - 1].children.push(id);
    }
    const samples = [];
    const timeDeltas = [];
    for (let k = 0; k < 300000; k++) {
      samples.push(2 + ((k * 7919) % 40));
      timeDeltas.push(1000);
    }
    const profile = { nodes, startTime: 0, endTime: 300000000, samples, timeDeltas };
    const started = performance.now();
    mod.summarizeProfile(profile);
    const elapsed = performance.now() - started;
    t.diagnostic(`summarizeProfile took ${elapsed.toFixed(0)} ms`);
    assert.ok(elapsed < 3000, `summarizeProfile took ${elapsed.toFixed(0)} ms, over 3000 ms`);
  });
});

describe('the profile reader', () => {
  it('gives each function the sum of the samples whose leaf it is, and drops idle and root', () => {
    const s = mod.summarizeProfile(handProfile());
    const byName = Object.fromEntries(s.rows.map(r => [r.name, r.selfMs]));
    assert.equal(byName.inner, 14);
    assert.equal(byName.outer, 10);
    assert.equal(byName['(garbage collector)'], 6);
    assert.equal(byName['(idle)'], undefined);
    assert.equal(byName['(root)'], undefined);
  });

  it('gives each sample the next time delta in ms, the last one its own, and totals busy and idle', () => {
    const s = mod.summarizeProfile(handProfile());
    assert.equal(s.totalMs, 43);
    assert.equal(s.idleMs, 13);
    assert.equal(s.busyMs, 30);
  });

  it('gives the longest run of non-idle samples and the time before it', () => {
    const s = mod.summarizeProfile(handProfile());
    assert.equal(s.longestBlockMs, 13);
    assert.equal(s.longestBlockAtMs, 14);
  });

  it('gives a function the longest run in which it is anywhere on the stack, broken by idle', () => {
    const s = mod.summarizeProfile(handProfile());
    const byName = Object.fromEntries(s.rows.map(r => [r.name, r.longestBlockMs]));
    assert.equal(byName.outer, 9);
    assert.equal(byName.inner, 7);
    assert.equal(byName['(garbage collector)'], 6);
  });

  it('sorts rows by self ms descending, cuts to top, names an empty function and gives the line plus one', () => {
    const s = mod.summarizeProfile(handProfile());
    assert.deepEqual(s.rows.map(r => r.name), ['inner', 'outer', '(garbage collector)']);
    assert.equal(s.rows[0].line, 20);
    assert.equal(s.rows[1].line, 10);
    assert.equal(mod.summarizeProfile(handProfile(), 1).rows.length, 1);
    const anon = handProfile();
    anon.nodes[2].callFrame.functionName = '';
    const named = mod.summarizeProfile(anon).rows.map(r => r.name);
    assert.ok(named.includes('(anonymous)'));
  });

  it('renders the table exactly, with the summary line, the header and one line per row', () => {
    const s = mod.summarizeProfile(handProfile());
    assert.equal(mod.renderTable('T', s), [
      '#### T',
      'busy 30.0 ms of 43.0 ms; longest block 13.0 ms at 14.0 ms',
      '',
      '| function | self ms | longest block ms |',
      '|---|---:|---:|',
      '| inner (file:///a.js:20) | 14.0 | 7.0 |',
      '| outer (file:///a.js:10) | 10.0 | 9.0 |',
      '| (garbage collector) | 6.0 | 6.0 |',
    ].join('\n'));
  });

  it('escapes a pipe in a name and leaves out the url when it is empty', () => {
    const profile = {
      nodes: [
        { id: 1, callFrame: { functionName: '(root)', url: '', lineNumber: -1, columnNumber: -1 }, children: [2] },
        { id: 2, callFrame: { functionName: 'a|b', url: '', lineNumber: -1, columnNumber: -1 }, children: [] },
      ],
      startTime: 0, endTime: 2000, samples: [2, 2], timeDeltas: [1000, 1000],
    };
    const text = mod.renderTable('P', mod.summarizeProfile(profile));
    assert.ok(text.includes('| a\\|b | 2.0 | 2.0 |'), text);
  });

  it('counts the cpus of a Linux cpu list', () => {
    assert.equal(mod.cpusInList('0-11'), 12);
    assert.equal(mod.cpusInList('0-3,8,10-11'), 7);
    assert.equal(mod.cpusInList('5'), 1);
    assert.equal(mod.cpusInList(''), 0);
    assert.equal(mod.cpusInList(' 0-1\n'), 2);
  });

  it('gives blocks-window when the workbench stall is at least half the block, with the same process', () => {
    const line = mod.verdictLine({
      probeBlockMs: 400, baselineGapMs: 25, workbenchGapMs: 430,
      chatProcess: { id: 4242, type: 'renderer' }, workbenchProcess: { id: 4242, type: 'renderer' },
    });
    assert.equal(line, 'VERDICT blocks-window: a 400 ms block of the chat page stalled the VS Code workbench page by 405 ms; chat page process: renderer 4242; workbench process: renderer 4242.');
  });

  it('gives chat-only when the stall is under half the block, with different processes', () => {
    const line = mod.verdictLine({
      probeBlockMs: 400, baselineGapMs: 25, workbenchGapMs: 60,
      chatProcess: { id: 5000, type: 'renderer' }, workbenchProcess: { id: 4242, type: 'renderer' },
    });
    assert.equal(line, 'VERDICT chat-only: a 400 ms block of the chat page stalled the VS Code workbench page by 35 ms (under half of the block); chat page process: renderer 5000; workbench process: renderer 4242.');
  });

  it('names a null process id unknown and reads a stall of exactly half the block as blocks-window', () => {
    const unknown = mod.verdictLine({
      probeBlockMs: 400, baselineGapMs: 25, workbenchGapMs: 430,
      chatProcess: { id: null, type: 'renderer' }, workbenchProcess: { id: 4242, type: 'renderer' },
    });
    assert.ok(unknown.startsWith('VERDICT blocks-window:'), unknown);
    assert.ok(unknown.includes('chat page process: unknown;'), unknown);
    const half = mod.verdictLine({
      probeBlockMs: 400, baselineGapMs: 25, workbenchGapMs: 225,
      chatProcess: { id: 4242, type: 'renderer' }, workbenchProcess: { id: 4242, type: 'renderer' },
    });
    assert.ok(half.startsWith('VERDICT blocks-window:'), half);
    assert.ok(half.includes('by 200 ms'), half);
  });
});
