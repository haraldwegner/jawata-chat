// 28i round 8, step 8c half B (the chat stays responsive): a long conversation is drawn near the screen only, and the page asks the core for
// the older turns when the person scrolls to the top. jsdom lays nothing out, so the list's sizes and each entry's height are given here.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

/** Updates of `n` exchanges: what the person wrote, then what the agent answered; the entries are q<k> and a<k>, counted from `from`. */
const pairs = (n, from = 0) => Array.from({ length: n }, (_, k) => [
  { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: `q${from + k}` } },
  { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `a${from + k}` } },
]).flat();

const olderPage = (v, updates, earlierTurns) => act(async () => { v.port.post({ type: 'olderPage', updates, earlierTurns }); });
const earlier = (v, count) => act(async () => { v.port.post({ type: 'earlierTurns', count }); });
const olderAsking = (v) => act(async () => { v.port.post({ type: 'olderAsking' }); });

/**
 * The list with a height of its own: `scrollTo` moves the person's position and tells the list, as the list's own tests do. `top` is where it
 * starts and `height` what the content is tall.
 */
function sized(el, { client = 400, height = 1000, top = 600 } = {}) {
  const state = { scrollHeight: height, scrollTop: top };
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => client });
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => state.scrollHeight });
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => state.scrollTop, set: (value) => { state.scrollTop = value; } });
  return {
    state,
    grow: (to) => { state.scrollHeight = to; },
    scrollTo: (value) => act(async () => { state.scrollTop = value; el.dispatchEvent(new globalThis.window.Event('scroll')); }),
  };
}

/** The intents the page sends, in order. An `askOlder` is kept from the core, so what the core answers does not change what a test is about. */
function intentsOf(v) {
  const sent = [];
  const deliver = v.port.deliver.bind(v.port);
  v.port.deliver = async (message) => { sent.push(message); if (message.type !== 'askOlder') { await deliver(message); } };
  return sent;
}
const asks = (sent) => sent.filter(m => m.type === 'askOlder').length;

/** A list whose entries each take 100 pixels, as the window tests need: jsdom gives every element no height. */
function everyElementIs100Pixels() {
  Object.defineProperty(globalThis.window.HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 100 });
}

/** A conversation of `exchanges` exchanges, two entries each, as an older page gave it. */
async function conversationOf(exchanges) {
  const v = await viewOn('R1');
  await v.settle();
  await olderPage(v, pairs(exchanges), 0);
  return v;
}

const drawn = (v) => v.$$('.messages > [data-entry]');
const userNamed = (v, text) => v.$$('.message.user').find(e => e.querySelector('.user-text')?.textContent === text);

test('8c B (a): with 25 earlier turns the page draws a sentence above the first entry that names the count and says scrolling up loads them', async () => {
  const v = await conversationOf(2);
  try {
    await earlier(v, 25);
    const note = v.$('.messages .earlier-turns');
    assert.ok(note, 'THE CLAIM: no sentence says that earlier turns exist');
    assert.equal(v.$('.messages').firstElementChild, note, 'the sentence is above the first entry');
    assert.match(note.textContent, /25 earlier turns/);
    assert.match(note.textContent, /scroll up/i);
  } finally { v.dispose(); }
});

test('8c B (a): with no earlier turn the sentence is not drawn', async () => {
  const v = await conversationOf(2);
  try {
    assert.equal(v.$('.earlier-turns'), null, 'CONTROL: a sentence about earlier turns is drawn with none');
  } finally { v.dispose(); }
});

test('8c B (a): scrolling the list to its top sends exactly one askOlder', async () => {
  const v = await conversationOf(2);
  try {
    const list = sized(v.$('.messages'));
    const sent = intentsOf(v);
    await earlier(v, 25);
    assert.equal(asks(sent), 0, 'CONTROL: the page asked before the person scrolled up');
    await list.scrollTo(0);
    assert.equal(asks(sent), 1, 'THE CLAIM: scrolling to the top did not send one askOlder');
  } finally { v.dispose(); }
});

test('8c B (a): a second scroll to the top while an older page is being asked for sends no second askOlder', async () => {
  const v = await conversationOf(2);
  try {
    const list = sized(v.$('.messages'));
    const sent = intentsOf(v);
    await earlier(v, 25);
    await list.scrollTo(0);
    assert.equal(asks(sent), 1);
    await olderAsking(v);
    await list.scrollTo(600);
    await list.scrollTo(0);
    assert.equal(asks(sent), 1, 'THE CLAIM: a second ask was sent while one was open');
  } finally { v.dispose(); }
});

test('8c B (a): with no earlier turn scrolling the list to its top sends no askOlder', async () => {
  const v = await conversationOf(2);
  try {
    const list = sized(v.$('.messages'));
    const sent = intentsOf(v);
    await list.scrollTo(0);
    assert.equal(asks(sent), 0, 'THE CLAIM: an ask was sent with no earlier turn');
  } finally { v.dispose(); }
});

test('8c B (a): after an older page ends the ask and the list is still at the top, a further askOlder is sent', async () => {
  const v = await conversationOf(2);
  try {
    const list = sized(v.$('.messages'));
    const sent = intentsOf(v);
    await earlier(v, 25);
    await list.scrollTo(0);
    await olderAsking(v);
    await olderPage(v, pairs(1, 5), 5);
    assert.equal(asks(sent), 2, 'THE CLAIM: the list at the top did not ask again once the page had ended the ask');
  } finally { v.dispose(); }
});

test('8c B (b): with 400 entries scrolled to the middle, fewer than 60 are drawn, the middle entry is one of them, and the spacers and the drawn entries add up to 40000 pixels', async () => {
  everyElementIs100Pixels();
  const v = await conversationOf(200);
  try {
    const list = sized(v.$('.messages'), { height: 40000, top: 0 });
    await list.scrollTo(20000);
    const count = drawn(v).length;
    assert.ok(count < 60, `THE CLAIM: ${count} entries are drawn of 400, not fewer than 60`);
    assert.ok(userNamed(v, 'q100'), 'THE CLAIM: the entry at the middle is not drawn');
    const gaps = v.$$('.entry-gap').reduce((sum, g) => sum + parseFloat(g.style.height), 0);
    assert.equal(gaps + count * 100, 40000, 'THE CLAIM: the spacers and the drawn entries do not add up to the whole list');
  } finally { v.dispose(); }
});

test('8c B (b): scrolled to the top, the first entry is drawn and an entry far below is not', async () => {
  everyElementIs100Pixels();
  const v = await conversationOf(200);
  try {
    const list = sized(v.$('.messages'), { height: 40000, top: 0 });
    await list.scrollTo(0);
    assert.ok(userNamed(v, 'q0'), 'THE CLAIM: the first entry is not drawn at the top');
    assert.equal(userNamed(v, 'q150'), undefined, 'THE CLAIM: an entry far below the top is drawn');
  } finally { v.dispose(); }
});

test('8c B (b): scrolled back to the bottom, the last entry is drawn', async () => {
  everyElementIs100Pixels();
  const v = await conversationOf(200);
  try {
    const list = sized(v.$('.messages'), { height: 40000, top: 0 });
    await list.scrollTo(40000);
    assert.ok(v.$$('.turn').some(t => t.textContent.includes('a199')), 'THE CLAIM: the last entry is not drawn at the bottom');
  } finally { v.dispose(); }
});

test('8c B (b): with 100 entries all are drawn, as before the window', async () => {
  everyElementIs100Pixels();
  const v = await conversationOf(50);
  try {
    assert.equal(drawn(v).length, 100, 'THE CLAIM: a list of 100 entries is not drawn whole');
    assert.equal(v.$$('.entry-gap').length, 0, 'CONTROL: a short list has spacers');
  } finally { v.dispose(); }
});

test('8c B (b): an older page prepended while the person reads 500 of a list that grew by 3000 leaves him where he was: scrollTop 3500, and an entry drawn before is the same element', async () => {
  everyElementIs100Pixels();
  const v = await conversationOf(200);
  try {
    const list = sized(v.$('.messages'), { height: 40000, top: 0 });
    await list.scrollTo(500);
    const before = userNamed(v, 'q2');
    assert.ok(before, 'the entry the person reads is not drawn before the page');
    list.grow(43000);
    await olderPage(v, pairs(15, 500), 0);
    assert.equal(list.state.scrollTop, 3500, 'THE CLAIM: the list did not move by the growth of the content');
    assert.equal(userNamed(v, 'q2'), before, 'THE CLAIM: the entry he reads was drawn again, not kept');
  } finally { v.dispose(); }
});

test('8c B (b): an entry that streams keeps the same element while its chunks arrive', async () => {
  const v = await conversationOf(3);
  try {
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    const chunk = (text) => act(async () => { v.port.post({ type: 'sessionUpdate', sessionId: 'x', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } }); });
    await chunk('first ');
    const streaming = v.$$('.turn').at(-1);
    await chunk('second');
    assert.equal(v.$$('.turn').at(-1), streaming, 'THE CLAIM: a streaming entry was drawn again as a new element');
    assert.match(streaming.textContent, /second/);
  } finally { v.dispose(); }
});
