import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';

const { debugLaunchOf, debugConfigurationOf, launchOf } = createRequire(import.meta.url)('../out/launch.js');

const NO_FOLDER_WHY = 'jawata Java: open a folder so the engine can find the project to run, or give mainClass and classpath in the launch configuration.';

test('the debugger runs the language server\'s launcher with --dap where --lsp was, and the same environment', () => {
  const launch = debugLaunchOf({ command: 'java', args: ['-jar', 'jawata.jar', '--lsp', '--url', 'http://127.0.0.1:9'], env: { JAWATA_KEY: 'k' } });
  assert.deepEqual(launch, { ok: true, command: 'java', args: ['-jar', 'jawata.jar', '--dap', '--url', 'http://127.0.0.1:9'], env: { JAWATA_KEY: 'k' } });
});

test('the engine the studio named for this window replaces the address and key, as it does for the language server', () => {
  const launch = debugLaunchOf({ command: 'java', args: ['--lsp'], env: { JAWATA_URL: 'http://old', JAWATA_KEY: 'old' } }, { url: 'http://127.0.0.1:7', key: 'new' });
  assert.equal(launch.ok, true);
  assert.equal(launch.env.JAWATA_URL, 'http://127.0.0.1:7');
  assert.equal(launch.env.JAWATA_KEY, 'new');
});

test('a setting the language server would refuse is refused for the debugger in the same words', () => {
  for (const setting of [undefined, { command: '  ', args: ['--lsp'] }, { command: 'java', args: ['--acp'] }]) {
    const launch = debugLaunchOf(setting);
    assert.equal(launch.ok, false);
    assert.equal(launch.why, launchOf(setting).why);
    assert.equal(launch.noEngine, launchOf(setting).noEngine);
    assert.match(launch.why, /jawata is not installed or not running|--lsp/);
  }
});

test('a blank mainClass and classpath are not sent, and the folder the window has open becomes the working folder', () => {
  const answer = debugConfigurationOf({ mainClass: '', classpath: '' }, '/w');
  assert.deepEqual(answer, { ok: true, config: { type: 'jawata', request: 'launch', name: 'jawata Java', cwd: '/w' } });
});

test('a non-blank mainClass and classpath are kept, trimmed, and no working folder is added', () => {
  const answer = debugConfigurationOf({ mainClass: ' com.A ', classpath: ' target/classes ' }, '/w');
  assert.deepEqual(answer, { ok: true, config: { type: 'jawata', request: 'launch', name: 'jawata Java', mainClass: 'com.A', classpath: 'target/classes' } });
});

test('a program the person gave is kept and the engine finds the project by it, so no working folder is added', () => {
  const answer = debugConfigurationOf({ program: '/w/A.java' }, '/w');
  assert.deepEqual(answer, { ok: true, config: { type: 'jawata', request: 'launch', name: 'jawata Java', program: '/w/A.java' } });
});

test('a working folder the person gave is kept', () => {
  const answer = debugConfigurationOf({ cwd: '/x' }, '/w');
  assert.equal(answer.ok, true);
  assert.equal(answer.config.cwd, '/x');
});

test('a launch that names only mainClass gets the folder the window has open as its working folder, and keeps the mainClass', () => {
  const answer = debugConfigurationOf({ mainClass: 'demo.a.Loop' }, '/work/p');
  assert.equal(answer.ok, true);
  assert.equal(answer.config.cwd, '/work/p');
  assert.equal(answer.config.mainClass, 'demo.a.Loop');
});

test('a launch that names only classpath gets the folder the window has open as its working folder, and keeps the classpath', () => {
  const answer = debugConfigurationOf({ classpath: 'target/classes' }, '/work/p');
  assert.equal(answer.ok, true);
  assert.equal(answer.config.cwd, '/work/p');
  assert.equal(answer.config.classpath, 'target/classes');
});

test('a launch that names both mainClass and classpath gets no working folder', () => {
  const answer = debugConfigurationOf({ mainClass: 'demo.a.Loop', classpath: 'target/classes' }, '/work/p');
  assert.equal(answer.ok, true);
  assert.equal('cwd' in answer.config, false);
});

test('a launch that names only mainClass with no folder open is told what to do, in words', () => {
  assert.deepEqual(debugConfigurationOf({ mainClass: 'demo.a.Loop' }, undefined), { ok: false, why: NO_FOLDER_WHY });
});

test('with no folder open and nothing to find the project by, the person is told what to do, in words', () => {
  assert.deepEqual(debugConfigurationOf({}, undefined), { ok: false, why: NO_FOLDER_WHY });
});

test('the answer carries type jawata, request launch, and the default name unless the person named it', () => {
  assert.deepEqual(debugConfigurationOf({}, '/w'), { ok: true, config: { type: 'jawata', request: 'launch', name: 'jawata Java', cwd: '/w' } });
  assert.equal(debugConfigurationOf({ name: 'mine' }, '/w').config.name, 'mine');
});

test('the manifest no longer requires a class or a classpath, offers program, and its starting configurations name neither', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const debuggers = pkg.contributes.debuggers[0];
  assert.equal(debuggers.configurationAttributes.launch.required, undefined);
  assert.ok(debuggers.configurationAttributes.launch.properties.program, 'program is a property');
  const starts = [debuggers.initialConfigurations?.[0] ?? {}, ...(debuggers.configurationSnippets ?? []).map(s => s.body ?? {})];
  for (const start of starts) {
    assert.equal('mainClass' in start, false);
    assert.equal('classpath' in start, false);
  }
});
