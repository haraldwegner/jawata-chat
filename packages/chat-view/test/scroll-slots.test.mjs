// 28i round 9 (R1.2, the window of the chat view): the height model of Messages. A spacer stands for the entries it replaces, each entry
// counted as its slot (its height plus the list's flex gap), so the content above a drawn entry does not change when the window moves; an
// entry measured above the first visible entry moves scrollTop by the difference, so the person's text stays where it was. jsdom lays
// nothing out, so this file gives the list a layout of its own, as scroll-feedback.test.mjs does: entries of a height given by their key,
// a flex gap of 8 px between children, a viewport of 602 px, a scroll position that clamps as a browser's does, and a scroll event
// dispatched a tick after the position changes.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

/** Updates of `n` exchanges: what the person wrote, then what the agent answered; the entries are q<k> and a<k>. */
const pairs = (n) => Array.from({ length: n }, (_, k) => [
  { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: `q${k}` } },
  { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `a${k}` } },
]).flat();

const olderPage = (v, updates, earlierTurns) => act(async () => { v.port.post({ type: 'olderPage', updates, earlierTurns }); });

const VIEWPORT = 602;
const FLEX_GAP = 8;

/** The drawn entries of the list, in order: the children that carry an entry key. */
const drawn = (list) => [...list.children].filter((child) => child.dataset.entry !== undefined);

/**
 * The list laid out as a browser lays it: an entry is as tall as `entryHeight` says for its key, a spacer as tall as its style, the
 * children are separated by the flex gap, `offsetTop` is the sum of the heights before a child plus the gap once per child before it,
 * and the scroll position clamps between 0 and the content less the viewport. A scroll event is dispatched on the list a tick after the
 * clamped position differs from the one the page last saw, as a browser does after a layout change.
 */
function modelLayout(list, entryHeight) {
  const state = { scrollTop: 0, seen: null };
  const heightOfChild = (el) => {
    if (el.classList.contains('entry-gap')) { return parseFloat(el.style.height) || 0; }
    return el.dataset.entry === undefined ? 0 : entryHeight(Number(el.dataset.entry));
  };
  const contentHeight = () => {
    const kids = [...list.children];
    return kids.reduce((sum, child) => sum + heightOfChild(child), 0) + FLEX_GAP * Math.max(0, kids.length - 1);
  };
  const maxTop = () => Math.max(0, contentHeight() - VIEWPORT);
  const clamp = (value) => Math.min(Math.max(0, value), maxTop());
  const settle = () => {
    state.scrollTop = clamp(state.scrollTop);
    if (state.scrollTop !== state.seen) {
      state.seen = state.scrollTop;
      queueMicrotask(() => list.dispatchEvent(new globalThis.window.Event('scroll')));
    }
  };
  const realStyle = globalThis.window.getComputedStyle;
  const styleOf = (el, ...rest) => (el === list ? { rowGap: `${FLEX_GAP}px` } : realStyle.call(globalThis.window, el, ...rest));
  globalThis.window.getComputedStyle = styleOf;
  globalThis.getComputedStyle = styleOf;
  Object.defineProperty(globalThis.window.HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() { return heightOfChild(this); },
  });
  Object.defineProperty(globalThis.window.HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get() {
      const kids = this.parentElement ? [...this.parentElement.children] : [this];
      const index = kids.indexOf(this);
      return kids.slice(0, index).reduce((sum, child) => sum + heightOfChild(child), 0) + FLEX_GAP * index;
    },
  });
  Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => VIEWPORT });
  Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => { const h = contentHeight(); settle(); return h; } });
  Object.defineProperty(list, 'scrollTop', {
    configurable: true,
    get: () => { settle(); return state.scrollTop; },
    set: (value) => { state.scrollTop = clamp(value); settle(); },
  });
  settle();
  return {
    state,
    content: contentHeight,
    scrollTo: (value) => act(async () => { list.scrollTop = value; list.dispatchEvent(new globalThis.window.Event('scroll')); }),
  };
}

/** A conversation of 160 exchanges and one more user entry, loaded into an empty list. */
async function loadedView() {
  const v = await viewOn('R1');
  await v.settle();
  await olderPage(v, [...pairs(160), { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'the last question' } }], 0);
  await v.settle();
  return v;
}

test('the content above a drawn entry is the same before and after the window moves', async () => {
  const v = await loadedView();
  try {
    const node = v.$('.messages');
    const list = modelLayout(node, () => 36);
    await list.scrollTo(Math.floor(list.content() / 2));
    await v.settle();
    const atA = drawn(node);
    const firstA = atA[0].dataset.entry;
    const kElement = atA[atA.length - 1];
    const K = kElement.dataset.entry;
    const offsetAtA = kElement.offsetTop;
    await list.scrollTo(list.state.scrollTop + 5 * 44);
    await v.settle();
    const atB = drawn(node);
    const kAtB = atB.find((el) => el.dataset.entry === K);
    assert.notEqual(atB[0].dataset.entry, firstA, 'the window did not move: the first drawn entry is the same');
    assert.ok(kAtB, `THE CLAIM: entry ${K} was drawn at the first position and is not drawn after the move`);
    assert.equal(kAtB.offsetTop, offsetAtA, `THE CLAIM: entry ${K} is at ${offsetAtA} before the move and at ${kAtB.offsetTop} after it`);
  } finally {
    v.dispose();
  }
});

test('an entry measured above the first visible entry moves scrollTop by the difference, so the person\'s text stays', async () => {
  const v = await loadedView();
  try {
    const node = v.$('.messages');
    const list = modelLayout(node, (key) => (key % 2 === 0 ? 36 : 100));
    await list.scrollTo(Math.floor(list.content() / 2));
    await v.settle();
    const firstVisible = () => drawn(node).find((el) => el.offsetTop + el.offsetHeight > list.state.scrollTop + 1);
    const F = firstVisible();
    const FKey = Number(F.dataset.entry);
    const screenBefore = F.offsetTop - list.state.scrollTop;
    const belowF = () => drawn(node).filter((el) => Number(el.dataset.entry) < FKey).length;
    const before = belowF();
    await list.scrollTo(list.state.scrollTop - 300);
    await v.settle();
    assert.ok(belowF() > before, `the scroll drew no entry above F (${before} before, ${belowF()} after)`);
    const heightsAbove = new Set(drawn(node).filter((el) => Number(el.dataset.entry) < FKey).map((el) => el.offsetHeight));
    assert.ok(heightsAbove.has(36) && heightsAbove.has(100), `THE CLAIM: entries above F have heights ${[...heightsAbove]}, not both 36 and 100`);
    const F2 = drawn(node).find((el) => el.dataset.entry === String(FKey));
    assert.ok(F2, `THE CLAIM: entry ${FKey} is not drawn after a scroll of 300 px`);
    assert.equal(F2.offsetTop - list.state.scrollTop, screenBefore + 300, 'THE CLAIM: the text of the first visible entry did not move by the 300 px scrolled');
  } finally {
    v.dispose();
  }
});
