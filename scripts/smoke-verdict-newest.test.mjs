// smoke_verdict in smoke-lib.sh must hand the NEWEST recording (by modification time) to smoke-verdict.mjs, not the alphabetically first one.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, utimesSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SMOKE_LIB = fileURLToPath(new URL('./smoke-lib.sh', import.meta.url));
const PREFIX = 'smoke-verdict-newest-';
const made = [];

// A temp folder with out/ (the recordings), contract/sessions/R1.jsonl and bin/node, a stand-in that prints the recording it is given.
function setup(oldFile, newFile) {
  const root = mkdtempSync(join(tmpdir(), PREFIX));
  made.push(root);
  const out = join(root, 'out');
  const contract = join(root, 'contract');
  const bin = join(root, 'bin');
  mkdirSync(out);
  mkdirSync(join(contract, 'sessions'), { recursive: true });
  mkdirSync(bin);
  writeFileSync(join(contract, 'sessions', 'R1.jsonl'), '{}\n');
  writeFileSync(join(bin, 'node'), '#!/bin/sh\necho "REC=$2"\n');
  chmodSync(join(bin, 'node'), 0o755);
  writeFileSync(join(out, 'a-old.jsonl'), '{}\n');
  writeFileSync(join(out, 'z-new.jsonl'), '{}\n');
  utimesSync(join(out, 'a-old.jsonl'), new Date(oldFile), new Date(oldFile));
  utimesSync(join(out, 'z-new.jsonl'), new Date(newFile), new Date(newFile));
  return { root, out, contract, bin };
}

// Runs smoke_verdict with the stand-in first on PATH and returns the REC= line it printed.
function verdictLine({ out, contract, bin }) {
  const stdout = execFileSync('bash', ['-c', '. "$SMOKE_LIB"; smoke_verdict'], {
    env: { PATH: `${bin}:${process.env.PATH}`, OUT: out, CONTRACT: contract, SMOKE_LIB },
    encoding: 'utf8',
  });
  return stdout.split('\n').find(line => line.startsWith('REC=')) ?? '';
}

after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

test('smoke_verdict hands the NEWER recording to smoke-verdict.mjs, though its name sorts later', () => {
  const env = setup('2026-01-01T00:00:00Z', '2026-06-01T00:00:00Z');
  assert.equal(verdictLine(env), `REC=${env.out}/z-new.jsonl`);
});

test('the choice follows the modification time and not the name', () => {
  const env = setup('2026-06-01T00:00:00Z', '2026-01-01T00:00:00Z');
  assert.equal(verdictLine(env), `REC=${env.out}/a-old.jsonl`);
});

test('an out folder with no recording exits 1 and says no recording was written', () => {
  const env = setup('2026-01-01T00:00:00Z', '2026-06-01T00:00:00Z');
  rmSync(join(env.out, 'a-old.jsonl'));
  rmSync(join(env.out, 'z-new.jsonl'));
  let thrown = null;
  try {
    verdictLine(env);
  } catch (err) {
    thrown = err;
  }
  assert.notEqual(thrown, null, 'smoke_verdict did not fail');
  assert.equal(thrown.status, 1);
  assert.match(thrown.stdout, /RESULT: no recording was written/);
});
