// Plain test of the handoff files the screens window row needs: serveStudio.mjs writes them from /tmp/c4-live/serve.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeHandoff } from '../screens-proof/serveStudio.mjs';

const serveFields = {
  engineUrl: 'http://127.0.0.1:4100/screens',
  engineToken: 'tok-engine',
  doorUrl: 'http://127.0.0.1:4200',
  doorKey: 'key-door',
  enginePid: 1,
  studioPid: 2,
  scriptPid: 3,
  workspace: 'ws-one',
};
const serveText = (omit) => {
  const fields = { ...serveFields };
  if (omit) delete fields[omit];
  return JSON.stringify(fields);
};
const freshDir = () => mkdtempSync(join(tmpdir(), 'screens-record-handoff-'));
const folders = ['/tmp/b-folder', '/tmp/a-folder'];
const idOf = (list) => {
  const sorted = list.map((f) => Buffer.from(f, 'utf8')).sort(Buffer.compare);
  const joined = Buffer.concat(sorted.flatMap((b, i) => (i === 0 ? [b] : [Buffer.from('\n'), b])));
  return createHash('sha256').update(joined).digest('hex');
};

test('writes studio-door.json with exactly the door url and key', () => {
  const dir = freshDir();
  writeHandoff(serveText(), dir, folders);
  const door = JSON.parse(readFileSync(join(dir, 'studio-door.json'), 'utf8'));
  assert.deepEqual(door, { url: 'http://127.0.0.1:4200', key: 'key-door' });
});

test('writes the engine file named by the id, with the url without /screens and the engine token as key', () => {
  const dir = freshDir();
  writeHandoff(serveText(), dir, folders);
  const engine = JSON.parse(readFileSync(join(dir, `${idOf(folders)}.json`), 'utf8'));
  assert.deepEqual(engine, {
    folders,
    workspace: 'ws-one',
    url: 'http://127.0.0.1:4100',
    key: 'tok-engine',
    state: 'ready',
    message: '',
  });
});

test('throws naming the missing field and writes no file, for each of the five required fields', () => {
  for (const field of ['engineUrl', 'engineToken', 'doorUrl', 'doorKey', 'workspace']) {
    const dir = freshDir();
    assert.throws(() => writeHandoff(serveText(field), dir, folders), new RegExp(field));
    assert.deepEqual(readdirSync(dir), [], `no file written when ${field} is missing`);
  }
});

test('returns the id, the SHA-256 of the sorted folders joined by newline', () => {
  const dir = freshDir();
  const id = writeHandoff(serveText(), dir, folders);
  assert.equal(id, idOf(folders));
});
