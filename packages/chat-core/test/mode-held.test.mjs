// His ruling, signed D3 (sprint 28i R1.1 D23): the Team/Single mode holds until he changes it. His last pick is kept for his next chat: a
// new conversation, or a fresh start of the chat, opens on the mode he chose. The engine's own answer never saves a choice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, RequestError, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith, RecordingPort } from '../dist/test-support.js';
import { modeOf } from '../dist/mode.js';

const tick = () => new Promise(r => setTimeout(r, 40));

/** The engine's Team/Single option as the engine reports it. */
const modeRow = (value) => ({
  id: 'mode', name: 'Mode', type: 'select', currentValue: value,
  options: [{ value: 'team', name: 'Team' }, { value: 'single', name: 'Single' }],
});

/**
 * An engine that starts every session on Single (as the recorded R11 does), takes a pick of its `mode` option and of the principal's brain,
 * refuses a mode that is neither team nor single, and can change its own mode by itself (`engineSays`). `log` keeps what it was asked.
 */
function engine({ start = 'single' } = {}) {
  const log = [];
  let mode = start;
  let count = 0;
  let connection;
  const run = (input, output) => {
    new AgentSideConnection((conn) => {
      connection = conn;
      return {
        async initialize() {
          return { protocolVersion: 1, agentCapabilities: { loadSession: true }, agentInfo: { name: 'fake', version: '1' } };
        },
        async newSession() {
          log.push('new');
          return { sessionId: `s${++count}`, configOptions: [modeRow(mode)] };
        },
        async loadSession() {
          return { configOptions: [modeRow(mode)] };
        },
        async setSessionConfigOption({ configId, value }) {
          if (configId === 'mode') {
            if (value !== 'team' && value !== 'single') {
              throw new RequestError(-32602, `A mode the engine offers, not: ${value}`);
            }
            log.push(`mode ${value}`);
            mode = value;
          } else {
            log.push(`brain ${value}`);
          }
          return { configOptions: [modeRow(mode)] };
        },
        async prompt() { return { stopReason: 'end_turn' }; },
        async cancel() { /* nothing runs */ },
      };
    }, ndJsonStream(output, input));
  };
  return {
    run,
    log,
    engineSays: (sessionId, value) => {
      mode = value;
      return connection.sessionUpdate({ sessionId, update: { sessionUpdate: 'config_option_update', configOptions: [modeRow(mode)] } });
    },
  };
}

/** What a host keeps for the choice of mode: `saves` is every value the chat asked it to keep. */
function modeStore(value) {
  const store = { value, saves: [], load: () => store.value, save: (mode) => { store.saves.push(mode); store.value = mode; } };
  return store;
}

const modeLines = (e) => e.log.filter(line => line.startsWith('mode '));

test('the person picks Team: the store keeps team once; picking Single keeps single', async () => {
  const store = modeStore(undefined);
  const c = chatWith(engine().run, new RecordingPort(), { chosenMode: store });
  try {
    await c.chat.flow.connect();
    await c.port.deliver({ type: 'setConfigOption', configId: 'mode', value: 'team' });
    await tick();
    assert.deepEqual(store.saves, ['team']);
    await c.port.deliver({ type: 'setConfigOption', configId: 'mode', value: 'single' });
    await tick();
    assert.deepEqual(store.saves, ['team', 'single']);
  } finally { c.dispose(); }
});

test('the person picks the principal\'s brain: the store keeps no mode', async () => {
  const store = modeStore(undefined);
  const c = chatWith(engine().run, new RecordingPort(), { chosenMode: store });
  try {
    await c.chat.flow.connect();
    await c.port.deliver({ type: 'setConfigOption', configId: 'principal-brain', value: 'claude-code|sonnet' });
    await tick();
    assert.deepEqual(store.saves, []);
  } finally { c.dispose(); }
});

test('a mode that is neither team nor single is not kept', async () => {
  const store = modeStore(undefined);
  const c = chatWith(engine().run, new RecordingPort(), { chosenMode: store });
  try {
    await c.chat.flow.connect();
    await c.port.deliver({ type: 'setConfigOption', configId: 'mode', value: 'auto' });
    await tick();
    assert.deepEqual(store.saves, []);
  } finally { c.dispose(); }
});

test('a new conversation opens on Team when Team is kept: the new session is put on Team once', async () => {
  const e = engine();
  const store = modeStore(undefined);
  const c = chatWith(e.run, new RecordingPort(), { chosenMode: store });
  try {
    await c.chat.flow.connect();
    store.value = 'team';
    await c.chat.flow.newConversation();
    await tick();
    assert.deepEqual(e.log, ['new', 'new', 'mode team'], e.log.join(' | '));
    assert.equal(modeOf(c.sessions.getActiveSession())?.team, true);
  } finally { c.dispose(); }
});

test('a new conversation with Single kept, on a session already on Single: nothing is sent', async () => {
  const e = engine();
  const store = modeStore('single');
  const c = chatWith(e.run, new RecordingPort(), { chosenMode: store });
  try {
    await c.chat.flow.connect();
    await c.chat.flow.newConversation();
    await tick();
    assert.deepEqual(modeLines(e), []);
    assert.deepEqual(e.log, ['new', 'new']);
  } finally { c.dispose(); }
});

test('a new conversation with nothing kept: nothing is sent', async () => {
  const e = engine();
  const c = chatWith(e.run, new RecordingPort(), { chosenMode: modeStore(undefined) });
  try {
    await c.chat.flow.connect();
    await c.chat.flow.newConversation();
    await tick();
    assert.deepEqual(modeLines(e), []);
  } finally { c.dispose(); }
});

test('a fresh start of the chat with Team kept puts the first session on Team', async () => {
  const e = engine();
  const c = chatWith(e.run, new RecordingPort(), { chosenMode: modeStore('team') });
  try {
    await c.chat.flow.connect();
    await tick();
    assert.deepEqual(modeLines(e), ['mode team']);
    assert.equal(modeOf(c.sessions.getActiveSession())?.team, true);
  } finally { c.dispose(); }
});

test('the choice a chat made is what the next chat opens on, from the same store', async () => {
  const store = modeStore(undefined);
  const first = chatWith(engine().run, new RecordingPort(), { chosenMode: store });
  try {
    await first.chat.flow.connect();
    await first.port.deliver({ type: 'setConfigOption', configId: 'mode', value: 'team' });
    await tick();
  } finally { first.dispose(); }
  const e = engine();
  const next = chatWith(e.run, new RecordingPort(), { chosenMode: store });
  try {
    await next.chat.flow.connect();
    await tick();
    assert.equal(modeOf(next.sessions.getActiveSession())?.team, true);
  } finally { next.dispose(); }
});

test('the engine\'s own answer carrying Team is not a choice: nothing is kept', async () => {
  const e = engine();
  const store = modeStore(undefined);
  const c = chatWith(e.run, new RecordingPort(), { chosenMode: store });
  try {
    await c.chat.flow.connect();
    await e.engineSays('s1', 'team');
    await tick();
    assert.deepEqual(store.saves, []);
    assert.equal(store.value, undefined);
  } finally { c.dispose(); }
});

test('with no mode store the chat works as before: a pick of Team is sent and shown', async () => {
  const e = engine();
  const c = chatWith(e.run);
  try {
    await c.chat.flow.connect();
    await c.port.deliver({ type: 'setConfigOption', configId: 'mode', value: 'team' });
    await tick();
    assert.deepEqual(modeLines(e), ['mode team']);
    assert.equal(modeOf(c.sessions.getActiveSession())?.team, true);
    assert.deepEqual(c.chat.snapshot().entries.filter(x => x.kind === 'error'), []);
  } finally { c.dispose(); }
});
