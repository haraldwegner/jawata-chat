// Tests for scripts/pack-closure.sh: packs a workspace package with its
// workspace closure, dependencies first. Run with node --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = 'scripts/pack-closure.sh';

// Builds a throw-away workspace: root package.json with workspaces packages/*,
// and packages @fx/a -> @fx/b -> @fx/c, and @fx/d with no dependencies.
// Every package has a build script that appends its own name to FX_BUILD_LOG.
// `dDevDeps` adds extra devDependencies to @fx/d.
function makeFixture(t, { dDevDeps = {} } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'pack-closure-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, 'ws');
  const out = join(base, 'out');
  const log = join(base, 'build.log');
  mkdirSync(join(root, 'packages'), { recursive: true });
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'fx-root', private: true, workspaces: ['packages/*'] }, null, 2),
  );
  const packages = {
    a: { deps: { '@fx/b': '*' } },
    b: { deps: { '@fx/c': '*' } },
    c: { deps: {} },
    d: { deps: {}, dev: dDevDeps },
  };
  for (const [short, spec] of Object.entries(packages)) {
    const name = `@fx/${short}`;
    const dir = join(root, 'packages', short);
    mkdirSync(dir, { recursive: true });
    const pkg = {
      name,
      version: '0.0.0',
      private: true,
      files: ['index.js'],
      scripts: {
        build: `node -e "require('fs').appendFileSync(process.env.FX_BUILD_LOG,'${name}\\n')"`,
      },
    };
    if (Object.keys(spec.deps).length) pkg.dependencies = spec.deps;
    if (spec.dev && Object.keys(spec.dev).length) pkg.devDependencies = spec.dev;
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2));
    writeFileSync(join(dir, 'index.js'), 'module.exports = {};\n');
  }
  return { base, root, out, log };
}

// Runs the script with the given package name and out-dir. `env` overrides
// the inherited environment; a key set to undefined is removed.
function runPack({ name, out, root, log, unsetRoot = false }) {
  const env = { ...process.env, FX_BUILD_LOG: log };
  if (unsetRoot) delete env.JAWATA_CHAT_ROOT;
  else env.JAWATA_CHAT_ROOT = root;
  return spawnSync('bash', [SCRIPT, name, out], {
    cwd: REPO_ROOT,
    env,
    encoding: 'utf8',
    timeout: 600000,
  });
}

function tarballs(out) {
  if (!existsSync(out)) return [];
  return readdirSync(out).filter((f) => f.endsWith('.tgz')).sort();
}

function buildLines(log) {
  if (!existsSync(log)) return [];
  return readFileSync(log, 'utf8').split('\n').filter((l) => l.length > 0);
}

test('packing @fx/a leaves the tarballs of @fx/a, @fx/b and @fx/c and none of @fx/d', (t) => {
  const fx = makeFixture(t);
  const r = runPack({ name: '@fx/a', out: fx.out, root: fx.root, log: fx.log });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(tarballs(fx.out), ['fx-a-0.0.0.tgz', 'fx-b-0.0.0.tgz', 'fx-c-0.0.0.tgz']);
  assert.ok(!tarballs(fx.out).includes('fx-d-0.0.0.tgz'));
});

test('packing @fx/d leaves exactly one tarball, that of @fx/d', (t) => {
  const fx = makeFixture(t);
  const r = runPack({ name: '@fx/d', out: fx.out, root: fx.root, log: fx.log });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(tarballs(fx.out), ['fx-d-0.0.0.tgz']);
});

test('a workspace dependency named only in devDependencies is not packed', (t) => {
  // @fx/d has @fx/c in devDependencies only.
  const fx = makeFixture(t, { dDevDeps: { '@fx/c': '*' } });
  const r = runPack({ name: '@fx/d', out: fx.out, root: fx.root, log: fx.log });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(tarballs(fx.out), ['fx-d-0.0.0.tgz']);
});

test('after packing @fx/a the build lines are @fx/c, @fx/b, @fx/a in that order', (t) => {
  const fx = makeFixture(t);
  const r = runPack({ name: '@fx/a', out: fx.out, root: fx.root, log: fx.log });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(buildLines(fx.log), ['@fx/c', '@fx/b', '@fx/a']);
});

test('an unknown package name exits non-zero, leaves no tarball, and names it on stderr', (t) => {
  const fx = makeFixture(t);
  const r = runPack({ name: '@fx/zz', out: fx.out, root: fx.root, log: fx.log });
  assert.notEqual(r.status, 0);
  assert.deepEqual(tarballs(fx.out), []);
  assert.match(r.stderr, /@fx\/zz/);
});

test('over the real workspace, packing @jawata/screens leaves its tarball and one per @jawata/ dependency', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'pack-closure-real-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const out = join(base, 'out');
  const log = join(base, 'build.log');

  // Map every workspace package name to its version, read at run time.
  const pkgsDir = join(REPO_ROOT, 'packages');
  const versions = new Map();
  for (const entry of readdirSync(pkgsDir, { withFileTypes: true })) {
    const file = join(pkgsDir, entry.name, 'package.json');
    if (!entry.isDirectory() || !existsSync(file)) continue;
    const p = JSON.parse(readFileSync(file, 'utf8'));
    versions.set(p.name, p.version);
  }

  const screens = JSON.parse(
    readFileSync(join(pkgsDir, 'screens', 'package.json'), 'utf8'),
  );
  const expected = ['jawata-screens-0.0.0.tgz'];
  for (const dep of Object.keys(screens.dependencies ?? {})) {
    if (!dep.startsWith('@jawata/')) continue;
    const version = versions.get(dep);
    assert.ok(version, `no workspace package named ${dep}`);
    expected.push(`${dep.slice(1).replace('/', '-')}-${version}.tgz`);
  }

  const r = runPack({ name: '@jawata/screens', out, log, unsetRoot: true });
  assert.equal(r.status, 0, r.stderr);
  const got = tarballs(out);
  for (const name of expected) {
    assert.ok(got.includes(name), `missing ${name}; got ${got.join(', ')}`);
  }
});
