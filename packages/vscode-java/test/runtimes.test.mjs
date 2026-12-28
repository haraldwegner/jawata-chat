import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

const { runtimeOf, withRuntime, addJavaRuntime } = createRequire(import.meta.url)('../out/runtimes.js');

const home = '/jdks/jdk21';

/** A file reader over a map of path to text: a path present with an empty text exists, a path absent does not. */
function filesOf(map) {
  return { exists: p => p in map, read: p => map[p] };
}

const jdk21 = { [join(home, 'bin', 'java')]: '', [join(home, 'release')]: 'JAVA_VERSION="21.0.2"\n' };

test('a folder with bin/java and a release line JAVA_VERSION="21.0.2" is named JavaSE-21 with its path', () => {
  assert.deepEqual(runtimeOf(home, filesOf(jdk21)), { name: 'JavaSE-21', path: home });
});

test('a release line JAVA_VERSION="1.8.0_392" is named JavaSE-1.8', () => {
  const files = { [join(home, 'bin', 'java')]: '', [join(home, 'release')]: 'JAVA_VERSION="1.8.0_392"\n' };
  assert.deepEqual(runtimeOf(home, filesOf(files)), { name: 'JavaSE-1.8', path: home });
});

test('a folder with bin/java.exe only, and no bin/java, is accepted as a JDK', () => {
  const files = { [join(home, 'bin', 'java.exe')]: '', [join(home, 'release')]: 'JAVA_VERSION="21.0.2"\n' };
  assert.deepEqual(runtimeOf(home, filesOf(files)), { name: 'JavaSE-21', path: home });
});

test('a folder with no bin/java gives an error that names the home', () => {
  const result = runtimeOf(home, filesOf({ [join(home, 'release')]: 'JAVA_VERSION="21.0.2"\n' }));
  assert.ok('error' in result, JSON.stringify(result));
  assert.ok(result.error.includes(home), result.error);
});

test('a folder with bin/java but no release file gives an error that names the release file', () => {
  const result = runtimeOf(home, filesOf({ [join(home, 'bin', 'java')]: '' }));
  assert.ok('error' in result, JSON.stringify(result));
  assert.ok(result.error.includes('release'), result.error);
});

test('a release file without a JAVA_VERSION line gives an error that names JAVA_VERSION', () => {
  const files = { [join(home, 'bin', 'java')]: '', [join(home, 'release')]: 'IMPLEMENTOR="x"\n' };
  const result = runtimeOf(home, filesOf(files));
  assert.ok('error' in result, JSON.stringify(result));
  assert.ok(result.error.includes('JAVA_VERSION'), result.error);
});

test('withRuntime on an empty list appends the new runtime and marks it default', () => {
  assert.deepEqual(withRuntime([], { name: 'JavaSE-21', path: home }), [{ name: 'JavaSE-21', path: home, default: true }]);
});

test('withRuntime with an existing default keeps that default and appends the new runtime without one', () => {
  const existing = [{ name: 'A', path: '/a', default: true }];
  const result = withRuntime(existing, { name: 'B', path: '/b' });
  assert.equal(result.length, 2);
  assert.deepEqual(result[0], { name: 'A', path: '/a', default: true });
  assert.notEqual(result[1].default, true);
  assert.equal(result[1].name, 'B');
  assert.equal(result[1].path, '/b');
});

test('withRuntime with the same path replaces the entry in place, keeps its default flag and does not grow the list', () => {
  const existing = [{ name: 'Old', path: '/p', default: true }, { name: 'Other', path: '/o' }];
  const result = withRuntime(existing, { name: 'New', path: '/p' });
  assert.deepEqual(result, [{ name: 'New', path: '/p', default: true }, { name: 'Other', path: '/o' }]);
});

test('withRuntime does not change the list it was given', () => {
  const existing = [{ name: 'A', path: '/a', default: true }];
  const before = JSON.stringify(existing);
  const result = withRuntime(existing, { name: 'B', path: '/b' });
  assert.equal(JSON.stringify(existing), before);
  assert.notEqual(result, existing);
});

/** A host whose pick, files and settings are given, and which records what was written and told. */
function hostOf({ picked, fileMap = {}, existing = [] }) {
  const writes = [];
  const tells = [];
  return {
    writes,
    tells,
    pickFolder: async () => picked,
    files: filesOf(fileMap),
    read: () => existing,
    write: async list => { writes.push(list); },
    tell: text => { tells.push(text); },
  };
}

test('addJavaRuntime on a cancelled pick writes nothing and tells nothing', async () => {
  const host = hostOf({ picked: undefined });
  assert.equal(await addJavaRuntime(host), undefined);
  assert.deepEqual(host.writes, []);
  assert.deepEqual(host.tells, []);
});

test('addJavaRuntime on a folder that is no JDK tells the error and writes nothing', async () => {
  const host = hostOf({ picked: '/not/a/jdk' });
  assert.equal(await addJavaRuntime(host), undefined);
  assert.deepEqual(host.writes, []);
  assert.equal(host.tells.length, 1);
  assert.ok(host.tells[0].includes('/not/a/jdk'), host.tells[0]);
});

test('addJavaRuntime on a JDK writes the list once and tells the added runtime', async () => {
  const host = hostOf({ picked: home, fileMap: jdk21 });
  const added = await addJavaRuntime(host);
  assert.deepEqual(added, { name: 'JavaSE-21', path: home });
  assert.equal(host.writes.length, 1);
  assert.deepEqual(host.writes[0], [{ name: 'JavaSE-21', path: home, default: true }]);
  assert.deepEqual(host.tells, [`Added JavaSE-21: ${home}`]);
});
