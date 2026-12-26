// 28i round 9 (R1.2, the chat-view crash, React error #185): the layout effect of Messages must settle for every entry count of a long
// conversation, at the bottom and in the middle. jsdom lays nothing out, so this file gives the list a layout of its own: entries 36 px tall,
// a flex gap of 8 px between children, a viewport of 602 px, a scroll position that clamps as a browser's does, and a scroll event dispatched
// a tick after the position changes. Scroll anchoring is off (the page's stylesheet turns it off).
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

const VIEWPORT = 602;
const FLEX_GAP = 8;
const ENTRY_HEIGHT = 36;

/**
 * The list laid out as a browser lays it: every entry is 36 px tall, a spacer as tall as its style, the children are separated by the flex gap,
 * and the scroll position clamps between 0 and the content less the viewport. A scroll event is dispatched on the list a tick after the clamped
 * position differs from the one the page last saw, as a browser does after a layout change.
 */
function modelLayout(list) {
  const state = { scrollTop: 0, seen: null };
  const heightOfChild = (el) => {
    if (el.classList.contains('entry-gap')) { return parseFloat(el.style.height) || 0; }
    return el.dataset.entry === undefined ? 0 : ENTRY_HEIGHT;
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

/** Records the window the DOM shows: the first drawn entry and the height of the first spacer, after every change of the list. */
function recordWindow(list) {
  const seen = [];
  const snapshot = () => {
    const first = [...list.children].find((child) => child.dataset.entry !== undefined);
    const gap = [...list.children].find((child) => child.classList.contains('entry-gap'));
    seen.push({ first: first ? first.dataset.entry : null, topGap: gap ? parseFloat(gap.style.height) || 0 : 0 });
  };
  const observer = new globalThis.MutationObserver(snapshot);
  observer.observe(list, { childList: true, subtree: true, attributes: true });
  return { seen, stop: () => observer.disconnect() };
}

/** The errors the page raised while the test ran, as their messages. */
function recordErrors() {
  const messages = [];
  const onError = (event) => messages.push(String(event.message ?? event.error?.message ?? event));
  globalThis.window.addEventListener('error', onError);
  return { messages, stop: () => globalThis.window.removeEventListener('error', onError) };
}

const DEPTH = 'Maximum update depth exceeded';

/**
 * One case: a conversation of `exchanges` exchanges plus one more user entry, loaded into an empty list, then the steps of a person: at the
 * bottom (`middle` false: a scroll to the middle, a scroll to the end) or in the middle (`middle` true: an older page of 20 pairs with 60 earlier
 * turns, a scroll to entry 391), then a new message of his. The case loops when React raises the depth error, when the window changes more
 * than 20 times, or when the window keeps changing after three more settles.
 */
async function runCase(exchanges, middle) {
  const v = await viewOn('R1');
  const errors = recordErrors();
  const originalConsoleError = console.error;
  const logged = [];
  console.error = (...args) => { logged.push(args.map((a) => String(a?.message ?? a)).join(' ')); };
  let rec = null;
  try {
    await v.settle();
    const list = modelLayout(v.$('.messages'));
    rec = recordWindow(v.$('.messages'));
    await olderPage(v, [...pairs(exchanges), { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'the last question' } }], 0);
    await v.settle();
    if (middle) {
      await olderPage(v, pairs(20, 0), 60);
      await v.settle();
      await list.scrollTo(391);
    } else {
      await list.scrollTo(Math.floor(list.content() / 2));
      await list.scrollTo(list.content());
    }
    await v.settle();
    await act(async () => { v.port.post({ type: 'userPrompt', text: 'a new question', files: [], images: [] }); });
    await v.settle();
    const first = rec.seen.length;
    for (let i = 0; i < 3; i += 1) { await v.settle(); }
    const second = rec.seen.length;
    if (logged.some((m) => m.includes(DEPTH))) { return { looped: true, reason: 'depth error in console.error' }; }
    const page = v.container.textContent ?? '';
    if (page.includes('The chat view stopped working') || !v.container.querySelector('.messages')) {
      return { looped: true, reason: 'page shows the error notice or no longer draws .messages' };
    }
    if (errors.messages.some((m) => m.includes(DEPTH))) { return { looped: true, reason: 'depth error in window error event' }; }
    if (first > 20) { return { looped: true, reason: `${first} window changes` }; }
    if (second !== first) { return { looped: true, reason: `window still changing after settling (${first} then ${second})` }; }
    return { looped: false, reason: '' };
  } catch (error) {
    if (String(error?.message ?? error).includes(DEPTH)) { return { looped: true, reason: 'depth error' }; }
    throw error;
  } finally {
    if (rec) { rec.stop(); }
    errors.stop();
    console.error = originalConsoleError;
    v.dispose();
  }
}

async function sweep(from, to, middle) {
  const looped = [];
  for (let k = from; k <= to; k += 1) {
    const result = await runCase(k, middle);
    if (result.looped) { looped.push(`${k} exchanges (${2 * k + 1} entries): ${result.reason}`); }
  }
  return looped;
}

// The settle of dom.mjs waits 2 s per call by design (100 tries of 20 ms), so this file takes about 310 s alone; each test gets its own limit.
test('no exchange count from 118 to 127 makes the window of a list at its bottom loop', { timeout: 400000 }, async () => {
  const looped = await sweep(118, 127, false);
  assert.equal(looped.length, 0, `THE CLAIM: these exchange counts looped: ${looped.join('; ')}`);
});

test('no exchange count from 118 to 127 makes the window of a list in the middle loop', { timeout: 400000 }, async () => {
  const looped = await sweep(118, 127, true);
  assert.equal(looped.length, 0, `THE CLAIM: these exchange counts looped (middle): ${looped.join('; ')}`);
});
