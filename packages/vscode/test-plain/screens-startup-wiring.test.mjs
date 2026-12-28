// The wiring of the startup problem in the extension host (src/extension.ts) as text: extension.ts imports the vscode module and cannot be
// compiled alone, so the test reads the file and checks its import line and the createScreensHost( call.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const extension = fs.readFileSync(path.resolve(here, '..', 'src', 'extension.ts'), 'utf8');

describe('startup problem wiring in extension.ts (text)', () => {
  it('(1) the import from ./host/screensHost names createScreensHost and startupProblemOf', () => {
    assert.match(extension, /import\s*\{[^}]*\bcreateScreensHost\b[^}]*\bstartupProblemOf\b[^}]*\}\s*from\s*'\.\/host\/screensHost'/);
  });

  it('(2) the createScreensHost( call holds startupProblem: async () => startupProblemOf(await studioOutcome)', () => {
    assert.ok(extension.includes('startupProblem: async () => startupProblemOf(await studioOutcome)'), 'the startupProblem property is missing');
  });

  it('(3) that property sits inside the createScreensHost( call: after its opening and before the next commandRunner:', () => {
    const call = extension.indexOf('createScreensHost(');
    const property = extension.indexOf('startupProblem: async () => startupProblemOf(await studioOutcome)');
    const next = extension.indexOf('commandRunner:', call);
    assert.ok(call !== -1 && property !== -1 && next !== -1, `call ${call}, property ${property}, next ${next}`);
    assert.ok(property > call && property < next, `the property at ${property} is not inside the call ${call}..${next}`);
  });
});
