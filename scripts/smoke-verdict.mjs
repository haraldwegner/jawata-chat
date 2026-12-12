#!/usr/bin/env node
// The smoke verdict: compares a recording with R1 after dropping the chat's own team poll (_jawata/hire/team, sent by the Agent Control
// panel, and its answer). Usage: node scripts/smoke-verdict.mjs <recording.jsonl> <expected.jsonl> <contract-dir>
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

const [recording, expected, contract] = process.argv.slice(2);
if (!recording || !expected || !contract) {
  process.stderr.write('usage: smoke-verdict.mjs <recording.jsonl> <expected.jsonl> <contract-dir>\n');
  process.exit(2);
}

const TEAM_POLL = '_jawata/hire/team';
const frames = fs.readFileSync(recording, 'utf8').split('\n').filter(line => line.trim() !== '').map(line => JSON.parse(line));

// The ids of the team polls the chat sent: their answers are the recv frames with those ids and no method.
const pollIds = new Set(frames.filter(f => f.dir === 'send' && f.msg.method === TEAM_POLL).map(f => f.msg.id));
const kept = frames.filter(f => {
  if (f.dir === 'send' && f.msg.method === TEAM_POLL) return false;
  if (f.dir === 'recv' && f.msg.method === undefined && pollIds.has(f.msg.id)) return false;
  return true;
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-verdict-'));
const filtered = path.join(dir, 'recording.jsonl');
let status = 1;
try {
  fs.writeFileSync(filtered, kept.map(f => JSON.stringify(f)).join('\n') + '\n');
  const run = spawnSync(process.execPath, [path.join(contract, 'dist/bin/compare.js'), filtered, expected], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  process.stdout.write(run.stdout);
  status = run.status === null ? 1 : run.status;
} finally {
  fs.unlinkSync(filtered);
  fs.rmdirSync(dir);
}
process.exit(status);
