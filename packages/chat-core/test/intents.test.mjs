// Every intent the page can send is delivered through the port to the core, on the in-memory host, and its effect is asserted
// on the stream the page is told or on what the agent was sent. A member of the intent union that no test delivers fails the last test.
import { test } from 'node:test';
import { VIEW_CONTRACT_VERSION } from '../dist/view.js';
import assert from 'node:assert/strict';
import { READY_INTENT, VIEW_INTENT_TYPES, isViewIntent } from '../dist/index.js';
import { chatOn } from './play.mjs';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';

/** Runs one prompt in which the agent streams a thought, a message and a hire card; two panels beside the chat record what they are told. */
async function panelsHearing(attach) {
  const c = chatWith((input, output) => {
    const conn = new AgentSideConnection(() => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'one', version: '1' } }; },
      async newSession() { return { sessionId: 's1' }; },
      async prompt({ sessionId }) {
        await conn.sessionUpdate({ sessionId, update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking' } } });
        await conn.sessionUpdate({ sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'words' } } });
        await conn.sessionUpdate({ sessionId, update: { sessionId, sessionUpdate: 'tool_call', toolCallId: 't1', title: 'hire', status: 'pending',
          _meta: { 'jawata/hire': { planId: 'P1', seat: 'developer', brain: 'b', model: 'm', state: 'running', elapsedMs: 1, tokens: 0 } } } });
        return { stopReason: 'end_turn' };
      },
      async cancel() { /* not used */ },
    }), ndJsonStream(output, input));
  });
  const agents = [];
  const all = [];
  const noop = () => ({ dispose() {} });
  try {
    await c.sessions.connectToAgent('agent');
    attach(c.chat, { post: m => agents.push(m), onMessage: noop, onDispose: noop }, { post: m => all.push(m), onMessage: noop, onDispose: noop });
    await c.chat.sendPrompt('go');
    await new Promise(r => setTimeout(r, 100));
    return { agents, all };
  } finally { c.dispose(); }
}

const delivered = new Set();

/** A chat whose agent plays the named session; deliveries through its port are counted. */
function opened(name) {
  const c = chatOn(name);
  const deliver = c.port.deliver.bind(c.port);
  c.port.deliver = async (intent) => { if (isViewIntent(intent)) { delivered.add(intent.type); } await deliver(intent); };
  return c;
}

/** The same, connected to its agent. */
async function connected(name) {
  const c = opened(name);
  await c.sessions.connectToAgent('agent');
  c.port.toView.length = 0;
  c.sent = (method) => c.host.traffic.filter(t => t.direction === 'send' && t.message.method === method).map(t => t.message.params);
  return c;
}
const types = (port) => port.toView.map(m => m.type);

test('ready: the page is told the state, and then the snapshot of the conversation it has missed', async () => {
  const c = await connected('R1');
  try {
    await c.port.deliver(READY_INTENT);
    assert.deepEqual(types(c.port), ['state', 'snapshot'], 'a first page is given the state, and the snapshot of an empty conversation');
    assert.equal(c.port.toView[0].contractVersion, VIEW_CONTRACT_VERSION);
    assert.equal(c.port.toView[0].session.agentName, 'Claude Agent');
    await c.port.deliver({ type: 'sendPrompt', text: 'hello' });
    c.port.toView.length = 0;
    await c.port.deliver(READY_INTENT);
    assert.deepEqual(types(c.port), ['state', 'snapshot'], 'a page that comes later is caught up');
    const caught = c.port.toView[1].state;
    assert.equal(caught.entries[0].kind, 'user');
    assert.equal(caught.entries[0].text, 'hello');
    assert.equal(caught.entries[1].kind, 'turn');
    assert.ok(caught.entries[1].turn.parts.some(p => p.kind === 'text' && p.text.length > 0));
    assert.equal(caught.processing, false);
  } finally { c.dispose(); }
});

test('sendPrompt: the turn is begun, run on the agent and ended, and the prompt reaches the agent', async () => {
  const c = await connected('R1');
  try {
    await c.port.deliver({ type: 'sendPrompt', text: 'hello there' });
    assert.deepEqual(c.port.toView[0], { type: 'inputHistory', entries: ['hello there'] }, 'what the person typed is kept for the input\'s arrows (D56 (g))');
    c.port.toView.shift();
    const t = types(c.port);
    assert.deepEqual(c.port.toView[0], { type: 'userPrompt', text: 'hello there', files: [] }, 'the page is told the prompt, so it can show it');
    assert.equal(t[1], 'promptStart');
    assert.equal(t.at(-1), 'promptEnd');
    assert.ok(t.includes('sessionUpdate'));
    const [prompt] = c.sent('session/prompt');
    assert.equal(prompt.prompt[0].text, 'hello there');
    assert.equal(c.chat.hasChatContent, true);
  } finally { c.dispose(); }
});

test('sendPrompt without a session: the page is told there is none', async () => {
  const c = opened('R1');
  try {
    await c.port.deliver({ type: 'sendPrompt', text: 'hello' });
    assert.deepEqual(c.port.toView.map(m => [m.type, m.message]), [['inputHistory', undefined], ['error', 'No active session. Create a session first.']]);
  } finally { c.dispose(); }
});

test('the prompt command and the page\'s own send are the same intent: the same stream, but for the input history only what was typed in the page joins', async () => {
  const viaPage = await connected('R1');
  const viaCommand = await connected('R1');
  try {
    await viaPage.port.deliver({ type: 'sendPrompt', text: 'same' });
    await viaCommand.chat.sendPrompt('same');
    assert.deepEqual(viaPage.port.toView.filter(m => m.type === 'inputHistory'), [{ type: 'inputHistory', entries: ['same'] }]);
    assert.deepEqual(viaCommand.port.toView.filter(m => m.type === 'inputHistory'), [], 'a prompt a command sends was not typed by the person (D56 (g))');
    const strip = (port) => JSON.stringify(port.toView.filter(m => m.type !== 'inputHistory'), (k, v) => (k === 'sessionId' || k === 'messageId' ? undefined : v));
    assert.equal(strip(viaCommand.port), strip(viaPage.port));
    assert.deepEqual(viaCommand.port.toView[0], { type: 'userPrompt', text: 'same', files: [] }, 'a prompt sent by the command is shown too');
    assert.equal(viaCommand.chat.hasChatContent, true);
  } finally { viaPage.dispose(); viaCommand.dispose(); }
});

test('cancelTurn: the agent is told to cancel the session', async () => {
  const c = await connected('R1');
  try {
    await c.port.deliver({ type: 'cancelTurn' });
    await new Promise(r => setTimeout(r, 50));
    assert.deepEqual(c.sent('session/cancel').map(p => p.sessionId), [c.sessions.getActiveSessionId()]);
  } finally { c.dispose(); }
});

test('setMode: the agent is asked to set the mode option', async () => {
  // R1 holds a session whose option of the category mode is Claude's permission mode; the real R5 is the engine's own session, whose
  // Team / Single option has no category, so it is not the option this intent (the agent's mode) sets
  const c = await connected('R1');
  try {
    await c.port.deliver({ type: 'setMode', modeId: 'plan' });
    assert.deepEqual(c.sent('session/set_config_option').map(p => [p.configId, p.value]), [['mode', 'plan']]);
  } finally { c.dispose(); }
});

test('setModel: the agent is asked to set the model option', async () => {
  const c = await connected('R5');
  try {
    await c.port.deliver({ type: 'setModel', modelId: 'opus' });
    assert.deepEqual(c.sent('session/set_config_option').map(p => [p.configId, p.value]), [['principal-brain', 'opus']]);
  } finally { c.dispose(); }
});

test('setConfigOption: the agent is asked, and the page is told the options it answered with', async () => {
  const c = await connected('R5');
  try {
    await c.port.deliver({ type: 'setConfigOption', configId: 'effort', value: 'low' });
    assert.deepEqual(c.sent('session/set_config_option').map(p => [p.configId, p.value]), [['effort', 'low']]);
    const update = c.port.toView.find(m => m.type === 'configOptionsUpdate');
    assert.ok(update && Array.isArray(update.configOptions) && update.configOptions.length > 0);
  } finally { c.dispose(); }
});

test('setConfigOption refused by the agent: the page is told, and given the options as they were', async () => {
  const c = await connected('R1'); // R1 records no set_config_option: the agent has nothing to answer with
  try {
    await c.port.deliver({ type: 'setConfigOption', configId: 'effort', value: 'low' });
    const t = types(c.port);
    assert.ok(t.includes('error') && t.at(-1) === 'configOptionsUpdate', t.join(','));
  } finally { c.dispose(); }
});

test('connectAgent: the core connects and opens the session; configureAgent: the host is asked, by name', async () => {
  const c = opened('R1');
  try {
    await c.port.deliver({ type: 'connectAgent' });
    assert.ok(c.sessions.getActiveSessionId(), 'a session is open');
    assert.deepEqual(c.host.asked, [], 'connecting is not something the host decides');
    await c.port.deliver({ type: 'configureAgent' });
    assert.deepEqual(c.host.asked, ['configureAgent']);
  } finally { c.dispose(); }
});

test('sendNow: with nothing queued and no turn running it does nothing (queue and steer are in queue.test.mjs)', async () => {
  const c = await connected('R1');
  try {
    await c.port.deliver({ type: 'sendNow' });
    assert.deepEqual(c.port.toView, []);
    assert.deepEqual(c.sent('session/cancel'), []);
    assert.deepEqual(c.sent('session/prompt'), []);
  } finally { c.dispose(); }
});

test('dropQueued: with nothing waiting it does nothing (taking a waiting prompt out is in queue-drop.test.mjs)', async () => {
  const c = await connected('R1');
  try {
    await c.port.deliver({ type: 'dropQueued', id: 1 });
    assert.deepEqual(c.port.toView, []);
    assert.deepEqual(c.sent('session/cancel'), []);
    assert.deepEqual(c.sent('session/prompt'), []);
    assert.equal(isViewIntent({ type: 'dropQueued' }), false, 'without the number it is no intent');
    assert.equal(isViewIntent({ type: 'dropQueued', id: '1' }), false, 'the number is a number');
  } finally { c.dispose(); }
});

test('disconnectAgent: the core ends the agent and the session, and tells the person; with none connected it says so', async () => {
  const c = await connected('R1');
  try {
    await c.port.deliver({ type: 'disconnectAgent' });
    assert.equal(c.sessions.getActiveSessionId(), null);
    assert.equal(c.host.agents.alive, 0);
    await c.port.deliver({ type: 'disconnectAgent' });
    assert.deepEqual(c.host.notifier.told, ['info: Disconnected from the agent.', 'info: No agent is connected.']);
    assert.deepEqual(c.host.asked, []);
  } finally { c.dispose(); }
});

test('stopHire and openTranscript: the agent is asked by the contract\'s extension requests, with the plan', async () => {
  const c = await connected('R4');
  try {
    await c.port.deliver({ type: 'stopHire', planId: 'p-1' });
    await c.port.deliver({ type: 'openTranscript', planId: 'p-1' });
    assert.deepEqual(c.sent('_jawata/hire/stop'), [{ planId: 'p-1' }]);
    assert.deepEqual(c.sent('_jawata/hire/transcript'), [{ planId: 'p-1' }]);
    await c.port.deliver({ type: 'stopHire' });
    assert.equal(c.sent('_jawata/hire/stop').length, 1, 'a stop with no plan is not an intent');
  } finally { c.dispose(); }
});

test('stopAll: the agent is asked to stop every agent of the active session, and the person is told who was stopped', async () => {
  const c = await connected('R4');
  try {
    const sessionId = c.sessions.getActiveSessionId();
    await c.port.deliver({ type: 'stopAll' });
    assert.deepEqual(c.sent('_jawata/hire/stopAll'), [{ sessionId }]);
  } finally { c.dispose(); }
});

test('answerPermission: an answer that names no proposal changes nothing and is logged (proposals.test.mjs has the ones that do)', async () => {
  const c = opened('R1');
  try {
    await c.port.deliver({ type: 'answerPermission', requestId: 'proposal-1', optionId: 'allow-once' });
    assert.deepEqual(c.port.toView, []);
    assert.ok(c.host.logged.some(l => /names nothing that waits/.test(l)));
    await c.port.deliver({ type: 'answerPermission', requestId: 'proposal-1' });
    assert.equal(c.host.logged.filter(l => /not an intent/.test(l)).length, 1, 'an answer with no choice is not an intent');
  } finally { c.dispose(); }
});

test('listSessions and openSession: the agent is asked for its sessions, and a session it lists is opened (history.test.mjs follows it through)', async () => {
  const c = opened('R6');
  try {
    await c.port.deliver({ type: 'listSessions' });
    await c.port.deliver({ type: 'listSessions', cursor: 7 });
    assert.equal(c.host.logged.filter(l => /not an intent/.test(l)).length, 1, 'a cursor that is not a string is not an intent');
    await c.port.deliver({ type: 'openSession', sessionId: c.chat.snapshot().history.sessions[0].sessionId });
    assert.ok(c.sessions.getActiveSessionId());
  } finally { c.dispose(); }
});

test('keepDraft: the core keeps what is typed and tells the page; a draft that is not words is not an intent', async () => {
  const c = opened('R1');
  try {
    await c.port.deliver({ type: 'keepDraft', text: 'half a thought' });
    assert.deepEqual(c.port.toView, [{ type: 'draft', text: 'half a thought' }]);
    assert.equal(c.chat.snapshot().draft, 'half a thought');
    await c.port.deliver({ type: 'keepDraft', text: 5 });
    assert.equal(c.chat.snapshot().draft, 'half a thought');
  } finally { c.dispose(); }
});

test('detachFile: an attached file is taken back out of the state, and only that one', async () => {
  const c = opened('R1');
  try {
    c.chat.attachFile('/w/a.txt');
    c.chat.attachFile('/w/b.txt');
    await c.port.deliver({ type: 'detachFile', path: '/w/a.txt' });
    assert.deepEqual(c.port.toView.map(m => m.type), ['file-attached', 'file-attached', 'file-detached']);
    assert.deepEqual(c.chat.snapshot().attachments.map(a => a.path), ['/w/b.txt']);
    await c.port.deliver({ type: 'detachFile' });
    assert.equal(c.chat.snapshot().attachments.length, 1, 'a detach with no path is not an intent');
  } finally { c.dispose(); }
});

test('a message that is not an intent is ignored and logged: a page cannot ask the host for a command by id', async () => {
  const c = opened('R1');
  try {
    await c.port.deliver({ type: 'executeCommand', command: 'workbench.action.openSettings' });
    await c.port.deliver({ type: 'renderMarkdown', items: [] }); // the round trip is gone: the view renders markdown itself
    await c.port.deliver({ nonsense: true });
    // an intent with its payload missing or of the wrong kind is not an intent either: it never reaches the agent
    await c.port.deliver({ type: 'sendPrompt' });
    await c.port.deliver({ type: 'sendPrompt', text: 42 });
    await c.port.deliver({ type: 'setConfigOption', configId: 'effort' });
    await c.port.deliver(null);
    assert.deepEqual(c.port.toView, []);
    assert.deepEqual(c.host.asked, []);
    assert.equal(c.host.logged.filter(l => /not an intent/.test(l)).length, 7);
  } finally { c.dispose(); }
});

test('pageFailed: the core writes down what the page could not draw past (ledger 28i-C13-10)', async () => {
  const c = await connected('R1');
  try {
    assert.ok(isViewIntent({ type: 'pageFailed', message: 'x' }) && !isViewIntent({ type: 'pageFailed' }));
    await c.port.deliver({ type: 'pageFailed', message: 'Cannot read properties of undefined' });
    assert.ok(c.host.logged.some(l => /^ERROR ChatController: the page stopped drawing the chat .*Cannot read properties of undefined/.test(l)), c.host.logged.join('\n'));
  } finally { c.dispose(); }
});


test('askSide and closeSide: a side question goes to a second session and is answered in the side thread; closing forgets the thread', async () => {
  const c = await connected('R13');
  try {
    await c.port.deliver({ type: 'sendPrompt', text: 'first' });
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'askSide', text: 'a side question' });
    // the first turn's recorded trailing lines (its title) may still be playing; they are the main thread's and are not looked at here
    assert.deepEqual(types(c.port).filter(t => t.startsWith('side')), ['sideAsked', 'sideUpdate', 'sideEnd']);
    assert.equal(c.sent('session/new').length, 2);
    assert.deepEqual(c.sent('session/new')[1]._meta, { 'jawata/side': true });
    assert.deepEqual(c.sent('session/prompt').map(p => p.prompt[0].text).slice(-1), ['a side question']);
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'closeSide' });
    assert.deepEqual(types(c.port).filter(t => t.startsWith('side')), ['sideClosed']);
  } finally { c.dispose(); }
});

test('listBrains and chooseBrain: the agent is asked for its brains and for a change, and the page is told the answers', async () => {
  const c = await connected('R12');
  try {
    await c.port.deliver({ type: 'sendPrompt', text: 'first' });
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'listBrains' });
    await c.port.deliver({ type: 'chooseBrain', planId: 'p-pm', brain: 'codex', model: 'gpt-5' });
    assert.deepEqual(types(c.port).filter(t => t === 'brainList' || t === 'hireChanged'), ['brainList', 'hireChanged']);
    assert.deepEqual(c.sent('_jawata/hire/brain'), [{ planId: 'p-pm', brain: 'codex', model: 'gpt-5' }]);
  } finally { c.dispose(); }
});

test('28h-bugfixes H11 (B): chooseConsultBrain asks the agent for the consultant seat\'s agent and model, and the page is told the choice', async () => {
  const c = await connected('R12');
  try {
    await c.port.deliver({ type: 'sendPrompt', text: 'first' });
    c.port.toView.length = 0;
    await c.port.deliver({ type: 'chooseConsultBrain', brain: 'codex', model: 'gpt-5' });
    assert.deepEqual(c.sent('_jawata/hire/brain'), [{ seat: 'consultant', brain: 'codex', model: 'gpt-5' }], 'THE CLAIM: the pick was not asked for the consultant seat');
    const told = c.port.toView.filter(m => m.type === 'seatChoice');
    assert.equal(told.length, 1, 'the page was not told the choice');
    assert.equal(told[0].seat, 'consultant');
  } finally { c.dispose(); }
});

test('openSide shows the panel; text it carries is the side question', async () => {
  const c = await connected('R13');
  try {
    await c.port.deliver({ type: 'openSide' });
    assert.deepEqual(c.host.asked, ['showSide']);
    assert.equal(c.sent('session/prompt').length, 0, 'nothing is asked without text');
    await c.port.deliver({ type: 'openSide', text: 'a question' });
    assert.equal(c.sent('session/prompt').at(-1).prompt[0].text, 'a question');
  } finally { c.dispose(); }
});

test('closing the side discussion closes its panel', async () => {
  const c = await connected('R13');
  try {
    await c.port.deliver({ type: 'closeSide' });
    assert.deepEqual(c.host.asked, ['hideSide']);
  } finally { c.dispose(); }
});

test('chooseFiles attaches what was picked; a picture goes with the prompt as the picture and not as a path', async () => {
  const c = await connected('R1');
  try {
    c.host.actions.chooseFiles = async () => [{ path: '/w/notes.txt' }, { path: '/w/shot.png', image: { mimeType: 'image/png', data: 'AAA' } }];
    await c.port.deliver({ type: 'chooseFiles' });
    await c.port.deliver({ type: 'attachPasted', name: 'screenshot.png', mimeType: 'image/png', data: 'BBB' });
    const attached = c.port.toView.filter(m => m.type === 'file-attached');
    assert.deepEqual(attached.map(m => m.name), ['notes.txt', 'shot.png', 'screenshot.png']);
    await c.port.deliver({ type: 'sendPrompt', text: 'look', files: attached.map(m => m.path) });
    const blocks = c.sent('session/prompt').at(-1).prompt;
    assert.deepEqual(blocks.map(b => b.type), ['text', 'resource_link', 'image', 'image']);
    assert.deepEqual(blocks.filter(b => b.type === 'image').map(b => b.data), ['AAA', 'BBB']);
    assert.deepEqual(c.port.toView.find(m => m.type === 'userPrompt').files, ['notes.txt', 'shot.png', 'screenshot.png'], 'the thread names a pasted picture, not its key');
  } finally { c.dispose(); }
});

test('a panel beside the chat is told what the chat is told, and what it asks is handled', async () => {
  const c = await connected('R1');
  try {
    const told = [];
    let hear;
    c.chat.attachPanel({ post: m => told.push(m), onMessage: h => { hear = h; return { dispose() {} }; }, onDispose: () => ({ dispose() {} }) });
    await hear(READY_INTENT);
    assert.deepEqual(told.map(m => m.type), ['snapshot'], 'a panel is given what it has missed');
    told.length = 0;
    await c.port.deliver({ type: 'sendPrompt', text: 'hello' });
    assert.ok(told.some(m => m.type === 'userPrompt'), 'a panel hears the conversation');
    await hear({ type: 'keepDraft', text: 'x' });
    assert.ok(c.port.toView.some(m => m.type === 'draft'), 'what a panel asks is handled like the page\'s');
  } finally { c.dispose(); }
});

test('a panel attached as agents is not told the streamed words, while a panel attached as all is told them', async () => {
  const { agents, all } = await panelsHearing((chat, a, b) => { chat.attachPanel(a, 'agents'); chat.attachPanel(b); });
  const words = m => m.type === 'sideUpdate' || (m.type === 'sessionUpdate' && ['agent_message_chunk', 'agent_thought_chunk'].includes(m.update.sessionUpdate));
  assert.ok(all.some(words), 'the all panel is told the streamed words');
  assert.ok(all.filter(words).length >= 2, 'the all panel is told both the thought and the message');
  assert.equal(agents.filter(words).length, 0, 'the agents panel is not told a streamed word');
});

test('a panel attached as agents is still told the prompt, the hire card and the turn boundaries', async () => {
  const { agents } = await panelsHearing((chat, a) => { chat.attachPanel(a, 'agents'); });
  assert.ok(agents.some(m => m.type === 'userPrompt'), 'the user prompt reaches the agents panel');
  assert.ok(agents.some(m => m.type === 'promptStart'), 'the turn start reaches the agents panel');
  assert.ok(agents.some(m => m.type === 'sessionUpdate' && m.update.sessionUpdate === 'tool_call' && m.update._meta?.['jawata/hire']), 'the hire card reaches the agents panel');
  assert.ok(agents.some(m => m.type === 'promptEnd'), 'the turn end reaches the agents panel');
});

test('newConversation: the session is ended, the chat is cleared and the agent is asked for a new session, from the page and with no messages to lose', async () => {
  const c = await connected('R1');
  try {
    assert.equal(c.sent('session/new').length, 1);
    await c.port.deliver({ type: 'newConversation' });
    assert.ok(c.port.toView.some(m => m.type === 'clearChat'), c.port.toView.map(m => m.type).join(','));
    assert.equal(c.sent('session/new').length, 2, 'a new session was asked for');
    assert.ok(c.sessions.getActiveSessionId(), 'and a session is open');
  } finally { c.dispose(); }
});

test('sendBack: with no consult open, nothing is asked of the agent and nothing is sent to the conversation', async () => {
  const c = await connected('R1');
  try {
    await c.port.deliver({ type: 'sendBack' });
    assert.deepEqual(c.sent('session/new'), [c.sent('session/new')[0]], 'no consult session was opened');
    assert.deepEqual(c.sent('session/prompt'), []);
  } finally { c.dispose(); }
});

test('askOlder: with no older page to ask for, nothing is asked of the agent and nothing is told', async () => {
  const c = await connected('R1');
  try {
    await c.port.deliver({ type: 'askOlder' });
    assert.deepEqual(c.sent('_jawata/session/older'), []);
    assert.deepEqual(c.port.toView, []);
  } finally { c.dispose(); }
});

test('completeWords: with no active session nothing is posted to the page and no completion is asked of the agent', async () => {
  const c = opened('R1');
  try {
    await c.port.deliver({ type: 'completeWords', before: 'x ' });
    assert.deepEqual(c.port.toView.map(m => m.type), [], 'the page is told nothing');
    const asked = c.host.traffic.filter(t => t.direction === 'send' && t.message.method === '_jawata/complete');
    assert.deepEqual(asked, [], 'no completion request was sent');
  } finally { c.dispose(); }
});

test('completePhrase: with no active session nothing is posted to the page', async () => {
  const c = opened('R1');
  try {
    await c.port.deliver({ type: 'completePhrase', typed: 'fix th' });
    assert.deepEqual(c.port.toView.map(m => m.type), [], 'the page is told nothing');
  } finally { c.dispose(); }
});

test('setCompletionSwitch: the page is told the state again, with the one switch changed and the other as it was', async () => {
  const c = await connected('R1');
  try {
    await c.port.deliver({ type: 'setCompletionSwitch', which: 'model', on: false });
    const told = c.port.toView.filter(m => m.type === 'snapshot').at(-1);
    assert.deepEqual(told?.state.completionSwitches, { list: true, model: false });
  } finally { c.dispose(); }
});

test('every intent of the union was delivered by a test above', () => {
  const missing = VIEW_INTENT_TYPES.filter(t => !delivered.has(t));
  assert.deepEqual(missing, [], `no test delivers: ${missing.join(', ')}`);
});

// The core refuses a page of another contract number, as the page refuses a core (ledger 28i-C13-8): a page released apart from the
// core (an Eclipse relay, a Theia mount) would otherwise misrender in silence.
for (const [what, ready] of [['another contract number', { type: 'ready', contractVersion: VIEW_CONTRACT_VERSION + 1 }], ['no contract number (an older page)', { type: 'ready' }]]) {
  test(`a page that says ready with ${what} is told the core's state, so it can show the mismatch, and is not served`, async () => {
    const c = await connected('R1');
    try {
      c.port.toView.length = 0;
      await c.port.deliver(ready);
      assert.deepEqual(c.port.toView.map(m => m.type), ['state'], 'the state carries the core\'s number; no snapshot follows');
      assert.equal(c.port.toView[0].contractVersion, VIEW_CONTRACT_VERSION);
      await c.port.deliver({ type: 'sendPrompt', text: 'not from this page' });
      assert.equal(c.chat.snapshot().entries.length, 0, 'what a refused page asks is not done');
      assert.ok(c.host.logged.some(l => /refused a page of contract/.test(l)), 'the log says so');
      await c.port.deliver(READY_INTENT);
      assert.ok(c.port.toView.some(m => m.type === 'snapshot'), 'a page of this number is served');
    } finally { c.dispose(); }
  });
}
