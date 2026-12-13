import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const here = dirname(fileURLToPath(import.meta.url));
const recorder = join(here, 'support', 'record-tests.cjs');
// any git checkout serves for the recorded HEAD: the one this test runs in (a fixed folder of one machine failed on GitHub's)
const repo = join(here, '..', '..', '..');

const GREEN_CLASS = 'pkg.GreenTest';
const RED_CLASS = 'pkg.RedTest';

// What the fake server sends: a listed tree of two classes, a green run and a red run, shaped as the engine answers them.
const LIST = [
  { name: 'GreenTest', uri: 'file:///scratch/src/pkg/GreenTest.java', line: 3, framework: 'junit5',
    scope: { kind: 'class', typeName: GREEN_CLASS },
    tests: [{ name: 'adds', label: 'adds', line: 5, scope: { kind: 'method', typeName: GREEN_CLASS, methodName: 'adds' } }] },
  { name: 'RedTest', uri: 'file:///scratch/src/pkg/RedTest.java', line: 3, framework: 'junit5',
    scope: { kind: 'class', typeName: RED_CLASS },
    tests: [{ name: 'fails', label: 'fails', line: 5, scope: { kind: 'method', typeName: RED_CLASS, methodName: 'fails' } }] },
];
const GREEN = { state: 'FINISHED', summary: { total: 1, passed: 1, failed: 0, skipped: 0 }, failures: [] };
const RED = {
  state: 'FINISHED', summary: { total: 1, passed: 0, failed: 1, skipped: 0 },
  failures: [{ testClass: RED_CLASS, testMethod: 'fails', status: 'FAILED', message: 'expected 1 but was 2', line: 6 }],
};

// A fake language server over Content-Length stdio: it answers initialize, the listing, the two runs, shutdown and exit, and it sends one
// progress notification before each run's answer, as the engine does.
const FAKE_SERVER = `
const LIST = ${JSON.stringify(LIST)};
const GREEN = ${JSON.stringify(GREEN)};
const RED = ${JSON.stringify(RED)};
let buf = Buffer.alloc(0);
function send(obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  process.stdout.write('Content-Length: ' + body.length + '\\r\\n\\r\\n');
  process.stdout.write(body);
}
function handle(msg) {
  if (msg.method === 'initialize') return send({ jsonrpc: '2.0', id: msg.id, result: { capabilities: {} } });
  if (msg.method === 'jawata/tests/list') return send({ jsonrpc: '2.0', id: msg.id, result: LIST });
  if (msg.method === 'jawata/tests/run') {
    send({ jsonrpc: '2.0', method: 'jawata/tests/progress', params: { token: msg.params.token, progress: { testsFinished: 1, plannedTests: 1 } } });
    return send({ jsonrpc: '2.0', id: msg.id, result: msg.params.scope.typeName === '${GREEN_CLASS}' ? GREEN : RED });
  }
  if (msg.method === 'shutdown') return send({ jsonrpc: '2.0', id: msg.id, result: null });
  if (msg.method === 'exit') process.exit(0);
}
process.stdin.on('data', chunk => {
  buf = Buffer.concat([buf, chunk]);
  for (;;) {
    const at = buf.indexOf('\\r\\n\\r\\n');
    if (at < 0) return;
    const length = Number(/Content-Length: *(\\d+)/i.exec(buf.slice(0, at).toString())[1]);
    if (buf.length < at + 4 + length) return;
    const msg = JSON.parse(buf.slice(at + 4, at + 4 + length).toString('utf8'));
    buf = buf.slice(at + 4 + length);
    handle(msg);
  }
});
`;

test('the recorder writes the three answers and the provenance from what the server sent, and ends the child', () => {
  const dir = mkdtempSync(join(tmpdir(), 'record-tests-'));
  const fake = join(dir, 'fake-server.cjs');
  writeFileSync(fake, FAKE_SERVER);
  const jar = join(dir, 'jawata.jar');
  writeFileSync(jar, 'not a real jar: the test runs the fake server instead of the bridge');
  const out = join(dir, 'recording');
  mkdirSync(out);

  execFileSync('node', [recorder, jar, out], {
    timeout: 60_000,
    env: {
      ...process.env,
      JAWATA_RECORD_BRIDGE: fake, // the test's seam: the child is the fake server, still under `timeout 300`
      JAWATA_RECORD_URL: 'http://127.0.0.1:9',
      JAWATA_KEY: 'test-key',
      JAWATA_RECORD_PROJECT: dir,
      JAWATA_RECORD_GREEN: GREEN_CLASS,
      JAWATA_RECORD_RED: RED_CLASS,
      JAWATA_RECORD_REPO: repo,
    },
  });

  assert.deepEqual(JSON.parse(readFileSync(join(out, 'list.json'), 'utf8')), LIST);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'run-green.json'), 'utf8')), GREEN);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'run-red.json'), 'utf8')), RED);

  const provenance = readFileSync(join(out, 'provenance.txt'), 'utf8');
  assert.ok(provenance.includes(`jar: ${jar}`), 'the jar path, absolute');
  assert.ok(provenance.includes(`jarModified: ${statSync(jar).mtime.toISOString()}`), 'the jar modification time, as ISO');
  assert.match(provenance, /gitHead: [0-9a-f]{40}/);
  assert.match(provenance, /command: .*timeout 300/);
  assert.match(provenance, /child exit: 0/);
});
