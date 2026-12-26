// The installation wizard's model: the pure decisions of the Java sentence, the minimum version, the agent rows and the theme name.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { meetsMinimum, javaSentence, prerequisiteSentence, agentRows, themeName } = await import('../dist/index.js');

test('meetsMinimum compares dotted version numbers numerically', () => {
  assert.equal(meetsMinimum('21.0.2', '21'), true);
  assert.equal(meetsMinimum('17', '21'), false);
  assert.equal(meetsMinimum('21', '21'), true);
  assert.equal(meetsMinimum('9.0', '21'), false);
  assert.equal(meetsMinimum('21.1', '21.0.5'), true);
  assert.equal(meetsMinimum('10', '9'), true);
  assert.equal(meetsMinimum(null, '21'), false);
});

test('javaSentence gives the sentence of a found Java meeting the minimum, one below it, none found, and a found Java with no folder or minimum', () => {
  assert.deepEqual(
    javaSentence({ found: true, version: '21.0.2', folder: '/usr/lib/jvm/java-21', minimum: 21, met: true }),
    { ok: true, text: 'Java 21.0.2 found at /usr/lib/jvm/java-21; the minimum is 21.' },
  );
  assert.deepEqual(
    javaSentence({ found: true, version: '17', folder: '/usr/lib/jvm/java-17', minimum: 21, met: false }),
    { ok: false, text: 'Java 17 found at /usr/lib/jvm/java-17 is below the minimum 21.' },
  );
  assert.deepEqual(
    javaSentence({ found: false, version: null, folder: null, minimum: 21, met: false }),
    { ok: false, text: 'Java is missing; the minimum is 21.' },
  );
  assert.deepEqual(
    javaSentence({ found: true, version: '21.0.2', folder: null, minimum: null, met: true }),
    { ok: true, text: 'Java 21.0.2 found.' },
  );
});

test('prerequisiteSentence gives the met sentence with its version and folder, the unmet one with its missing text, and the unmet one with a found older version', () => {
  assert.deepEqual(
    prerequisiteSentence({ id: 'clangd', label: 'clangd 20 or newer', met: true, version: '20.1.0', folder: '/usr/bin/clangd', missing: null }),
    { ok: true, text: 'clangd 20 or newer: met, version 20.1.0 at /usr/bin/clangd.' },
  );
  assert.deepEqual(
    prerequisiteSentence({ id: 'clangd', label: 'clangd 20 or newer', met: false, version: null, folder: null, missing: 'Install clangd 20 or newer and put it on the PATH.' }),
    { ok: false, text: 'needs clangd 20 or newer: not met. Install clangd 20 or newer and put it on the PATH.' },
  );
  assert.deepEqual(
    prerequisiteSentence({ id: 'clangd', label: 'clangd 20 or newer', met: false, version: '19.1.0', folder: '/usr/bin/clangd', missing: 'clangd 19.1.0 is older than 20.' }),
    { ok: false, text: 'needs clangd 20 or newer: not met. clangd 19.1.0 is older than 20. Found version 19.1.0 at /usr/bin/clangd.' },
  );
});

test('agentRows turns the conversation brains and the brain statuses into rows with label, found, adapter button and login command', () => {
  const brains = [{ id: 'codex', label: 'Codex', ready: false, install: 'npm install -g codex' }, { id: 'claude-code', label: 'Claude Code', ready: true, install: null }];
  const statuses = [{ id: 'codex', loginCommand: 'codex login' }];
  const [codex, claude] = agentRows(brains, statuses);
  assert.equal(codex.label, 'Codex');
  assert.equal(codex.found, 'missing');
  assert.equal(codex.adapterButton, 'Install adapter');
  assert.equal(codex.loginCommand, 'codex login');
  assert.equal(claude.label, 'Claude Code');
  assert.equal(claude.found, 'found');
  assert.equal(claude.adapterButton, 'Update adapter');
  assert.equal(claude.loginCommand, null);
});

test('themeName gives the string, the object name, and the host own text for null', () => {
  assert.equal(themeName('Dark Modern'), 'Dark Modern');
  assert.equal(themeName({ name: 'Solarized' }), 'Solarized');
  assert.equal(themeName(null), "the host's own");
});
