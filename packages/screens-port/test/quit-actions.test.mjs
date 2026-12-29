// The quit actions of the port: the built declaration file names all six values of performQuitAction, the values the
// studio's quit dialog offers. The page build checks the same declaration (scripts/port-compat.mjs).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const declaration = path.resolve(here, '..', 'dist', 'port.d.ts');
const WANTED = ['cancel', 'hideToTray', 'stopAndQuit', 'quit', 'compactAndQuit', 'cancelCompaction'];

describe('performQuitAction', () => {
  it('is declared with all six quit action values', () => {
    const text = fs.readFileSync(declaration, 'utf8');
    const line = text.split('\n').find((l) => l.includes('performQuitAction('));
    assert.ok(line, `no performQuitAction declaration in ${declaration}`);
    const missing = WANTED.filter((value) => !line.includes(`'${value}'`));
    assert.deepEqual(missing, [], `performQuitAction lacks the values: ${missing.join(', ')}`);
  });
});
