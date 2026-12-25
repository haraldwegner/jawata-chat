// F1b: the replay of the studio's answers through the extension's own router, on its own: no vscode host, no window.
// screensReplay.ts is compiled with the package's TypeScript compiler into a fresh folder and imported; the router and the
// file system are stand-ins.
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
const source = path.join(pkgRoot, 'src', 'test-visual', 'screensReplay.ts');

let outDir;
let replay;

before(async () => {
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screensreplay-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, source,
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--rootDir', path.join(repoRoot, 'packages'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  replay = await import(pathToFileURL(path.join(outDir, 'vscode', 'src', 'test-visual', 'screensReplay.js')).href);
});

after(() => {
  if (outDir) fs.rmSync(outDir, { recursive: true, force: true });
});

// The studio's answers: one ok call with a fixture (brainProbe: brain, model), one ok call with none (seatsView),
// and one skipped call (knowledgeStatus).
const STUDIO_ANSWERS = JSON.stringify({
  brainProbe: { source: 'engine', ok: true, answer: { studio: 'x' } },
  seatsView: { source: 'studio', ok: true, answer: { studio: 'y' } },
  knowledgeStatus: { source: 'studio', ok: false, skipped: 'not replayed' },
});

const FIXTURES = {
  'a.json': JSON.stringify({ calls: { brainProbe: { inputs: { brain: 'fake', model: 'm1' } } } }),
  'b.json': JSON.stringify({ calls: { other: { inputs: {} } } }),
};

// A stand-in file system: readFile of the fixtures and of the recorder file, listJsonFiles of the fixtures folder, and the writes.
function fakeIo(recorderText) {
  const io = {
    writes: [],
    dirs: [],
    readFile(file) {
      if (file === '/tmp/recorder.json') {
        if (recorderText === undefined) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
        return recorderText;
      }
      throw new Error(`unexpected read ${file}`);
    },
    listJsonFiles(folder) {
      assert.equal(folder, '/tmp/fixtures');
      return Object.keys(FIXTURES);
    },
    makeDir(folder) {
      io.dirs.push(folder);
    },
    writeFile(file, text) {
      io.writes.push({ file, text });
    },
  };
  return io;
}

// The fixtures folder is read through the io's readFile as <folder>/<name>; the stand-in maps it onto FIXTURES.
function withFixtureReads(io) {
  const base = io.readFile;
  io.readFile = (file) => {
    const name = path.basename(file);
    if (file.startsWith('/tmp/fixtures/') && FIXTURES[name] !== undefined) return FIXTURES[name];
    return base(file);
  };
  return io;
}

const lastWritten = (io) => JSON.parse(io.writes[io.writes.length - 1].text);

describe('screensReplay', () => {
  it('writes the two answers under their names with the studio sources, the skipped marker, and calls the router twice with the fixture arguments in key order', async () => {
    const calls = [];
    const router = {
      brainProbe: (...args) => { calls.push({ name: 'brainProbe', args }); return Promise.resolve({ engine: 1 }); },
      seatsView: (...args) => { calls.push({ name: 'seatsView', args }); return Promise.resolve({ engine: 2 }); },
    };
    const io = withFixtureReads(fakeIo(undefined));
    await replay.replayStudioCalls(router, STUDIO_ANSWERS, '/tmp/fixtures', '/tmp/recorder.json', io);
    const out = lastWritten(io);
    assert.deepEqual(out.brainProbe, { source: 'engine', ok: true, answer: { engine: 1 } });
    assert.deepEqual(out.seatsView, { source: 'studio', ok: true, answer: { engine: 2 } });
    assert.deepEqual(out.knowledgeStatus, { source: 'studio', ok: false, skipped: 'not replayed' });
    assert.equal(calls.length, 2, 'the router is called exactly twice');
    assert.equal(calls.some((c) => c.name === 'knowledgeStatus'), false, 'the skipped call never reaches the router');
    assert.deepEqual(calls[0], { name: 'brainProbe', args: ['fake', 'm1'] });
  });

  it('a call the router rejects is written as not ok with its error, and the other call is still answered', async () => {
    const router = {
      brainProbe: () => Promise.reject(new Error('boom')),
      seatsView: () => Promise.resolve({ engine: 2 }),
    };
    const io = withFixtureReads(fakeIo(undefined));
    await replay.replayStudioCalls(router, STUDIO_ANSWERS, '/tmp/fixtures', '/tmp/recorder.json', io);
    const out = lastWritten(io);
    assert.deepEqual(out.brainProbe, { source: 'engine', ok: false, error: 'boom' });
    assert.deepEqual(out.seatsView, { source: 'studio', ok: true, answer: { engine: 2 } });
  });

  it('an entry already in the recorder file, a tab click call, is still in the written file', async () => {
    const existing = JSON.stringify({ tabClick: { source: 'engine', ok: true, answer: { tab: 'seats' } } });
    const router = {
      brainProbe: () => Promise.resolve({ engine: 1 }),
      seatsView: () => Promise.resolve({ engine: 2 }),
    };
    const io = withFixtureReads(fakeIo(existing));
    await replay.replayStudioCalls(router, STUDIO_ANSWERS, '/tmp/fixtures', '/tmp/recorder.json', io);
    const out = lastWritten(io);
    assert.deepEqual(out.tabClick, { source: 'engine', ok: true, answer: { tab: 'seats' } });
    assert.ok(out.brainProbe, 'the replayed answers are written too');
  });
});
