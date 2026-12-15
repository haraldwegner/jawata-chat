// The reducer is a pure function: its rules one by one, and the one property that makes a snapshot trustworthy —
// folding every message the page was told, from nothing, gives exactly the state the core hands a page that comes late.
import { test } from 'node:test';
import { VIEW_CONTRACT_VERSION } from '../dist/view.js';
import assert from 'node:assert/strict';
import { activityLine, initialViewState, reduce } from '../dist/view-state.js';
import { chatOn } from './play.mjs';
import { readFileSync } from 'node:fs';
import { sessionFile } from './play.mjs';
import { READY_INTENT } from '../dist/view.js';

const update = (u) => ({ type: 'sessionUpdate', sessionId: 's', update: u });
const chunk = (kind, text) => update({ sessionUpdate: kind, content: { type: 'text', text } });
const session = { sessionId: 's', agentName: 'A', title: null, cwd: '/w', modes: { currentModeId: 'a', availableModes: [] }, models: null, configOptions: [], availableCommands: [] };
const fold = (messages, from = initialViewState()) => messages.reduce(reduce, from);

const open = { type: 'state', contractVersion: VIEW_CONTRACT_VERSION, activeSessionId: 's', session };
const parts = (s, i = 0) => s.entries[i].turn.parts.map(p => p.kind === 'tool' ? `tool:${p.tool.toolCallId}` : `${p.kind}:${p.text}`);

test('it does not change the state it is given', () => {
  const before = fold([open, { type: 'userPrompt', text: 'q' }, chunk('agent_message_chunk', 'a')]);
  const copy = JSON.parse(JSON.stringify(before));
  fold([chunk('agent_message_chunk', 'b'), update({ sessionUpdate: 'tool_call', toolCallId: 't', title: 'T', status: 'pending' })], before);
  assert.deepEqual(before, copy);
});

test('28h S24 (D55): an agent message chunk with no turn open, such as the principal reporting what a hire finished, shows as an answer of its own', () => {
  const s = fold([
    { type: 'userPrompt', text: 'q1' }, { type: 'promptStart' }, chunk('agent_message_chunk', 'Started two PMs.'), { type: 'promptEnd', stopReason: 'end_turn' },
    chunk('agent_message_chunk', 'Claudia reported: done.'),
  ]);
  const texts = s.entries.filter(e => e.kind === 'turn').flatMap(e => e.turn.parts.filter(p => p.kind === 'text').map(p => p.text));
  assert.ok(texts.some(t => t.includes('Claudia reported: done.')), 'the chunk is shown: ' + JSON.stringify(texts));
  assert.ok(!texts.some(t => t.includes('Started two PMs.Claudia')), 'and is not glued to the answer that had finished');
});

test('an answer holds its thinking, text and tool calls in the order they came; parts of one kind that follow each other are one part', () => {
  const s = fold([
    { type: 'userPrompt', text: 'q1' }, { type: 'promptStart' },
    chunk('agent_thought_chunk', 'hm'), chunk('agent_thought_chunk', 'm'),
    chunk('agent_message_chunk', 'He'), chunk('agent_message_chunk', 'llo'),
    update({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Read', status: 'pending' }),
    chunk('agent_thought_chunk', 'again'),
    chunk('agent_message_chunk', 'Done'),
    { type: 'promptEnd', stopReason: 'end_turn' },
    { type: 'userPrompt', text: 'q2' }, { type: 'promptStart' }, chunk('agent_message_chunk', 'Again'),
  ]);
  assert.deepEqual(s.entries.map(e => e.kind), ['user', 'turn', 'user', 'turn']);
  assert.deepEqual(parts(s, 1), ['thought:hmm', 'text:Hello', 'tool:t1', 'thought:again', 'text:Done'], 'order kept, several thoughts not merged into one');
  assert.deepEqual(parts(s, 3), ['text:Again']);
  assert.equal(s.processing, true);
  assert.ok(!('turnOpen' in s), 'whether an answer is open is not part of the public state');
});

test('a tool call keeps its kind, input, output and content; an update names only what changed', () => {
  const s = fold([
    update({ sessionUpdate: 'tool_call', toolCallId: 't', title: 'Preparing file…', status: 'pending', kind: 'edit', rawInput: {} }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't', title: 'Write a.txt', rawInput: { file_path: '/a.txt' } }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't', content: [{ type: 'diff', path: '/a.txt', oldText: null, newText: 'hi\n' }] }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'completed', rawOutput: 'created' }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'unknown', status: 'failed' }),
  ]);
  const tool = s.entries[0].turn.parts[0].tool;
  assert.deepEqual(tool, { toolCallId: 't', title: 'Write a.txt', status: 'completed', kind: 'edit', input: { file_path: '/a.txt' }, output: 'created', content: [{ type: 'diff', path: '/a.txt', oldText: null, newText: 'hi\n' }] });
});

test('leading whitespace does not start an answer; replayed user chunks join and end the answer before them', () => {
  const s = fold([chunk('agent_message_chunk', '\n'), chunk('user_message_chunk', 'a'), chunk('user_message_chunk', 'b'), chunk('agent_message_chunk', 'x')]);
  assert.deepEqual(s.entries.map(e => e.kind === 'user' ? e.text : parts(s, 1)[0]), ['ab', 'text:x']);
});

test('the plan is the current plan, each update replaces it, and it is not part of the conversation', () => {
  const first = [{ content: 'one', priority: 'high', status: 'pending' }];
  const second = [{ content: 'one', priority: 'high', status: 'completed' }, { content: 'two', priority: 'high', status: 'in_progress' }];
  const s = fold([chunk('agent_message_chunk', 'before'), update({ sessionUpdate: 'plan', entries: first }), chunk('agent_message_chunk', ' after'), update({ sessionUpdate: 'plan', entries: second })]);
  assert.deepEqual(s.plan, second);
  assert.deepEqual(s.entries.map(e => e.kind), ['turn'], 'no entry per update');
  assert.deepEqual(parts(s), ['text:before after'], 'a plan between two chunks of text does not split the answer');
  assert.equal(fold([{ type: 'clearChat' }], s).plan, null);
});

test('mode, config, commands and title go to the session', () => {
  const s = fold([
    open,
    update({ sessionUpdate: 'current_mode_update', currentModeId: 'plan' }),
    update({ sessionUpdate: 'config_option_update', configOptions: [{ id: 'e' }] }),
    update({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'x', description: 'd' }] }),
    update({ sessionUpdate: 'session_info_update', title: 'T' }),
  ]);
  assert.equal(s.session.modes.currentModeId, 'plan');
  assert.deepEqual(s.session.configOptions, [{ id: 'e' }]);
  assert.equal(s.session.availableCommands[0].name, 'x');
  assert.equal(s.session.title, 'T');
});

test('without a session those updates change nothing', () => {
  const s = fold([update({ sessionUpdate: 'current_mode_update', currentModeId: 'plan' }), update({ sessionUpdate: 'available_commands_update', availableCommands: [] })]);
  assert.equal(s.session, null);
});

test('28h D57 (b): a picture is kept on its chip and on the message that sent it, and one a session replays joins the message it came with', () => {
  const picture = 'data:image/png;base64,AAAA';
  const attached = fold([{ type: 'file-attached', path: 'pasted:1:shot.png', name: 'shot.png', image: picture }]);
  assert.deepEqual(attached.attachments, [{ path: 'pasted:1:shot.png', name: 'shot.png', image: picture }]);
  const sent = fold([open, { type: 'userPrompt', text: 'look', files: ['shot.png'], images: [picture] }]);
  assert.deepEqual(sent.entries[0], { kind: 'user', text: 'look', files: ['shot.png'], images: [picture] });
  // Claude replays a picture as a block of its own after the words it came with (measured 2026-11-17, 28h-S22-evidence/s26-b-image)
  const replayed = fold([open, chunk('user_message_chunk', 'look'), update({ sessionUpdate: 'user_message_chunk', content: { type: 'image', mimeType: 'image/png', data: 'AAAA' } })]);
  assert.deepEqual(replayed.entries, [{ kind: 'user', text: 'look', files: [], images: [picture] }]);
});

test('loading, clearing, errors and attached files; a prompt carries the names of its files', () => {
  let s = fold([{ type: 'file-attached', path: '/a/b.txt', name: 'b.txt' }]);
  assert.deepEqual(s.attachments, [{ path: '/a/b.txt', name: 'b.txt' }]);
  s = fold([{ type: 'userPrompt', text: 'q2', files: ['b.txt'] }], s);
  assert.deepEqual(s.attachments, [], 'the next prompt takes the files');
  assert.deepEqual(s.entries, [{ kind: 'user', text: 'q2', files: ['b.txt'] }]);
  s = fold([{ type: 'loadSessionStart' }], s);
  assert.deepEqual([s.entries, s.loading], [[], true]);
  s = fold([{ type: 'error', message: 'boom' }, { type: 'loadSessionEnd', ok: true }], s);
  assert.deepEqual([s.entries, s.loading], [[{ kind: 'error', message: 'boom' }], false]);
  s = fold([{ type: 'clearChat' }], s);
  assert.deepEqual(s.entries, []);
});

test('a prompt typed during a turn is queued, and the queue loses its first when that prompt is sent', () => {
  const s = fold([open, { type: 'userPrompt', text: 'one' }, { type: 'promptStart' }, { type: 'promptQueued', id: 1, text: 'two' }, { type: 'promptQueued', id: 2, text: 'three', files: ['a.txt'] }]);
  assert.deepEqual(s.queued, [{ id: 1, text: 'two', files: [] }, { id: 2, text: 'three', files: ['a.txt'] }]);
  const next = fold([{ type: 'promptEnd', stopReason: 'end_turn' }, { type: 'userPrompt', text: 'two' }, { type: 'promptStart' }], s);
  assert.deepEqual(next.queued, [{ id: 2, text: 'three', files: ['a.txt'] }]);
  assert.equal(fold([{ type: 'clearChat' }], next).queued.length, 0);
});

test('a waiting prompt that was taken out leaves the queue by its number; the others stay, in their order (28i R1.1 D25)', () => {
  const waiting = [1, 2, 3].map(id => ({ type: 'promptQueued', id, text: `prompt ${id}` }));
  const s = fold([open, { type: 'userPrompt', text: 'one' }, { type: 'promptStart' }, ...waiting]);
  const without = fold([{ type: 'promptDropped', id: 2 }], s);
  assert.deepEqual(without.queued, [{ id: 1, text: 'prompt 1', files: [] }, { id: 3, text: 'prompt 3', files: [] }]);
  assert.deepEqual(fold([{ type: 'promptDropped', id: 2 }], without).queued, without.queued, 'a number that is not waiting changes nothing');
  assert.equal(without.processing, true, 'the running turn is not touched');
});

test('a snapshot replaces the state', () => {
  const was = fold([{ type: 'userPrompt', text: 'q' }]);
  assert.deepEqual(fold([{ type: 'snapshot', state: initialViewState() }], was), initialViewState());
});

test('a message of another version of the contract is refused: the view says so and folds nothing more', () => {
  const was = fold([open, { type: 'userPrompt', text: 'q' }]);
  const stateOf1 = reduce(was, { type: 'state', contractVersion: 1, activeSessionId: 's', session });
  assert.equal(stateOf1.mismatch, 1);
  assert.equal(reduce(stateOf1, { type: 'userPrompt', text: 'more' }).entries.length, 1, 'nothing more is folded');
  const snapshotOf1 = reduce(was, { type: 'snapshot', state: { ...initialViewState(), contractVersion: 1 } });
  assert.equal(snapshotOf1.mismatch, 1);
  assert.equal(snapshotOf1.entries.length, 1, 'the snapshot of another version is not taken');
  assert.equal(was.mismatch, undefined);
});

for (const name of ['R1', 'R2', 'R3', 'R6', 'R7']) {
  test(`${name}: at every point, the state the core holds is the fold of what the page was told up to it, and a page that comes late is given exactly that`, async () => {
    const c = chatOn(name);
    try {
      // after each message the core posts, take the state it holds (the one a late page would be given)
      const points = [];
      const post = c.port.post.bind(c.port);
      c.port.post = (message) => { post(message); points.push({ message, held: JSON.stringify(c.chat.snapshot()) }); };
      if (name === 'R6') {
        const sessionId = readFileSync(sessionFile(name), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).find(l => l.msg.method === 'session/load').msg.params.sessionId;
        await c.sessions.listSessions('agent');
        await c.sessions.loadSession('agent', sessionId);
      } else {
        await c.sessions.connectToAgent('agent');
        await c.chat.sendPrompt('replay');
      }
      await new Promise(r => setTimeout(r, 150));
      assert.ok(points.length > 5, `${points.length} points`);
      let folded = initialViewState();
      points.forEach((p, i) => {
        folded = reduce(folded, p.message);
        assert.equal(JSON.stringify(folded), p.held, `after message ${i} (${p.message.type})`);
      });
      // and what a late page is actually sent is the same state
      c.port.post = post;
      c.port.toView.length = 0;
      await c.port.deliver(READY_INTENT);
      const snapshot = c.port.toView.find(m => m.type === 'snapshot').state;
      assert.equal(JSON.stringify(snapshot), JSON.stringify(folded));
      assert.ok(snapshot.entries.length > 0);
    } finally { c.dispose(); }
  });
}

test('the state of another session, or of none, begins the conversation afresh; the state of the same session keeps it', () => {
  const talked = fold([open, { type: 'userPrompt', text: 'q' }, chunk('agent_message_chunk', 'a'), { type: 'file-attached', path: '/w/a', name: 'a' }, update({ sessionUpdate: 'plan', entries: [{ content: 'x', priority: 'high', status: 'pending' }] })]);
  assert.equal(talked.entries.length, 2);
  const again = reduce(talked, { ...open, session: { ...session, title: 'Named' } });
  assert.equal(again.entries.length, 2, 'the same session: what is shown about it changes, the conversation stays');
  assert.equal(again.session.title, 'Named');
  const none = reduce(talked, { type: 'state', contractVersion: VIEW_CONTRACT_VERSION, activeSessionId: null, session: null });
  assert.deepEqual([none.entries.length, none.attachments.length, none.plan, none.session], [0, 0, null, null], 'no session: nothing of the last conversation is left on screen');
  const other = reduce(talked, { ...open, activeSessionId: 't', session: { ...session, sessionId: 't' } });
  assert.deepEqual([other.entries.length, other.attachments.length, other.plan], [0, 0, null], 'another session: it starts afresh');
});

test('an empty thought, or one of only spaces, begins no thought; a space inside a thought that is going on stays', () => {
  const none = reduce(reduce(initialViewState(), { type: 'promptStart' }), chunk('agent_thought_chunk', ''));
  assert.equal(none.entries.length, 0, 'nothing to show, so no part and no answer');
  const blank = reduce(none, chunk('agent_thought_chunk', '  \n'));
  assert.equal(blank.entries.length, 0);
  const going = [chunk('agent_thought_chunk', 'one'), chunk('agent_thought_chunk', ' '), chunk('agent_thought_chunk', 'two')].reduce(reduce, none);
  assert.deepEqual(parts(going, 0), ['thought:one two']);
});

test('a clear takes the draft and counts; another session keeps it; a snapshot brings it back', () => {
  const typed = reduce(initialViewState(), { type: 'draft', text: 'half a thought' });
  const cleared = reduce(typed, { type: 'clearChat' });
  assert.equal(cleared.draft, '');
  assert.equal(cleared.draftResets, typed.draftResets + 1);
  const other = reduce(typed, { type: 'state', contractVersion: VIEW_CONTRACT_VERSION, activeSessionId: 'other', session: { ...session, sessionId: 'other' } });
  assert.equal(other.draft, 'half a thought', 'opening another session leaves what is typed');
  assert.equal(other.draftResets, typed.draftResets);
  assert.equal(reduce(initialViewState(), { type: 'snapshot', state: typed }).draft, 'half a thought', 'a reloaded page is given it');
});

test('28h D57 (i): the activity says what goes on now, thinking, the tool in use, delegating or waiting on a hire, and what opening it shows', () => {
  const sent = fold([open, { type: 'userPrompt', text: 'q' }, { type: 'promptStart' }]);
  assert.deepEqual(activityLine(sent), { kind: 'thinking', label: 'Thinking' }, 'from the send');
  const thinking = reduce(sent, chunk('agent_thought_chunk', 'Which file?'));
  assert.deepEqual(activityLine(thinking), { kind: 'thinking', label: 'Thinking', detail: 'Which file?' }, 'the thought opens in place');
  const tool = reduce(thinking, update({ sessionUpdate: 'tool_call', toolCallId: 't', title: 'Read a.txt', status: 'in_progress', rawInput: { path: 'a.txt' } }));
  assert.deepEqual(activityLine(tool), { kind: 'tool', label: 'Read a.txt', detail: JSON.stringify({ path: 'a.txt' }, null, 2) }, 'the tool in use, its input opens');
  const done = reduce(tool, update({ sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'completed' }));
  assert.deepEqual(activityLine(done), { kind: 'thinking', label: 'Thinking' }, 'after the call ended');
  const hire = { planId: 'p1', seat: 'chief-engineer', name: 'Rafael', task: 'Change Foo.\nThen Bar.', brain: 'claude', model: '', state: 'running', elapsedMs: 0, tokens: 0 };
  const delegating = reduce(done, update({ sessionUpdate: 'tool_call', toolCallId: 'h', title: 'hire', status: 'in_progress', _meta: { 'jawata/hire': hire } }));
  assert.deepEqual(activityLine(delegating), { kind: 'delegating', label: 'Delegating to Rafael · chief-engineer', detail: 'Change Foo.\nThen Bar.' }, 'the prompt sent opens in place');
  const waiting = reduce(delegating, update({ sessionUpdate: 'tool_call_update', toolCallId: 'h', status: 'completed' }));
  assert.deepEqual(activityLine(waiting), { kind: 'waiting', label: 'Waiting on Rafael · chief-engineer', detail: 'Change Foo.\nThen Bar.' }, 'a hire works and nothing else is under way');
  const answering = reduce(waiting, chunk('agent_message_chunk', 'Done'));
  assert.equal(activityLine(answering), null, 'replaced by the answer');
  assert.equal(activityLine(reduce(answering, { type: 'promptEnd', stopReason: 'end_turn' })), null, 'nothing between turns');
  assert.equal(activityLine(initialViewState()), null);
});

test('28h D57 (i): a tool call that started a hire carries the hire\'s plan', () => {
  const hire = { planId: 'p1', seat: 'pm', task: 't', brain: 'claude', model: '', state: 'running', elapsedMs: 0, tokens: 0 };
  const s = fold([open, { type: 'userPrompt', text: 'q' }, { type: 'promptStart' },
    update({ sessionUpdate: 'tool_call', toolCallId: 'h', title: 'hire', status: 'pending' }),
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'h', status: 'in_progress', _meta: { 'jawata/hire': hire } })]);
  assert.equal(s.entries.at(-1).turn.parts.at(-1).tool.planId, 'p1', 'learned from an update as well');
});
