// 28i round 9 (R1.2, the chat-view crash), slice 2: a long conversation scrolled up, with older pages put before it, and a turn that ends at the
// bottom, must not make the page crash (React error #185). Unlike scroll-loop.test.mjs, the layout goes onto the list before the conversation
// loads, the height of an entry follows its position (two profiles), the page's own scroll assignments fire a scroll event as a browser's do, and
// every step counts the reads of the list's layout, which bound the runs of the page's layout effect. The layout model is copied from
// scroll-loop.test.mjs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, sleep, viewOn } from './dom.mjs';

after(closeDom);

/** Updates of `n` exchanges: what the person wrote, then what the agent answered; the entries are q<k> and a<k>, counted from `from`. */
const pairs = (n, from = 0) => Array.from({ length: n }, (_, k) => [
  { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: `q${from + k}` } },
  { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `a${from + k}` } },
]).flat();

const VIEWPORT = 600;
const drawn = (v) => v.$$('.messages > [data-entry]');

/** The two height profiles: every other entry tall, or every entry taller than the one before it, so the heights follow the position. */
const PROFILES = {
  alternating: (key) => (key % 2 === 0 ? 40 : 400),
  trending: (key) => 40 + (((key % 2000) + 2000) % 2000) / 2,
};

/**
 * The list laid out as a browser lays it: an entry is as tall as `heightOf` says for its key, a spacer as tall as its style, and the content is
 * their sum. The scroll position clamps between 0 and the content less the viewport. A scroll position the page assigns fires a scroll event on
 * the list a tick later, as a browser does. `reads` counts the reads of the list's scrollHeight: the list's layout effect reads it at least once
 * per run, so the reads in a step bound the runs of that effect in it from above.
 *
 * With `anchoring` on, every read of the layout first keeps the entry that was at the top edge where it was: the anchor is the first drawn entry
 * whose bottom is below the scroll position, with its distance from that edge, and when the children changed and the entry is still drawn, the
 * position is set again from that distance. Setting the position by hand takes a new anchor at the next read.
 */
function layoutLikeABrowser(list, { heightOf, anchoring }) {
  const state = { scrollTop: 0, reads: 0, anchor: null, pinning: false };
  const rawHeight = (el) => {
    const key = el.dataset?.entry;
    return key === undefined ? 0 : heightOf(Number(key));
  };
  const gapHeight = (el) => parseFloat(el.style.height) || 0;
  const heightOfChild = (el) => (el.classList.contains('entry-gap') ? gapHeight(el) : rawHeight(el));
  const contentHeight = () => [...list.children].reduce(
    (sum, child) => sum + (child.classList.contains('entry-gap') ? gapHeight(child) : child.offsetHeight), 0);
  const clamp = (value) => Math.min(Math.max(0, value), Math.max(0, contentHeight() - VIEWPORT));
  const signature = () => [...list.children]
    .map((c) => (c.classList.contains('entry-gap') ? `gap:${c.style.height}` : `entry:${c.dataset.entry}`)).join('|');
  const topOfChild = (target) => {
    let y = 0;
    for (const child of list.children) {
      if (child === target) { return y; }
      y += heightOfChild(child);
    }
    return null;
  };
  const pin = () => {
    if (!anchoring || state.pinning) { return; }
    state.pinning = true;
    try {
      const sig = signature();
      if (state.anchor && state.anchor.sig === sig) { return; }
      const kept = state.anchor && [...list.children].find((c) => c.dataset.entry === state.anchor.key);
      if (kept) {
        state.scrollTop = clamp(topOfChild(kept) - state.anchor.offset);
        state.anchor.sig = sig;
        return;
      }
      state.anchor = null;
      for (const child of list.children) {
        if (child.dataset.entry === undefined) { continue; }
        const at = topOfChild(child);
        if (at + rawHeight(child) > state.scrollTop) {
          state.anchor = { key: child.dataset.entry, offset: at - state.scrollTop, sig };
          break;
        }
      }
    } finally { state.pinning = false; }
  };
  Object.defineProperty(globalThis.window.HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() { pin(); return rawHeight(this); },
  });
  Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => { pin(); return VIEWPORT; } });
  Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => { pin(); state.reads++; return contentHeight(); } });
  Object.defineProperty(list, 'scrollTop', {
    configurable: true,
    get: () => { pin(); return state.scrollTop; },
    set: (value) => {
      const before = state.scrollTop;
      state.scrollTop = clamp(value);
      state.anchor = null;
      if (state.scrollTop !== before) { setTimeout(() => list.dispatchEvent(new globalThis.window.Event('scroll')), 0); }
    },
  });
  return { state, content: contentHeight };
}

/** The page is still drawn and has not put up its error notice. */
function stillWorking(v, step) {
  assert.ok(v.$('.messages'), `${step}: the chat list is no longer drawn`);
  assert.ok(!v.container.textContent.includes('The chat view stopped working'), `${step}: the page shows its error notice`);
}

/**
 * A conversation of `exchanges` exchanges, with `earlierTurns` more to come before them. The layout is on the list from the moment the view is
 * mounted, before the conversation is loaded.
 */
async function longConversation(exchanges, earlierTurns, layout) {
  const v = await viewOn('R1');
  assert.ok(v.$('.messages'), 'the chat list is not drawn after the view mounts');
  const list = layoutLikeABrowser(v.$('.messages'), layout);
  await v.settle();
  await act(async () => { v.port.post({ type: 'olderPage', updates: pairs(exchanges), earlierTurns }); });
  return { v, list };
}

/**
 * One step of the person: the action, then a wait inside act for the page and the scroll events it caused. The page must still be drawn and not
 * have put up its error notice, and the list's layout must have been read fewer than 50 times in the step.
 */
async function step(v, list, name, action) {
  list.state.reads = 0;
  await act(async () => { await action(); await sleep(20); });
  stillWorking(v, name);
  assert.ok(list.state.reads < 50, `THE CLAIM: ${name}: the list's layout was read ${list.state.reads} times, not fewer than 50`);
}

/** The steps of a person who drags the thumb from the bottom to the top, then takes two older pages, each followed by a scroll to the top. */
async function dragThenLoad(v, list) {
  const bottom = list.content() - VIEWPORT;
  for (let i = 1; i <= 40; i++) {
    const value = bottom * (1 - i / 40);
    await step(v, list, `drag step ${i}`, () => { v.$('.messages').scrollTop = value; });
    if (i === 20) {
      assert.ok(drawn(v).length < 120, `THE CLAIM: ${drawn(v).length} entries are drawn at the middle of the list, not fewer than 120`);
    }
  }
  await step(v, list, 'first older page', () => v.port.post({ type: 'olderPage', updates: pairs(20, 0), earlierTurns: 60 }));
  await step(v, list, 'scroll to the top after the first page', () => { v.$('.messages').scrollTop = 0; });
  await step(v, list, 'second older page', () => v.port.post({ type: 'olderPage', updates: pairs(20, 0), earlierTurns: 40 }));
  await step(v, list, 'scroll to the top after the second page', () => { v.$('.messages').scrollTop = 0; });
}

/** The steps of a person at the bottom, not scrolling: a new message, an answer streaming in chunks, its end, then a second message and its end. */
async function turnsAtTheBottom(v, list) {
  await step(v, list, 'new user message', async () => {
    v.port.post({ type: 'userPrompt', text: 'a new question', files: [], images: [] });
    v.port.post({ type: 'promptStart' });
  });
  for (const text of ['one ', 'two ', 'three ', 'four ', 'five']) {
    await step(v, list, `chunk "${text}"`, () => {
      v.port.post({ type: 'sessionUpdate', sessionId: 'x', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } });
    });
  }
  await step(v, list, 'end of the first turn', () => v.port.post({ type: 'promptEnd', stopReason: 'end_turn' }));
  await step(v, list, 'second new user message', async () => {
    v.port.post({ type: 'userPrompt', text: 'another question', files: [], images: [] });
    v.port.post({ type: 'promptStart' });
  });
  await step(v, list, 'end of the second turn', () => v.port.post({ type: 'promptEnd', stopReason: 'end_turn' }));
}

for (const [profile, heightOf] of Object.entries(PROFILES)) {
  for (const anchoring of [false, true]) {
    const how = `${profile} heights, scroll anchoring ${anchoring ? 'on' : 'off'}`;

    test(`${how}: a conversation of 2000 turns survives a drag to the top and two older pages, each followed by a scroll to the top`, async () => {
      const { v, list } = await longConversation(2000, 80, { heightOf, anchoring });
      try {
        await dragThenLoad(v, list);
      } finally { v.dispose(); }
    });

    test(`${how}: a conversation of 2000 turns with the person at its bottom survives a new message, an answer in chunks, and two turn ends`, async () => {
      const { v, list } = await longConversation(2000, 0, { heightOf, anchoring });
      try {
        await turnsAtTheBottom(v, list);
      } finally { v.dispose(); }
    });
  }
}
