import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { problemWithSpec, projectFilesOf, writeProject } = require('../out/createProject.js');
const { pomOf } = require('../out/maven.js');

const GROUP_SENTENCE = 'The group id must be lower-case words separated by dots, for example com.example.';
const ARTIFACT_SENTENCE = 'The artifact id must start with a letter and hold only letters, digits, dots, dashes and underscores.';
const VERSION_SENTENCE = 'The version must not be empty or hold spaces.';
const JAVA_SENTENCE = 'The Java version must be a number from 8 up.';

const valid = { groupId: 'com.example', artifactId: 'demo-app', version: '1.0.0', javaVersion: '17' };

function recordingPort(listAnswer) {
  const calls = [];
  return {
    calls,
    port: {
      list: async folder => { calls.push(['list', folder]); return listAnswer; },
      makeDir: async folder => { calls.push(['makeDir', folder]); },
      writeFile: async (file, content) => { calls.push(['writeFile', file, content]); },
    },
  };
}

test('a bad group id is answered with its exact sentence', () => {
  assert.equal(problemWithSpec({ ...valid, groupId: 'Com.Example' }), GROUP_SENTENCE);
});

test('a bad artifact id is answered with its exact sentence', () => {
  assert.equal(problemWithSpec({ ...valid, artifactId: '1demo' }), ARTIFACT_SENTENCE);
});

test('an empty or spaced version is answered with its exact sentence', () => {
  assert.equal(problemWithSpec({ ...valid, version: '' }), VERSION_SENTENCE);
  assert.equal(problemWithSpec({ ...valid, version: '1.0 beta' }), VERSION_SENTENCE);
});

test('a Java version that is not a number from 8 up is answered with its exact sentence', () => {
  assert.equal(problemWithSpec({ ...valid, javaVersion: '7' }), JAVA_SENTENCE);
});

test('a valid spec answers no problem', () => {
  assert.equal(problemWithSpec(valid), undefined);
});

test('Java version 8 is valid', () => {
  assert.equal(problemWithSpec({ ...valid, javaVersion: '8' }), undefined);
});

test('the first failing check is the one answered: a wrong group id and version answers the group id sentence', () => {
  assert.equal(problemWithSpec({ ...valid, groupId: 'Bad', version: '' }), GROUP_SENTENCE);
});

test('projectFilesOf answers the three paths in order', () => {
  assert.deepEqual(projectFilesOf(valid).map(file => file.path), [
    'pom.xml',
    'src/main/java/com/example/App.java',
    '.gitignore',
  ]);
});

test('pom.xml holds the three coordinates, packaging jar and the release number', () => {
  const pom = projectFilesOf(valid)[0].content;
  assert.ok(pom.includes('<groupId>com.example</groupId>'));
  assert.ok(pom.includes('<artifactId>demo-app</artifactId>'));
  assert.ok(pom.includes('<version>1.0.0</version>'));
  assert.ok(pom.includes('<packaging>jar</packaging>'));
  assert.ok(pom.includes('<maven.compiler.release>17</maven.compiler.release>'));
});

test('App.java sits under the group folders and holds the package line and the hello line', () => {
  const app = projectFilesOf(valid)[1].content;
  assert.ok(app.includes('package com.example;'));
  assert.ok(app.includes('Hello from demo-app'));
});

test('the generated pom reads back through pomOf with the spec coordinates and no dependencies or modules', () => {
  const summary = pomOf(projectFilesOf(valid)[0].content);
  assert.equal(summary.groupId, 'com.example');
  assert.equal(summary.artifactId, 'demo-app');
  assert.equal(summary.version, '1.0.0');
  assert.equal(summary.packaging, 'jar');
  assert.deepEqual(summary.dependencies, []);
  assert.deepEqual(summary.modules, []);
});

test('writeProject makes the folder first, writes the three files in order and answers their joined paths', async () => {
  const folder = path.join('/tmp', 'demo-stand-in');
  const { calls, port } = recordingPort(undefined);
  const written = await writeProject(folder, valid, port);
  const files = projectFilesOf(valid);
  assert.deepEqual(written, files.map(file => path.join(folder, file.path)));
  assert.deepEqual(calls[0], ['list', folder]);
  assert.deepEqual(calls[1], ['makeDir', folder]);
  const writes = calls.filter(call => call[0] === 'writeFile');
  assert.deepEqual(writes, files.map(file => ['writeFile', path.join(folder, file.path), file.content]));
});

test('a folder that is not empty makes writeProject throw the exact message and write nothing', async () => {
  const folder = path.join('/tmp', 'demo-full');
  const { calls, port } = recordingPort(['x']);
  await assert.rejects(() => writeProject(folder, valid, port), { name: 'Error', message: `createProject: the folder ${folder} is not empty` });
  assert.deepEqual(calls, [['list', folder]]);
});

test('a folder that does not exist yet is allowed', async () => {
  const { port } = recordingPort(undefined);
  const written = await writeProject('/tmp/demo-new', valid, port);
  assert.equal(written.length, 3);
});

test('an invalid spec makes writeProject throw its sentence and write nothing', async () => {
  const { calls, port } = recordingPort(undefined);
  await assert.rejects(() => writeProject('/tmp/demo-bad', { ...valid, javaVersion: '7' }, port), { name: 'Error', message: JAVA_SENTENCE });
  assert.equal(calls.filter(call => call[0] === 'writeFile' || call[0] === 'makeDir').length, 0);
});

test('one run on a real scratch folder leaves the three files on disk with the pom text', async () => {
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'create-project-'));
  try {
    const folder = path.join(scratch, 'demo-app');
    const port = {
      list: async f => {
        try { return await readdir(f); } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
      },
      makeDir: async f => { await mkdir(f, { recursive: true }); },
      writeFile: async (file, content) => { await writeFile(file, content); },
    };
    await writeProject(folder, valid, port);
    const files = projectFilesOf(valid);
    for (const file of files) {
      const onDisk = await readFile(path.join(folder, file.path), 'utf8');
      assert.equal(onDisk, file.content);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
