#!/usr/bin/env node
// A named run, never part of npm test: records one scenario from a real Cursor-brained session of the installed engine.
// Usage: node scripts/record-engine.mjs <scenario> <scratch-dir> <output-file>
//   scenarios: commands (R3), brain (R5), side (R13), proposal (R7), hires (R4), tree (R12)
// Environment:
//   RECORD_AGENT_COMMAND  the agent command line as a JSON array, e.g. ["java","-jar","/path/jawata.jar","--acp","--url","<resident>"]
//                         (the installed engine), or [node, dist/bin/replay.js, <session.jsonl>] for a stand-in agent.
//   RECORD_HIRE_ID        (hires, tree) the hire to stop, transcribe or re-brain; the engine's hire id, read from its updates.
//   RECORD_BRAIN_VALUE    (brain) the option value the change names, e.g. a model of the same brain; default: the first other value
//   RECORD_PROMPT         (proposal, hires, tree) the text of the turn, instead of the script's own wording
//   RECORD_MODE           (proposal) the engine's mode (team or single) set before the prompt; default: the session's own
//   RECORD_BRAIN          (tree) the brain value the pm's brain is overwritten with.
// The raw traffic goes to <scratch-dir>/<scenario>-raw.jsonl through jawata-acp-tee; it is promoted through jawata-acp-promote
// into <scratch-dir>/<scenario>.jsonl; the output file is written only when the promoted text holds no home path, no local
// user name, no _auth/ notice and no token-looking string.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** A home path, a temporary folder, the macOS users folder, the encoded home of a Claude-style folder name. */
const HOME_PATHS = [/\/home\//, /\/tmp\//, /\/Users\//, /-home-/];
/** A token-looking string: a Bearer header, an sk- key, the JAWATA_KEY variable, an Authorization field. */
const TOKENS = [/Bearer\s+\S+/i, /sk-[A-Za-z0-9]/, /JAWATA_KEY/, /Authorization/i];

/** Reasons a promoted text must not be written; an empty list means it is clean. */
export function refusalsIn(text, userName) {
  const reasons = [];
  if (HOME_PATHS.some(p => p.test(text))) { reasons.push('it holds a home path'); }
  if (userName && text.includes(userName)) { reasons.push('it holds the local user name'); }
  if (text.includes('_auth/')){ reasons.push('it holds an _auth/ notice'); }
  if (TOKENS.some(p => p.test(text))) { reasons.push('it holds a token-looking string'); }
  return reasons;
}

/** Writes the text to the path only when it is clean; returns the reasons and writes nothing when it is not. */
export function writeIfClean(path, text, userName) {
  const reasons = refusalsIn(text, userName);
  if (reasons.length > 0) { return reasons; }
  writeFileSync(path, text);
  return [];
}

const SCENARIOS = ['commands', 'brain', 'side', 'proposal', 'hires', 'tree'];
const USAGE = 'usage: record-engine.mjs <commands|brain|side|proposal|hires|tree> <scratch-dir> <output-file>  '
  + '(environment: RECORD_AGENT_COMMAND, a JSON array with the agent command line)';
const pkgDir = fileURLToPath(new URL('../packages/acp-contract/', import.meta.url));
const dist = (name) => join(pkgDir, 'dist/bin', name);
const pause = (ms) => new Promise(r => setTimeout(r, ms));
const flatChoices = (opt) => (opt.options ?? []).flatMap(o => (o.options ? o.options : [o]));

/** Plays the scenario's client steps over an open connection; the answers and updates are recorded by the tee. */
async function steps(scenario, conn, cwd, sdkMcp) {
  const first = await conn.newSession({ cwd, mcpServers: sdkMcp });
  const sid = first.sessionId;
  const say = (text, sessionId = sid) => conn.prompt({ sessionId, prompt: [{ type: 'text', text }] });
  switch (scenario) {
    case 'commands':
      // the command list arrives in the turn (R1 carries it inside session/prompt), so one short turn asks for it
      await say('Reply with exactly the one word: pong');
      await pause(1000);
      break;
    case 'brain': {
      const opt = (first.configOptions ?? []).find(o => o.id === 'principal-brain')
        ?? (first.configOptions ?? []).find(o => o.category === 'model');
      if (!opt) { throw new Error('the engine offered no principal-brain option'); }
      let value = process.env.RECORD_BRAIN_VALUE;
      if (value) {
        await pause(5000); // the engine's list of models arrives some seconds after the new session
      } else {
        const other = flatChoices(opt).find(c => c.value !== opt.currentValue);
        if (!other) { throw new Error('the principal-brain option offers no other value'); }
        value = other.value;
      }
      await conn.setSessionConfigOption({ sessionId: sid, configId: opt.id, value });
      break;
    }
    case 'side': {
      await say('Reply with exactly the one word: pong');
      const side = await conn.newSession({ cwd, mcpServers: sdkMcp, _meta: { 'jawata/side': true } });
      await say('Reply with exactly the one word: side', side.sessionId);
      break;
    }
    case 'proposal':
      if (process.env.RECORD_MODE) {
        await conn.setSessionConfigOption({ sessionId: sid, configId: 'mode', value: process.env.RECORD_MODE });
      }
      await say(process.env.RECORD_PROMPT ?? 'Use the Write tool to create a.txt containing the word one, and then, separately, the Write tool to create b.txt containing the word two. Do nothing else.');
      break;
    case 'hires':
      await say(process.env.RECORD_PROMPT ?? 'Launch two sub-agents in parallel with the Task tool in a single step. Each must answer with exactly the one word done.');
      await conn.extMethod('_jawata/hire/stop', { sessionId: sid, hireId: requireEnv('RECORD_HIRE_ID') });
      await conn.extMethod('_jawata/hire/transcript', { sessionId: sid, hireId: requireEnv('RECORD_HIRE_ID') });
      break;
    case 'tree':
      await say(process.env.RECORD_PROMPT ?? 'Hire a project manager; that manager hires a chief engineer; the chief engineer hires a developer. Each replies with the one word done.');
      await conn.extMethod('_jawata/brains', { sessionId: sid });
      await conn.extMethod('_jawata/hire/brain', { sessionId: sid, hireId: requireEnv('RECORD_HIRE_ID'), brain: requireEnv('RECORD_BRAIN') });
      break;
    default:
      throw new Error(`no steps for ${scenario}`);
  }
}

function requireEnv(name) {
  const v = process.env[name];
  if (!v) { throw new Error(`${name} must be set for this scenario`); }
  return v;
}

/** Starts the agent through jawata-acp-tee, drives the scenario over its stdio, and closes it. */
async function drive(scenario, agent, raw, cwd) {
  const sdkPath = createRequire(join(pkgDir, 'package.json')).resolve('@agentclientprotocol/sdk');
  const sdk = await import(pathToFileURL(sdkPath).href);
  const [cmd, ...args] = agent;
  const child = spawn(process.execPath, [dist('tee.js'), '--out', raw, '--', cmd, ...args], { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
  const answers = scenario === 'proposal' ? ['allow_once', 'reject_once'] : ['allow_once'];
  let asked = 0;
  const client = {
    async requestPermission(p) {
      const want = answers[Math.min(asked++, answers.length - 1)];
      const option = p.options.find(o => o.kind === want) ?? p.options[0];
      return { outcome: { outcome: 'selected', optionId: option.optionId } };
    },
    async sessionUpdate() {},
  };
  const stream = sdk.ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout));
  const conn = new sdk.ClientSideConnection(() => client, stream);
  try {
    await conn.initialize({ protocolVersion: 1, clientInfo: { name: 'jawata-record-engine', version: '0.0.0' }, clientCapabilities: {} });
    await steps(scenario, conn, cwd, []);
  } finally {
    child.stdin.end();
    if (child.exitCode === null && child.signalCode === null) {
      const timer = setTimeout(() => child.kill('SIGTERM'), 15000);
      await new Promise(r => child.once('close', r));
      clearTimeout(timer);
    }
  }
}

/** The command line: returns the exit code; writes the output file only on a clean promotion. */
export async function main(argv, env = process.env) {
  const [scenario, scratchArg, outArg] = argv;
  let agent = null;
  try { agent = JSON.parse(env.RECORD_AGENT_COMMAND ?? 'null'); } catch { agent = null; }
  if (!SCENARIOS.includes(scenario) || !scratchArg || !outArg || !Array.isArray(agent) || agent.length === 0) {
    console.error(USAGE);
    return 2;
  }
  const scratch = resolve(scratchArg);
  const out = resolve(outArg);
  mkdirSync(join(scratch, 'workspace'), { recursive: true });
  const raw = join(scratch, `${scenario}-raw.jsonl`);
  rmSync(raw, { force: true });
  try {
    await drive(scenario, agent, raw, join(scratch, 'workspace'));
  } catch (e) {
    console.error(`record-engine: ${scenario} did not complete: ${e.message}; nothing written`);
    return 1;
  }
  const promoted = join(scratch, `${scenario}.jsonl`);
  const p = spawnSync(process.execPath, [dist('promote.js'), raw, promoted], { stdio: 'inherit' });
  if (p.status !== 0) {
    console.error('record-engine: promotion refused the raw recording; nothing written');
    return 1;
  }
  // the account name the recording must not hold, decided where promote decides it (acp-contract's localAccountName)
  const { localAccountName } = await import(pathToFileURL(join(pkgDir, 'dist', 'account.js')).href);
  const reasons = writeIfClean(out, readFileSync(promoted, 'utf8'), localAccountName());
  if (reasons.length > 0) {
    console.error(`record-engine: refused, ${reasons.join(', ')}; nothing written`);
    return 1;
  }
  console.error(`recorded ${out}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
