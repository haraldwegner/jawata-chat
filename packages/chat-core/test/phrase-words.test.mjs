// The grey text of a phrase: completePhrase goes through the chat's real ACP client to a stand-in engine process that the
// test starts itself. The stand-in sends word and correction notifications from its side, chosen by the typed text, and
// answers _jawata/complete with the request number it got, so the test sees what reaches the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { chatWith } from '../dist/test-support.js';

const SDK_URL = import.meta.resolve('@agentclientprotocol/sdk');
const AGENT_SOURCE = `
const { AgentSideConnection, RequestError, ndJsonStream } = await import(${JSON.stringify(SDK_URL)});
const { Readable, Writable } = await import('node:stream');
const sessionId = 'stand-in';
let conn;
conn = new AgentSideConnection(() => ({
  async initialize() { return { protocolVersion: 1, agentCapabilities: {}, authMethods: [] }; },
  async newSession() { return { sessionId }; },
  async prompt(params) {
    const text = params.prompt.map(p => p.text ?? '').join('');
    if (text === 'hello there') {
      await conn.sessionUpdate({ sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi, how can I help?' } } });
    }
    return { stopReason: 'end_turn' };
  },
  async cancel() { /* nothing runs */ },
  async extMethod(method, params) {
    if (method.replace(/^_/, '') !== 'jawata/complete') { throw new RequestError(-32601, 'Method not found'); }
    const rid = params.requestId;
    const typed = params.typed;
    if (typed === 'boom') { throw new RequestError(-32601, 'Method not found'); }
    if (typed === 'words') {
      setTimeout(() => { conn.extNotification('_jawata/complete/word', { requestId: rid, index: 0, word: 'e', last: false }); }, 50);
    }
    if (typed === 'bare') {
      setTimeout(() => { conn.extNotification('jawata/complete/word', { requestId: rid, index: 0, word: 'e', last: false }); }, 50);
    }
    if (typed === 'stale') {
      await conn.extNotification('_jawata/complete/word', { requestId: rid - 1, index: 0, word: 'x', last: false });
      await conn.extNotification('_jawata/complete/word', { requestId: rid, index: 0, word: 'y', last: false });
    }
    if (typed === 'correct') {
      setTimeout(() => { conn.extNotification('_jawata/complete/correction', { requestId: rid, from: 'teh', to: 'the' }); }, 50);
    }
    if (typed === 'staleCorrect') {
      await conn.extNotification('_jawata/complete/correction', { requestId: rid - 1, from: 'teh', to: 'the' });
    }
    if (typed === 'badtypes') {
      await conn.extNotification('_jawata/complete/word', { requestId: '1', word: 'z', last: 'no' });
    }
    if (typed === 'phrase') { return { candidates: [], requestId: rid, done: true, phrase: ' a b' }; }
    if (typed === 'phrasenodone') { return { candidates: [], requestId: rid, phrase: ' a b' }; }
    if (typed === 'late') {
      setTimeout(() => { conn.extNotification('_jawata/complete/word', { requestId: rid, index: 0, word: 'late', last: false }); }, 50);
      return { candidates: [], requestId: rid, done: true, phrase: ' a b' };
    }
    if (typed === 'wordsphrase') {
      await conn.extNotification('_jawata/complete/word', { requestId: rid, index: 0, word: 'e', last: false });
      return { candidates: [], requestId: rid, done: true, phrase: ' a b' };
    }
    return { candidates: [], requestId: rid, done: true };
  },
}), ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
`;
const folder = mkdtempSync(join(tmpdir(), 'phrase-words-'));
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

/** The phrase messages the page was told, in order. */
const phrases = (c) => c.port.toView.filter(m => m.type.startsWith('phrase'));
/** Polls the page's messages until the predicate holds, or 2000 ms have passed; answers whether it held. */
async function waitFor(c, predicate, ms = 2000) {
  const started = Date.now();
  while (Date.now() - started < ms) {
    if (predicate()) { return true; }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return predicate();
}

/** The engine's grey-text requests the chat sent. */
const asked = (c) => c.host.traffic.filter(t => t.direction === 'send' && t.message.method === '_jawata/complete').map(t => t.message.params);

test('(a) completePhrase sends one request with before, typed, requestId 1 and no prefix; the page hears phraseStart first; a second request is numbered 2', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    const first = asked(c);
    assert.equal(first.length, 1, `one request expected, got ${first.length}`);
    assert.equal(first[0].before, 'fix th');
    assert.equal(first[0].typed, 'fix th');
    assert.equal(first[0].requestId, 1);
    assert.equal('prefix' in first[0], false, 'no prefix');
    assert.deepEqual(phrases(c)[0], { type: 'phraseStart', requestId: 1, typed: 'fix th' });
    await c.port.deliver({ type: 'completePhrase', typed: 'fix the' });
    assert.equal(asked(c)[1].requestId, 2);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(b) the request carries the context of the conversation: his last message and the agent answer; with no message yet it carries no context', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completePhrase', typed: 'hello' });
    assert.equal('context' in asked(c)[0], false, 'no context before any message');
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'sendPrompt', text: 'hello there' });
    await c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    assert.deepEqual(asked(c)[1].context, { user: 'hello there', agent: 'Hi, how can I help?' });
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(c) a word notification of the newest request reaches the page as one phraseWord with its four fields; the name without its underscore gives the same', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completePhrase', typed: 'words' });
    await waitFor(c, () => phrases(c).some(m => m.type === 'phraseWord'));
    const words = phrases(c).filter(m => m.type === 'phraseWord');
    assert.equal(words.length, 1, `one phraseWord expected, got ${JSON.stringify(phrases(c))}`);
    assert.deepEqual(words[0], { type: 'phraseWord', requestId: 1, index: 0, word: 'e', last: false });
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'completePhrase', typed: 'bare' });
    await waitFor(c, () => phrases(c).some(m => m.type === 'phraseWord'));
    const bare = phrases(c).filter(m => m.type === 'phraseWord');
    assert.deepEqual(bare, [{ type: 'phraseWord', requestId: 2, index: 0, word: 'e', last: false }]);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(d) after a second request, a word notification of the first request is not passed on and one of the second is', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completePhrase', typed: 'plain' });
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'completePhrase', typed: 'stale' });
    const words = phrases(c).filter(m => m.type === 'phraseWord');
    // The notifications the stand-in sent are handled as the SDK reads them, which can be after the request has resolved: wait for them.
    await waitFor(c, () => phrases(c).some(m => m.type === 'phraseWord'));
    assert.deepEqual(phrases(c).filter(m => m.type === 'phraseWord'), [{ type: 'phraseWord', requestId: 2, index: 0, word: 'y', last: false }]);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(e) a correction of the newest request is passed on as one phraseCorrection; one of an older request is not', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completePhrase', typed: 'correct' });
    await waitFor(c, () => phrases(c).some(m => m.type === 'phraseCorrection'));
    const corrections = phrases(c).filter(m => m.type === 'phraseCorrection');
    assert.deepEqual(corrections, [{ type: 'phraseCorrection', requestId: 1, from: 'teh', to: 'the' }]);
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'completePhrase', typed: 'staleCorrect' });
    assert.equal(phrases(c).filter(m => m.type === 'phraseCorrection').length, 0, 'the older request correction is dropped');
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(f) a notification with fields of the wrong types passes nothing to the page and throws nothing', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completePhrase', typed: 'badtypes' });
    assert.deepEqual(phrases(c).filter(m => m.type !== 'phraseStart'), []);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(g1) a reply with done true draws nothing: no phraseWord of its phrase, and a word that comes after the reply is still passed on alone', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completePhrase', typed: 'phrase' });
    assert.deepEqual(phrases(c).filter(m => m.type === 'phraseWord'), [], 'a reply with done draws no phrase');
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'completePhrase', typed: 'late' });
    await waitFor(c, () => phrases(c).some(m => m.type === 'phraseWord'));
    assert.deepEqual(phrases(c).filter(m => m.type === 'phraseWord'), [{ type: 'phraseWord', requestId: 2, index: 0, word: 'late', last: false }]);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(g2) a reply without done gives one phraseWord of the whole phrase', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completePhrase', typed: 'phrasenodone' });
    assert.deepEqual(phrases(c).filter(m => m.type === 'phraseWord'), [{ type: 'phraseWord', requestId: 1, index: 0, word: ' a b', last: true }]);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(h) with no active session completePhrase posts nothing and sends no request', async () => {
  const children = [];
  const c = chatWith(standInEngine(children));
  try {
    await c.port.deliver({ type: 'completePhrase', typed: 'x' });
    assert.deepEqual(c.port.toView.map(m => m.type), [], 'the page is told nothing');
    assert.deepEqual(asked(c), [], 'no request was sent');
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(i) when the request fails the page is told only phraseStart, and nothing is thrown', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.port.deliver({ type: 'completePhrase', typed: 'boom' });
    assert.deepEqual(c.port.toView.map(m => m.type), ['phraseStart']);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(i) completePhrase with stream false sends before, typed, requestId 7 and stream false; the whole phrase comes back in the answer', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    const answer = await c.sessions.completePhrase(c.sessions.getActiveSessionId(), { typed: 'fix th', requestId: 7, stream: false });
    const sent = asked(c);
    assert.equal(sent.length, 1, `one request expected, got ${sent.length}`);
    assert.equal(sent[0].before, 'fix th');
    assert.equal(sent[0].typed, 'fix th');
    assert.equal(sent[0].requestId, 7);
    assert.equal(sent[0].stream, false);
    assert.equal(answer.done, true);
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});

test('(j) completePhrase without a stream field sends no stream key at all', async () => {
  const children = [];
  const c = await connectedChat(children);
  try {
    await c.sessions.completePhrase(c.sessions.getActiveSessionId(), { typed: 'fix th', requestId: 8 });
    const sent = asked(c);
    assert.equal(sent.length, 1, `one request expected, got ${sent.length}`);
    assert.equal('stream' in sent[0], false, 'no stream key');
  } finally { c.dispose(); children.forEach(ch => ch.kill()); }
});
