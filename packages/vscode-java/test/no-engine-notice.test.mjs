import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// the compiled module is CommonJS (the editor loads it so); npm test compiles it into out/ first
const { launchOf, debugLaunchOf } = createRequire(import.meta.url)('../out/launch.js');
const launchSource = readFileSync(new URL('../src/launch.ts', import.meta.url), 'utf8');
const extensionSource = readFileSync(new URL('../src/extension.ts', import.meta.url), 'utf8');

test('an empty or missing command is refused with the wizard line and noEngine true, and launch.ts no longer holds the old setting sentence', () => {
  for (const setting of [undefined, {}, { command: '   ', args: ['--lsp'] }]) {
    const launch = launchOf(setting);
    assert.equal(launch.ok, false);
    assert.equal(launch.why, 'jawata is not installed or not running');
    assert.equal(launch.noEngine, true);
  }
  assert.ok(!launchSource.includes('Set jawataJava.server.command'), 'the old setting sentence is still in launch.ts');
});

test('a command without --lsp keeps its sentence and carries no noEngine', () => {
  const launch = launchOf({ command: 'java', args: ['-jar', 'jawata.jar', '--acp'] });
  assert.equal(launch.ok, false);
  assert.match(launch.why, /--lsp/);
  assert.equal(launch.noEngine, undefined);
});

test('the debugger launch with an empty command is refused with the same wizard line and noEngine true', () => {
  const launch = debugLaunchOf(undefined);
  assert.equal(launch.ok, false);
  assert.equal(launch.why, 'jawata is not installed or not running');
  assert.equal(launch.noEngine, true);
});

test('extension.ts shows the refusal with the Install button and opens the wizard when that button is chosen', () => {
  assert.ok(
    extensionSource.includes('showWarningMessage(launch.why, INSTALL_BUTTON)'),
    'the warning does not carry the launch.why text and the install button',
  );
  assert.ok(
    extensionSource.includes("executeCommand('jawataChat.openWizard')"),
    'the install button does not open the wizard',
  );
});
