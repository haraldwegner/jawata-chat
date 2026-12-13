// The recorder's command line: `node scripts/record-engine.mjs <scenario> <scratch-dir> <output-file>`.
// The agent is a stand-in (the repository's replay agent) named by RECORD_AGENT_COMMAND; no engine and no Cursor run here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { localAccountName } from '../dist/account.js';
import { readSession } from '../dist/recording.js';
import { checkLevel1 } from '../dist/level1.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const script = resolve(here, '../../../scripts/record-engine.mjs');
const replayBin = resolve(here, '../dist/bin/replay.js');
const r1 = resolve(here, '../sessions/R1.jsonl');
const node = process.execPath;

function fixtureDir() { return mkdtempSync(join(tmpdir(), 'record-engine-cli-')); }

function run(args, agentCommand) {
  return spawnSync(node, [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, RECORD_AGENT_COMMAND: JSON.stringify(agentCommand) },
    timeout: 120000,
  });
}

test('the commands scenario with the replay agent writes a clean promoted file holding the replayed command list', () => {
  const dir = fixtureDir();
  const scratch = join(dir, 'scratch');
  const out = join(dir, 'R3-candidate.jsonl');
  const res = run(['commands', scratch, out], [node, replayBin, r1]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(existsSync(out), true);
  assert.equal(existsSync(join(scratch, 'commands-raw.jsonl')), true, 'the raw file is kept in the scratch folder');
  const lines = readSession(out);
  assert.deepEqual(checkLevel1(lines), []);
  assert.ok(lines.some(l => l.msg.params?.update?.sessionUpdate === 'available_commands_update'), 'the replayed command list is in the output');
});

// the name the recorder must refuse is the one localAccountName answers; on GitHub's build machine that is none (its account is the
// service account runner), so there is no person's name to plant there, and account.test.mjs pins that rule on its own
const user = localAccountName();
test('a stand-in agent that puts the machine user name into a message makes the command exit non-zero and writes no output',
  { skip: user === '' ? 'this machine\'s account is GitHub\'s service account, no name a recording must not hold' : false }, () => {
  const dir = fixtureDir();
  const scratch = join(dir, 'scratch');
  const out = join(dir, 'leak.jsonl');
  const leaky = join(dir, 'leaky-R1.jsonl');
  writeFileSync(leaky, readFileSync(r1, 'utf8').replace('"name":"brainstorm","description":"', `"name":"brainstorm","description":"${user} `));
  const res = run(['commands', scratch, out], [node, replayBin, leaky]);
  assert.notEqual(res.status, 0);
  assert.equal(existsSync(out), false);
});

test('the brain scenario sends the change with the value RECORD_BRAIN_VALUE names, not the first other value', () => {
  const dir = fixtureDir();
  const out = join(dir, 'R5-candidate.jsonl');
  const res = spawnSync(node, [script, 'brain', join(dir, 'scratch'), out], {
    encoding: 'utf8',
    env: { ...process.env, RECORD_AGENT_COMMAND: JSON.stringify([node, replayBin, resolve(here, '../sessions/R5.jsonl')]), RECORD_BRAIN_VALUE: 'cursor|chosen-model[]' },
    timeout: 120000,
  });
  assert.equal(res.status, 0, res.stderr);
  const change = readSession(out).find(l => l.dir === 'send' && l.msg.method === 'session/set_config_option');
  assert.equal(change.msg.params.configId, 'principal-brain');
  assert.equal(change.msg.params.value, 'cursor|chosen-model[]');
});

test('the proposal scenario with RECORD_MODE sets that mode before it sends the prompt', () => {
  const dir = fixtureDir();
  const out = join(dir, 'R7-candidate.jsonl');
  const r5 = readFileSync(resolve(here, '../sessions/R5.jsonl'), 'utf8').split('\n').filter(Boolean);
  const change = r5.filter(l => l.includes('"session/set_config_option"') || (JSON.parse(l).dir === 'recv' && JSON.parse(l).msg.id === 2 && JSON.parse(l).msg.result));
  const stand = join(dir, 'stand-in.jsonl');
  writeFileSync(stand, [...readFileSync(r1, 'utf8').split('\n').filter(Boolean), ...change].join('\n') + '\n');
  const res = spawnSync(node, [script, 'proposal', join(dir, 'scratch'), out], {
    encoding: 'utf8',
    env: { ...process.env, RECORD_AGENT_COMMAND: JSON.stringify([node, replayBin, stand]), RECORD_MODE: 'team' },
    timeout: 120000,
  });
  assert.equal(res.status, 0, res.stderr);
  const sent = readSession(out).filter(l => l.dir === 'send' && ['session/set_config_option', 'session/prompt'].includes(l.msg.method));
  assert.deepEqual(sent.map(l => l.msg.method), ['session/set_config_option', 'session/prompt']);
  assert.deepEqual([sent[0].msg.params.configId, sent[0].msg.params.value], ['mode', 'team']);
});

test('the proposal scenario with RECORD_PROMPT sends that text as its prompt', () => {
  const dir = fixtureDir();
  const out = join(dir, 'R7-candidate.jsonl');
  const res = spawnSync(node, [script, 'proposal', join(dir, 'scratch'), out], {
    encoding: 'utf8',
    env: { ...process.env, RECORD_AGENT_COMMAND: JSON.stringify([node, replayBin, r1]), RECORD_PROMPT: 'Hire the developer to write a.txt.' },
    timeout: 120000,
  });
  assert.equal(res.status, 0, res.stderr);
  const prompt = readSession(out).find(l => l.dir === 'send' && l.msg.method === 'session/prompt');
  assert.equal(prompt.msg.params.prompt[0].text, 'Hire the developer to write a.txt.');
});

test('an unknown scenario exits non-zero with a usage line and writes nothing', () => {
  const dir = fixtureDir();
  const out = join(dir, 'x.jsonl');
  const res = run(['nonsense', join(dir, 'scratch'), out], [node, replayBin, r1]);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /usage/);
  assert.equal(existsSync(out), false);
});

test('a missing argument exits non-zero with a usage line and writes nothing', () => {
  const dir = fixtureDir();
  const res = run(['commands', join(dir, 'scratch')], [node, replayBin, r1]);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /usage/);
  assert.deepEqual(readdirSync(dir), []);
});
