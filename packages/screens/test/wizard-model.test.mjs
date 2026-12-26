// The installation wizard's model: the pure decisions of the Java sentence, the minimum version, the agent rows and the theme name.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { meetsMinimum, javaSentence, agentRows, themeName } = await import('../dist/index.js');

test('meetsMinimum compares dotted version numbers numerically', () => {
  assert.equal(meetsMinimum('21.0.2', '21'), true);
  assert.equal(meetsMinimum('17', '21'), false);
  assert.equal(meetsMinimum('21', '21'), true);
  assert.equal(meetsMinimum('9.0', '21'), false);
  assert.equal(meetsMinimum('21.1', '21.0.5'), true);
  assert.equal(meetsMinimum('10', '9'), true);
  assert.equal(meetsMinimum(null, '21'), false);
});

test('javaSentence gives the sentence of a found Java meeting the minimum, one below it, and none', () => {
  assert.deepEqual(javaSentence({ found: '21.0.2', minimum: '21' }), { ok: true, text: 'Java 21.0.2 found; the minimum is 21.' });
  assert.deepEqual(javaSentence({ found: '17', minimum: '21' }), { ok: false, text: 'Java 17 is below the minimum 21.' });
  assert.deepEqual(javaSentence({ found: null, minimum: '21' }), { ok: false, text: 'Java is missing; the minimum is 21.' });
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
