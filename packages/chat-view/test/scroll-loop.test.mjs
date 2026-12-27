// 28i round 9 (R1.2, the chat-view crash): a long conversation scrolled up, older pages put before it, and a turn that ends at the bottom must not
// make the page crash with React error #185 (too many nested updates). jsdom lays nothing out, so this file gives the list a layout of its own:
// entries of different heights, a content height that is the sum of its children, a scroll position that clamps as a browser's does, and,
// unless the page turns it off, the browser's scroll anchoring.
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

const VIEWPORT = 600;
const drawn = (v) => v.$$('.messages > [data-entry]');

/** The height an entry takes in this layout: tall for every seventh key, short for the others, so the mean of the heights moves as entries are drawn. */
const heightOfKey = (key) => (key % 7 === 0 ? 900 : 60);

/**
 * Whether the page's stylesheet turns scroll anchoring off for the list: its `.messages` rule holds `overflow-anchor: none`. The view installs its
 * stylesheet in the page's head, so the text of every style element is read.
 */
function pageTurnsAnchoringOff() {
  const css = [...globalThis.document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
  return /\.messages\s*\{[^}]*overflow-anchor:\s*none/.test(css);
}

/**
 * The list laid out as a browser lays it: an entry is as tall as its key says, a spacer as tall as its style, and the content is their sum. The
 * scroll position clamps between 0 and the content less the viewport. `reads` counts the reads of the list's scrollHeight, which the list's
 * layout effect makes once for every run, so it bounds how many times the list was laid out.
 *
 * With `anchoring` on, the layout also does what a browser's scroll anchoring does: every read of the list's layout first keeps the entry that
 * was at the top edge where it was. The anchor is the first drawn entry whose bottom is below the scroll position, with its distance from that
 * edge; when the children changed since the anchor was taken and the entry is still drawn, the position is set again from that distance.
 * Setting the position by hand takes a new anchor at the next read. Anchoring is on unless the page turns it off.
 */
function layoutLikeABrowser(list, { top = 0, anchoring = !pageTurnsAnchoringOff() } = {}) {
  const state = { scrollTop: top, reads: 0, anchor: null, pinning: false };
  const rawHeight = (el) => {
    const key = el.dataset?.entry;
    return key === undefined ? 0 : heightOfKey(Number(key));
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
    set: (value) => { state.scrollTop = clamp(value); state.anchor = null; },
  });
  return {
    state,
    content: contentHeight,
    scrollTo: (value) => act(async () => { list.scrollTop = value; list.dispatchEvent(new globalThis.window.Event('scroll')); }),
  };
}

/** The distance from the top of the list's content to the given child, in pixels: what the children before it take. */
function topOf(list, target) {
  let y = 0;
  for (const child of list.children) {
    if (child === target) { return y; }
    y += child.classList.contains('entry-gap') ? parseFloat(child.style.height) || 0 : child.offsetHeight;
  }
  return null;
}

/** The first entry drawn whose bottom is below the top edge of the viewport, with its key and where it sits relative to the edge. */
function nearestToTop(list) {
  const edge = list.scrollTop;
  for (const child of list.children) {
    if (child.dataset.entry === undefined) { continue; }
    const at = topOf(list, child);
    if (at + child.offsetHeight > edge) { return { key: child.dataset.entry, offset: at - edge }; }
  }
  return null;
}

/** The page is still drawn and has not put up its error notice. */
function stillWorking(v, step) {
  assert.ok(v.$('.messages'), `${step}: the chat list is no longer drawn`);
  assert.ok(!v.container.textContent.includes('The chat view stopped working'), `${step}: the page shows its error notice`);
}

/** A conversation of `exchanges` exchanges as an older page gave it, with `earlierTurns` more to come before them. */
async function longConversation(exchanges, earlierTurns) {
  const v = await viewOn('R1');
  await v.settle();
  await olderPage(v, pairs(exchanges), earlierTurns);
  return v;
}

/** The steps of a person who scrolls to the middle, then to the top, and takes two older pages: each step must leave the page working. */
async function scrollUpAndLoad(v, list) {
  await list.scrollTo(Math.floor(list.content() / 2));
  stillWorking(v, 'scroll to the middle');
  assert.ok(drawn(v).length < 120, `THE CLAIM: ${drawn(v).length} entries are drawn after the scroll to the middle, not fewer than 120`);
  await list.scrollTo(0);
  stillWorking(v, 'scroll to the top');
  await olderPage(v, pairs(20, 0), 60);
  stillWorking(v, 'first older page');
  await list.scrollTo(0);
  stillWorking(v, 'second scroll to the top');
  await olderPage(v, pairs(20, 0), 40);
  stillWorking(v, 'second older page');
}

/** The steps of a person at the bottom: a new message, an answer that streams in chunks, and the end of the turn. */
async function endOfTurnAtTheBottom(v, list) {
  await list.scrollTo(list.content());
  stillWorking(v, 'at the bottom');
  await act(async () => { v.port.post({ type: 'userPrompt', text: 'a new question', files: [], images: [] }); });
  stillWorking(v, 'new user message');
  await act(async () => { v.port.post({ type: 'promptStart' }); });
  for (const text of ['one ', 'two ', 'three ', 'four ', 'five']) {
    await act(async () => { v.port.post({ type: 'sessionUpdate', sessionId: 'x', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } }); });
    stillWorking(v, `chunk "${text}"`);
  }
  await act(async () => { v.port.post({ type: 'promptEnd', stopReason: 'end_turn' }); });
  stillWorking(v, 'end of the turn');
}

test('a conversation of 2000 turns survives a scroll to the middle, a scroll to the top with an older page of 20 pairs, and a second scroll to the top with a second page', async () => {
  const v = await longConversation(2000, 80);
  try {
    await scrollUpAndLoad(v, layoutLikeABrowser(v.$('.messages')));
  } finally { v.dispose(); }
});

test('a conversation of 2000 turns with the person at its bottom survives a new message, an answer streaming in chunks, and the end of the turn', async () => {
  const v = await longConversation(2000, 0);
  try {
    await endOfTurnAtTheBottom(v, layoutLikeABrowser(v.$('.messages')));
  } finally { v.dispose(); }
});

test('the entry the person was looking at keeps its place across an older-page load, within one entry height', async () => {
  const v = await longConversation(2000, 80);
  try {
    const list = layoutLikeABrowser(v.$('.messages'));
    await list.scrollTo(Math.floor(list.content() / 2));
    const before = nearestToTop(v.$('.messages'));
    assert.ok(before, 'no entry is drawn at the top edge before the load');
    await olderPage(v, pairs(20, 0), 60);
    stillWorking(v, 'older page');
    const after = v.$(`.messages [data-entry="${before.key}"]`);
    assert.ok(after, `THE CLAIM: the entry at the top edge (key ${before.key}) is no longer drawn`);
    const offsetAfter = topOf(v.$('.messages'), after) - list.state.scrollTop;
    assert.ok(Math.abs(offsetAfter - before.offset) <= 900, `THE CLAIM: the entry moved by ${offsetAfter - before.offset} pixels across the load`);
  } finally { v.dispose(); }
});

test('the list is laid out fewer than 40 times for the scroll to the top and the older page of the first test', async () => {
  const v = await longConversation(2000, 80);
  try {
    const list = layoutLikeABrowser(v.$('.messages'));
    await list.scrollTo(Math.floor(list.content() / 2));
    list.state.reads = 0;
    await list.scrollTo(0);
    await olderPage(v, pairs(20, 0), 60);
    stillWorking(v, 'scroll to the top and older page');
    assert.ok(list.state.reads < 40, `THE CLAIM: the list was laid out ${list.state.reads} times, not fewer than 40`);
  } finally { v.dispose(); }
});

test('with scroll anchoring on, a conversation of 2000 turns survives a scroll to the middle, a scroll to the top with an older page, and a second scroll to the top with a second page', async () => {
  const v = await longConversation(2000, 80);
  try {
    await scrollUpAndLoad(v, layoutLikeABrowser(v.$('.messages'), { anchoring: true }));
  } finally { v.dispose(); }
});

test('with scroll anchoring on, a conversation of 2000 turns with the person at its bottom survives a new message, an answer streaming in chunks, and the end of the turn', async () => {
  const v = await longConversation(2000, 0);
  try {
    await endOfTurnAtTheBottom(v, layoutLikeABrowser(v.$('.messages'), { anchoring: true }));
  } finally { v.dispose(); }
});
