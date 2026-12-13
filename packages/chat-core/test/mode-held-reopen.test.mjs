// His ruling, signed D3 (sprint 28i R1.1 D23): the Team/Single mode holds until he changes it. A window that comes back after a restart
// reopens its remembered conversation; that conversation is put on the kept mode too, the same as a new one is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, RequestError, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith, RecordingPort } from '../dist/test-support.js';
import { modeOf } from '../dist/mode.js';

const BRAINS = ['claude-code|opus', 'claude-code|sonnet', 'cursor|grok'];

/** The engine's Team/Single option as the engine reports it. */
const modeRow = (value) => ({
  id: 'mode', name: 'Mode', type: 'select', currentValue: value,
  options: [{ value: 'team', name: 'Team' }, { value: 'single', name: 'Single' }],
});

/** The principal's brain as the engine reports it (the option the window puts on the remembered agent). */
const brainRow = (value) => ({
  id: 'principal-brain', name: 'Brain of the principal', category: 'model', type: 'select', currentValue: value,
  options: BRAINS.map(v => ({ value: v, name: v })),
});

/**
 * An engine whose sessions report `start` as their mode and `brain` as their principal's brain, both when loaded and when new. It takes
 * a pick of `mode` (refused for anything but team or single, and for team when `refuseMode`) and of `principal-brain`. `loadFails` makes a
 * load throw. `log` keeps what it was asked, in order.
 */
function engine({ start = 'single', brain = 'cursor|grok', loadFails = false, refuseMode = false } = {}) {
  const log = [];
  let mode = start;
  let brainValue = brain;
  let count = 0;
  const shown = () => [modeRow(mode), brainRow(brainValue)];
  const run = (input, output) => {
    new AgentSideConnection((conn) => ({
      async initialize() {
        return { protocolVersion: 1, agentCapabilities: { loadSession: true }, agentInfo: { name: 'fake', version: '1' } };
      },
      async newSession() {
        log.push('new');
        return { sessionId: `s${++count}`, configOptions: shown() };
      },
      async loadSession({ sessionId }) {
        log.push(`load ${sessionId}`);
        if (loadFails) { throw new RequestError(-32602, `No recorded session:\n${sessionId}`); }
        return { configOptions: shown() };
      },
      async setSessionConfigOption({ configId, value }) {
        if (configId === 'mode') {
          if (value !== 'team' && value !== 'single') {
            throw new RequestError(-32602, `A mode the engine offers, not: ${value}`);
          }
          if (refuseMode && value === 'team') {
            throw new RequestError(-32602, 'the engine refuses Team');
          }
          log.push(`mode ${value}`);
          mode = value;
        } else {
          log.push(`brain ${value}`);
          brainValue = value;
        }
        return { configOptions: shown() };
      },
      async prompt() { return { stopReason: 'end_turn' }; },
      async cancel() { /* nothing runs */ },
    }), ndJsonStream(output, input));
  };
  return { run, log };
}

/** What a host keeps for the choice of mode. */
function modeStore(value) {
  const store = { value, saves: [], load: () => store.value, save: (mode) => { store.saves.push(mode); store.value = mode; } };
  return store;
}

/** What a host keeps for one window: its remembered conversation. */
function windowMemory(value) {
  const memory = { value, load: () => memory.value, save: (next) => { memory.value = next; } };
  return memory;
}

const tick = () => new Promise(r => setTimeout(r, 40));
const modeLines = (e) => e.log.filter(line => line.startsWith('mode '));
const errorsIn = (c) => c.chat.snapshot().entries.filter(e => e.kind === 'error').map(e => e.message);

/** A window with `old` remembered, reconnecting after a restart with `kept` as the chosen mode. */
async function reopenWith({ e, kept, memory = windowMemory({ sessionId: 'old' }) }) {
  const store = modeStore(kept);
  const c = chatWith(e.run, new RecordingPort(), { lastConversation: memory, chosenMode: store });
  await c.chat.flow.connect();
  return { c, store };
}

test('a remembered conversation reopened with Team kept, on a session that reports Single, is put on Team once', async () => {
  const e = engine({ start: 'single' });
  const { c } = await reopenWith({ e, kept: 'team' });
  try {
    await tick();
    assert.deepEqual(e.log.slice(0, 2), ['load old', 'mode team'], e.log.join(' | '));
    assert.deepEqual(modeLines(e), ['mode team']);
    assert.equal(modeOf(c.sessions.getActiveSession())?.team, true);
  } finally { c.dispose(); }
});

test('a remembered conversation reopened with Single kept, on a session that reports Single: no mode line is sent', async () => {
  const e = engine({ start: 'single' });
  const { c } = await reopenWith({ e, kept: 'single' });
  try {
    await tick();
    assert.equal(c.sessions.getActiveSessionId(), 'old');
    assert.deepEqual(modeLines(e), []);
  } finally { c.dispose(); }
});

test('a remembered conversation reopened with Team kept, on a session that already reports Team: no mode line is sent', async () => {
  const e = engine({ start: 'team' });
  const { c } = await reopenWith({ e, kept: 'team' });
  try {
    await tick();
    assert.equal(c.sessions.getActiveSessionId(), 'old');
    assert.deepEqual(modeLines(e), []);
  } finally { c.dispose(); }
});

test('a remembered conversation reopened with nothing kept: no mode line is sent', async () => {
  const e = engine({ start: 'single' });
  const { c } = await reopenWith({ e, kept: undefined });
  try {
    await tick();
    assert.equal(c.sessions.getActiveSessionId(), 'old');
    assert.deepEqual(modeLines(e), []);
  } finally { c.dispose(); }
});

test('a remembered conversation with its agent, reopened with Team kept: the agent is put on, then the mode, in that order', async () => {
  const e = engine({ start: 'single', brain: 'cursor|grok' });
  const memory = windowMemory({ sessionId: 'old', agent: 'claude-code|opus' });
  const { c } = await reopenWith({ e, kept: 'team', memory });
  try {
    await tick();
    assert.deepEqual(e.log, ['load old', 'brain claude-code|opus', 'mode team'], e.log.join(' | '));
    assert.equal(modeOf(c.sessions.getActiveSession())?.team, true);
  } finally { c.dispose(); }
});

test('a reopen whose mode pick the engine refuses still shows the reopened conversation, with no error entry in the chat', async () => {
  const e = engine({ start: 'single', refuseMode: true });
  const { c } = await reopenWith({ e, kept: 'team' });
  try {
    await tick();
    assert.equal(c.sessions.getActiveSessionId(), 'old');
    assert.deepEqual(errorsIn(c), []);
  } finally { c.dispose(); }
});

test('a reopen that fails with Team kept starts a new session and puts it on Team once', async () => {
  // a guard: this path is already covered by the flow's connect-with-mode, so it passes on today's code
  const e = engine({ start: 'single', loadFails: true });
  const { c } = await reopenWith({ e, kept: 'team' });
  try {
    await tick();
    assert.equal(c.sessions.getActiveSessionId(), 's1');
    assert.deepEqual(modeLines(e), ['mode team']);
  } finally { c.dispose(); }
});

test('the second connect after a reopen sends no second mode line', async () => {
  const e = engine({ start: 'single' });
  const { c } = await reopenWith({ e, kept: 'team' });
  try {
    await tick();
    await c.chat.flow.connect();
    await tick();
    assert.deepEqual(modeLines(e), ['mode team']);
  } finally { c.dispose(); }
});
