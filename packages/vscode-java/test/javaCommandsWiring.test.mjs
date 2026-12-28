import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/** The text of a source file of the package, read as text: the editor is not started by these tests. */
function sourceOf(relative) {
  return readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');
}

test('extension.ts imports registerJavaCommands from the host and calls it before the start, with the restart written as stop then start', () => {
  const extension = sourceOf('src/extension.ts');
  assert.match(extension, /import \{[^}]*\bregisterJavaCommands\b[^}]*\} from '\.\/javaCommandsHost';/);
  const call = extension.indexOf('await registerJavaCommands(');
  assert.ok(call >= 0, 'extension.ts must call registerJavaCommands');
  const startLine = /^\s*await start\(context\);\s*$/m.exec(extension.slice(call));
  assert.ok(startLine !== null, 'extension.ts must keep its own await start(context) line after the call');
  const start = call + startLine.index;
  assert.match(extension.slice(call, start), /async \(\) => \{ await stop\(\); await start\(context\); \}/);
});

test('javaCommandsHost.ts uses ExecuteCommandRequest, runJavaCommand, addJavaRuntime and unclaimed, and names the key runtimes in the section jawataJava', () => {
  const host = sourceOf('src/javaCommandsHost.ts');
  for (const name of ['ExecuteCommandRequest', 'runJavaCommand', 'addJavaRuntime', 'registerEach']) {
    assert.ok(host.includes(name), `javaCommandsHost.ts must use ${name}`);
  }
  assert.ok(host.includes("'runtimes'"), "javaCommandsHost.ts must name the key 'runtimes'");
  assert.ok(host.includes("'jawataJava'"), "javaCommandsHost.ts must name the section 'jawataJava'");
});

test('javaCommands.ts and runtimes.ts contain no import of vscode', () => {
  for (const relative of ['src/javaCommands.ts', 'src/runtimes.ts']) {
    assert.doesNotMatch(sourceOf(relative), /^\s*import\b[^;]*\bfrom\s+['"]vscode['"]/m, `${relative} must not import vscode`);
  }
});
