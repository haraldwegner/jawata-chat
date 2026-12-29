// The page asks the engine for word candidates: completeWords goes through the chat's real ACP client to a stand-in engine
// process that the test starts itself and ends by its own handle. The stand-in answers _jawata/complete by echoing the params it got.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { chatWith } from '../dist/test-support.js';
import { initialViewState, reduce } from '../dist/view-state.js';
import { isViewIntent } from '../dist/index.js';

// The stand-in engine, written into a fresh folder under the system temp folder. It loads the SDK by its file URL, since it runs outside the repository.
const SDK_URL = import.meta.resolve('@agentclientprotocol/sdk');
const AGENT_SOURCE = `
const { AgentSideConnection, RequestError, ndJsonStream } = await import(${JSON.stringify(SDK_URL)});
const { Readable, Writable } = await import('node:stream');
const sessionId = 'stand-in';
new AgentSideConnection(() => ({
  async initialize() { return { protocolVersion: 1, agentCapabilities: {}, authMethods: [] }; },
  async newSession() { return { sessionId }; },
  async prompt() { return { stopReason: 'end_turn' }; },
  async cancel() { /* nothing runs */ },
  async extMethod(method, params) {
    if (method.replace(/^_/, '') !== 'jawata/complete') { throw new RequestError(-32601, 'Method not found'); }
    if (params.before === 'boom') { throw new RequestError(-32601, 'Method not found'); }
    if (params.before === 'mixed') { return { candidates: ['a', 3, 'b'] }; }
    if (params.before === 'phrasey') { return { candidates: ['a'], phrase: 'next words' }; }
    if (params.before === 'emptyphrase') { return { candidates: ['a'], phrase: '' }; }
    if (params.before === 'numphrase') { return { candidates: ['a'], phrase: 3 }; }
    return { candidates: ['seen:' + params.before + '|' + (params.prefix ?? '') + '|' + Object.keys(params).join(',')] };
  },
}), ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
`;
const folder = mkdtempSync(join(tmpdir(), 'complete-words-'));
const agentPath = join(folder, 'stand-in-engine.mjs');
writeFileSync(agentPath, AGENT_SOURCE);

/** An agent runner that starts the stand-in engine process; the started children are kept in `children` so the test ends them. */
function standInEngine(children) {
  return (input, output) => {
    const child = spawn(process.execPath, [agentPath], { stdio: ['pipe', 'pipe', 'inherit'] });
    children.push(child);
    input.pipeTo(Writable.toWeb(child.stdin)).catch(() => {});
    Readable.toWeb(child.stdout).pipeTo(output).catch(() => {});
  };
}

/** A chat connected to the stand-in engine, its view messages cleared so the test sees only what follows. */
async function connectedChat(children) {
  const c = chatWith(standInEngine(children));
  await c.sessions.connectToAgent('agent');
  c.port.toView.length = 0;
  return c;
}

const completions = (c) => c.port.toView.filter(m => m.type === 'completion');

test('(a) completeWords with before and prefix: the page is told one completion, with the params the engine received', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completeWords', before: 'fix the ', prefix: 'te' });
    const done = completions(c);
    assert.equal(done.length, 1, `one completion expected, got ${c.port.toView.map(m => m.type).join(',')}`);
    assert.equal(done[0].before, 'fix the ');
    assert.equal(done[0].prefix, 'te');
    // 2026-12-29: every words request carries useList and useModel since commit 378af16a (28i W8, the ABC button); both on is the start state.
    assert.deepEqual(done[0].candidates, ['seen:fix the |te|before,prefix,useList,useModel']);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(b) completeWords without a prefix: the engine receives no prefix key, and the message carries none', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completeWords', before: 'fix the ' });
    const done = completions(c);
    assert.equal(done.length, 1, `one completion expected, got ${c.port.toView.map(m => m.type).join(',')}`);
    // 2026-12-29: every words request carries useList and useModel since commit 378af16a (28i W8, the ABC button); both on is the start state.
    assert.deepEqual(done[0].candidates, ['seen:fix the ||before,useList,useModel']);
    assert.equal('prefix' in done[0], false, 'no prefix field on the message');
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(c) when the engine refuses the request the page is told a completion with no candidates, and no error message', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completeWords', before: 'boom' });
    const done = completions(c);
    assert.equal(done.length, 1, `one completion expected, got ${c.port.toView.map(m => m.type).join(',')}`);
    assert.deepEqual(done[0].candidates, []);
    assert.equal(c.port.toView.some(m => m.type === 'error'), false, 'no error message');
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(d) candidates that are not texts are dropped from the answer', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completeWords', before: 'mixed' });
    const done = completions(c);
    assert.equal(done.length, 1, `one completion expected, got ${c.port.toView.map(m => m.type).join(',')}`);
    assert.deepEqual(done[0].candidates, ['a', 'b']);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(e) with no active session the intent posts nothing and asks the engine nothing', async () => {
  const children = [];
  const c = chatWith(standInEngine(children));
  try {
    await c.port.deliver({ type: 'completeWords', before: 'x ' });
    assert.deepEqual(c.port.toView.map(m => m.type), [], 'the page is told nothing');
    const asked = c.host.traffic.filter(t => t.direction === 'send' && t.message.method === '_jawata/complete');
    assert.deepEqual(asked, [], 'no completion request was sent');
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(f) the view state starts with no completion, and a completion message sets it with its prefix only when it had one', () => {
  assert.equal(initialViewState().completion, null);
  const withPrefix = reduce(initialViewState(), { type: 'completion', before: 'x ', prefix: 'te', candidates: ['a'] });
  assert.deepEqual(withPrefix.completion, { before: 'x ', prefix: 'te', candidates: ['a'] });
  const without = reduce(initialViewState(), { type: 'completion', before: 'x ', candidates: ['a'] });
  assert.deepEqual(without.completion, { before: 'x ', candidates: ['a'] });
  assert.equal('prefix' in without.completion, false, 'no prefix field when the message had none');
});

test('(h) completeWords with a phrase in the engine answer: the page is told one completion carrying the phrase and the candidates', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completeWords', before: 'phrasey' });
    const done = completions(c);
    assert.equal(done.length, 1, `one completion expected, got ${c.port.toView.map(m => m.type).join(',')}`);
    assert.equal(done[0].phrase, 'next words');
    assert.deepEqual(done[0].candidates, ['a']);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(i) completeWords with an empty phrase in the engine answer: the completion has no phrase key', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completeWords', before: 'emptyphrase' });
    const done = completions(c);
    assert.equal(done.length, 1, `one completion expected, got ${c.port.toView.map(m => m.type).join(',')}`);
    assert.equal('phrase' in done[0], false, 'no phrase key on the message');
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(j) completeWords with a phrase that is not text: the completion has no phrase key and keeps the candidates', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completeWords', before: 'numphrase' });
    const done = completions(c);
    assert.equal(done.length, 1, `one completion expected, got ${c.port.toView.map(m => m.type).join(',')}`);
    assert.equal('phrase' in done[0], false, 'no phrase key on the message');
    assert.deepEqual(done[0].candidates, ['a']);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(k) the reducer copies a phrase of a completion message only when it has one', () => {
  assert.equal(initialViewState().completion, null);
  const withPhrase = reduce(initialViewState(), { type: 'completion', before: 'x ', phrase: 'x y', candidates: ['a'] });
  assert.equal(withPhrase.completion.phrase, 'x y');
  const without = reduce(initialViewState(), { type: 'completion', before: 'x ', candidates: ['a'] });
  assert.equal('phrase' in without.completion, false, 'no phrase key when the message had none');
  assert.equal(initialViewState().completion, null);
});

test('(g) isViewIntent accepts completeWords with a text before, with or without a text prefix, and refuses a number', () => {
  assert.equal(isViewIntent({ type: 'completeWords', before: 'x' }), true);
  assert.equal(isViewIntent({ type: 'completeWords', before: 'x', prefix: 'y' }), true);
  assert.equal(isViewIntent({ type: 'completeWords', before: 3 }), false);
  assert.equal(isViewIntent({ type: 'completeWords', before: 'x', prefix: 3 }), false);
});
