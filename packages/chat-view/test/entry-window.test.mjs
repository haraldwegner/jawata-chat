// The chat page draws only the newest 100 entries of a conversation, plus the older ones that are still working, open or selected (28i nr-f3).
// Each test feeds its conversation to the view through the port, as the engine does, and reads what the page draws from the data-entry
// attribute, which is the entry's position in the conversation counted from 0. jsdom lays nothing out, so the list's sizes are given here.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

/** One update of the engine, posted to the view as the engine posts it. */
const post = (v, update) => act(async () => { v.port.post({ type: 'sessionUpdate', sessionId: 'x', update }); });
const say = (v, text) => post(v, { sessionUpdate: 'user_message_chunk', content: { type: 'text', text } });
const answer = (v, text) => post(v, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
const thinks = (v, text) => post(v, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text } });
const toolCall = (v, status) => post(v, { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Run a command', status });

/**
 * `count` messages of his, each followed by its answer, numbered from `from`. `beforeAnswer(i)` may add what the answer carries first
 * (a thought, a tool call); entry 2i is message i and entry 2i + 1 its answer when the conversation starts at 0.
 */
async function converse(v, from, count, beforeAnswer = async () => {}) {
  for (let i = from; i < from + count; i++) {
    await say(v, `message ${i}`);
    await beforeAnswer(i);
    await answer(v, `answer ${i}`);
  }
}

/** The entries the page draws now, by their numbers. */
const drawn = (v) => v.$$('[data-entry]').map(el => Number(el.getAttribute('data-entry')));

/**
 * The list with a height of its own: 10 pixels for each entry drawn, so its height follows what the page draws, and the person's scroll
 * position is kept by the test. `scrollTo` moves the position and sends the scroll event a browser sends.
 */
function sizedByEntries(v) {
  const list = v.$('.messages');
  const position = { top: 1000 };
  Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => 400 });
  Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => 10 * v.$$('[data-entry]').length });
  Object.defineProperty(list, 'scrollTop', { configurable: true, get: () => position.top, set: (value) => { position.top = value; } });
  return {
    list,
    scrollTo: (top) => act(async () => { list.scrollTop = top; list.dispatchEvent(new window.Event('scroll')); }),
  };
}

// (a) A conversation of 250 entries draws its newest 100, the first of them being entry 150.
test('a conversation of 250 entries draws its newest 100 entries, the first being entry 150', async () => {
  const v = await viewOn('R1');
  try {
    await converse(v, 0, 125);
    const entries = drawn(v);
    assert.equal(entries.length, 100, 'exactly 100 entries are drawn');
    assert.equal(entries[0], 150, 'the first drawn entry is number 150');
    assert.equal(entries.at(-1), 249, 'the newest entry is the last drawn');
  } finally { v.dispose(); }
});

// (c) An older answer with a tool call still running is drawn beside the newest 100; an older answer whose tool call is finished is not.
test('an older answer whose tool call is still running is drawn with the newest 100 entries', async () => {
  const v = await viewOn('R1');
  try {
    // message 10 is entry 20, its answer entry 21: that answer has a tool call in progress
    await converse(v, 0, 125, async (i) => { if (i === 10) { await toolCall(v, 'in_progress'); } });
    const entries = drawn(v);
    assert.equal(entries.length, 101, 'the 100 newest and the one still working');
    assert.ok(entries.includes(21), 'the older answer that is still working is drawn');
  } finally { v.dispose(); }
});

test('an older answer whose tool call is finished is not drawn', async () => {
  const v = await viewOn('R1');
  try {
    await converse(v, 0, 125, async (i) => { if (i === 10) { await toolCall(v, 'completed'); } });
    const entries = drawn(v);
    assert.equal(entries.length, 100, 'only the 100 newest are drawn');
    assert.ok(!entries.includes(21), 'the older answer that is finished is not drawn');
  } finally { v.dispose(); }
});

// (b) Scrolling to the top loads 100 older entries at a time, keeps the offset of the entry that was first visible, and stops at entry 0.
test('scrolling to the top draws 100 older entries and keeps the offset of the first one seen', async () => {
  const v = await viewOn('R1');
  try {
    await converse(v, 0, 125);
    assert.equal(drawn(v).length, 100, 'the page starts with the newest 100 entries');
    const list = sizedByEntries(v);
    await list.scrollTo(0);
    assert.equal(drawn(v).length, 200, 'the first scroll to the top draws 100 more');
    assert.equal(list.list.scrollTop, 1000, 'the position moves by the height the 100 entries added (10 pixels each)');
    await list.scrollTo(0);
    assert.equal(drawn(v).length, 250, 'the second scroll to the top draws the rest, and no more');
    assert.equal(list.list.scrollTop, 500, 'the position moves by the height the 50 entries added');
    await list.scrollTo(0);
    assert.equal(drawn(v).length, 250, 'nothing is added beyond entry 0');
  } finally { v.dispose(); }
});

// (b) A conversation of 100 entries or fewer is not extended by a scroll to the top.
test('a conversation of 100 entries or fewer draws nothing more on a scroll to the top', async () => {
  const v = await viewOn('R1');
  try {
    await converse(v, 0, 50);
    const list = sizedByEntries(v);
    await list.scrollTo(0);
    assert.equal(drawn(v).length, 100, 'all 100 entries were already drawn, and still are');
  } finally { v.dispose(); }
});

// (d1) An old answer whose thought he opened stays drawn until he closes the thought.
test('an old answer whose thought is open stays drawn until the thought is closed', async () => {
  const v = await viewOn('R1');
  try {
    // message 5 is entry 10, its answer entry 11: that answer carries a thought
    await converse(v, 0, 20, async (i) => { if (i === 5) { await thinks(v, 'thinking it over'); } });
    const thought = v.$('[data-entry="11"] details.thought-block');
    assert.ok(thought, 'the answer of message 5 shows its thought');
    // he opens the thought; the page hears the toggle
    await act(async () => { thought.open = true; thought.dispatchEvent(new window.Event('toggle')); });
    await converse(v, 20, 65);
    assert.ok(drawn(v).includes(11), 'the open answer is still drawn after 130 more entries');
    // he closes it again; two more entries come, and the answer is no longer drawn
    await act(async () => { thought.open = false; thought.dispatchEvent(new window.Event('toggle')); });
    await converse(v, 85, 1);
    assert.ok(!drawn(v).includes(11), 'the closed answer is no longer drawn');
  } finally { v.dispose(); }
});

// (d2) An old entry in which the person selects text stays drawn while the selection is in it.
test('an old entry holding the text selection stays drawn', async () => {
  const v = await viewOn('R1');
  try {
    await converse(v, 0, 20);
    const entry = v.$('[data-entry="11"]');
    assert.ok(entry, 'the answer of message 5 is drawn before the selection');
    // he selects the text of that answer; the document hears the selection change
    await act(async () => {
      window.getSelection().selectAllChildren(entry);
      document.dispatchEvent(new window.Event('selectionchange'));
    });
    await converse(v, 20, 65);
    assert.ok(drawn(v).includes(11), 'the entry holding the selection is still drawn after 130 more entries');
  } finally {
    window.getSelection().removeAllRanges();
    v.dispose();
  }
});
