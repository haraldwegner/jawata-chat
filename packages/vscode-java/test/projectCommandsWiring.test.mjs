import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/** The text of a source file of the package, read as text: the editor is not started by these tests. */
function sourceOf(relative) {
  return readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');
}

test('javaCommandsHost.ts exports engineCall, registerJavaCommands uses it, and the send to the engine is written once', () => {
  const host = sourceOf('src/javaCommandsHost.ts');
  assert.match(host, /export function engineCall\(/);
  assert.match(host, /registerJavaCommands[\s\S]*engineCall\(/);
  assert.equal(host.split('ExecuteCommandRequest.type').length - 1, 1, 'the send to the engine must be written once');
});

test('projectCommandsHost.ts uses engineCall, runProjectCommand, pasteAndFix, unclaimed, the explorer paste, onDidCreateFiles and asWorkspaceEdit', () => {
  const host = sourceOf('src/projectCommandsHost.ts');
  for (const name of ['engineCall', 'runProjectCommand', 'pasteAndFix', 'registerEach', 'core.paste', 'onDidCreateFiles', 'asWorkspaceEdit']) {
    assert.ok(host.includes(name), `projectCommandsHost.ts must use ${name}`);
  }
});

test('projectCommandsHost.ts pastes through core.paste and never through filesExplorer.paste, which Theia does not register', () => {
  const host = sourceOf('src/projectCommandsHost.ts');
  assert.doesNotMatch(host, /filesExplorer\.paste/, 'Theia has no command filesExplorer.paste; the paste must use core.paste');
  assert.match(host, /executeCommand\('core\.paste'\)/);
});

test('extension.ts imports registerProjectCommands from the host and calls it after registerJavaCommands and before the start', () => {
  const extension = sourceOf('src/extension.ts');
  assert.match(extension, /import \{[^}]*\bregisterProjectCommands\b[^}]*\} from '\.\/projectCommandsHost';/);
  const javaCall = extension.indexOf('await registerJavaCommands(');
  const projectCall = extension.indexOf('await registerProjectCommands(');
  const start = extension.indexOf('await start(context);', projectCall);
  assert.ok(javaCall >= 0 && projectCall > javaCall, 'registerProjectCommands must be called after registerJavaCommands');
  assert.ok(start > projectCall, 'registerProjectCommands must be called before await start(context)');
});

test('projectCommandsHost.ts lists the Java files before and after core.paste with findFiles and answers pastedJavaFiles', () => {
  const host = sourceOf('src/projectCommandsHost.ts');
  assert.ok(host.split('findFiles(').length - 1 >= 2, 'projectCommandsHost.ts must call findFiles( at least twice');
  assert.ok(host.includes('pastedJavaFiles('), 'projectCommandsHost.ts must call pastedJavaFiles(');
  const first = host.indexOf('findFiles(');
  const last = host.lastIndexOf('findFiles(');
  const paste = host.indexOf("executeCommand('core.paste')");
  assert.ok(first < paste && paste < last, 'core.paste must stand between the first and the last findFiles(, so the listing is taken before and after the paste');
});

test('projectCommands.ts contains no import of vscode', () => {
  assert.doesNotMatch(sourceOf('src/projectCommands.ts'), /^\s*import\b[^;]*\bfrom\s+['"]vscode['"]/m);
});
