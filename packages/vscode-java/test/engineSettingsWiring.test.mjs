import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = (relative) => readFileSync(join(root, relative), 'utf8');

/**
 * The host module uses the pure send and change functions, the editor's change event and its configuration reader,
 * and names the three keys through getConfiguration('jawata') and getConfiguration('jawataJava').
 */
test('engineSettingsHost.ts uses the pure functions, the change event and the three keys', () => {
  const host = source('src/engineSettingsHost.ts');
  for (const name of ['sendEngineSettings', 'engineSettingsChanged', 'onDidChangeConfiguration', 'affectsConfiguration', 'getConfiguration']) {
    assert.ok(host.includes(name), `engineSettingsHost.ts must use ${name}`);
  }
  assert.ok(host.includes("getConfiguration('jawata')"), "engineSettingsHost.ts must read getConfiguration('jawata')");
  assert.ok(host.includes("getConfiguration('jawataJava')"), "engineSettingsHost.ts must read getConfiguration('jawataJava')");
});

/**
 * The host module does not rely on the language client's configurationSection synchronisation.
 */
test('engineSettingsHost.ts does not contain configurationSection', () => {
  assert.equal(source('src/engineSettingsHost.ts').includes('configurationSection'), false);
});

/**
 * The extension imports the two host functions from './engineSettingsHost'.
 */
test('extension.ts imports sendEngineSettingsOf and watchEngineSettings from ./engineSettingsHost', () => {
  const extension = source('src/extension.ts');
  assert.match(
    extension,
    /import\s*\{[^}]*\bsendEngineSettingsOf\b[^}]*\}\s*from\s*'\.\/engineSettingsHost'/,
  );
  assert.match(
    extension,
    /import\s*\{[^}]*\bwatchEngineSettings\b[^}]*\}\s*from\s*'\.\/engineSettingsHost'/,
  );
});

/**
 * The settings are sent after client.start() and before the 'connected' line is logged.
 */
test('extension.ts sends the settings after await client.start() and before the connected line', () => {
  const extension = source('src/extension.ts');
  const start = extension.indexOf('await client.start();');
  const send = extension.indexOf('await sendEngineSettingsOf(client, log);');
  const connected = extension.indexOf("log.appendLine('jawata Java language server connected.');");
  assert.ok(start >= 0, 'extension.ts must call await client.start()');
  assert.ok(send >= 0, 'extension.ts must call await sendEngineSettingsOf(client, log)');
  assert.ok(connected >= 0, "extension.ts must log 'jawata Java language server connected.'");
  assert.ok(start < send && send < connected, 'the send must lie between client.start() and the connected line');
});

/**
 * The watcher is registered inside activate, before await start(context).
 */
test('extension.ts calls watchEngineSettings inside activate, before await start(context)', () => {
  const extension = source('src/extension.ts');
  const activate = extension.indexOf('activate(');
  const watch = extension.indexOf('watchEngineSettings(() => client');
  const startCall = extension.lastIndexOf('await start(context);');
  assert.ok(activate >= 0, 'extension.ts must define activate');
  assert.ok(watch > activate, 'watchEngineSettings must be called inside activate');
  assert.ok(startCall > watch, 'watchEngineSettings must be called before await start(context)');
});

/**
 * The pure module imports nothing from 'vscode'.
 */
test('engineSettings.ts contains no import of vscode', () => {
  const pure = source('src/engineSettings.ts');
  assert.equal(/from\s+['"]vscode['"]/.test(pure), false);
  assert.equal(/require\(\s*['"]vscode['"]\s*\)/.test(pure), false);
});
