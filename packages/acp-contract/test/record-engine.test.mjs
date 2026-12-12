// The recorder's refusal: a promoted text that holds a home path, the local user name, an _auth/ notice or a token-looking
// string is refused, and nothing is written. Fixture strings only; no engine is started.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { refusalsIn, writeIfClean } from '../../../scripts/record-engine.mjs';

const USER = 'fixtureuser';
const clean = '{"dir":"/workspace","msg":{"jsonrpc":"2.0","method":"session/update"}}\n';

function scratch() { return join(mkdtempSync(join(tmpdir(), 'record-engine-')), 'out.jsonl'); }

test('a promoted text holding a home path is refused and nothing is written', () => {
  const text = '{"dir":"/home/fixtureuser/work"}\n';
  const out = scratch();
  assert.notDeepEqual(refusalsIn(text, USER), []);
  assert.notDeepEqual(writeIfClean(out, text, USER), []);
  assert.equal(existsSync(out), false);
});

test('a promoted text holding the local user name is refused and nothing is written', () => {
  const text = '{"note":"the session belongs to fixtureuser"}\n';
  const out = scratch();
  assert.notDeepEqual(refusalsIn(text, USER), []);
  assert.notDeepEqual(writeIfClean(out, text, USER), []);
  assert.equal(existsSync(out), false);
});

test('a promoted text holding an _auth/ notice is refused and nothing is written', () => {
  const text = '{"msg":{"method":"_auth/login_required"}}\n';
  const out = scratch();
  assert.notDeepEqual(refusalsIn(text, USER), []);
  assert.notDeepEqual(writeIfClean(out, text, USER), []);
  assert.equal(existsSync(out), false);
});

test('a promoted text holding a token-looking header is refused and nothing is written', () => {
  for (const text of ['{"h":"Authorization: Bearer abc123"}\n', '{"k":"sk-abcdef0123456789"}\n', '{"env":"JAWATA_KEY=zzz"}\n']) {
    const out = scratch();
    assert.notDeepEqual(refusalsIn(text, USER), [], text);
    assert.notDeepEqual(writeIfClean(out, text, USER), [], text);
    assert.equal(existsSync(out), false, text);
  }
});

test('a clean promoted text is written and no reason is given', () => {
  const out = scratch();
  assert.deepEqual(refusalsIn(clean, USER), []);
  assert.deepEqual(writeIfClean(out, clean, USER), []);
  assert.equal(existsSync(out), true);
});
