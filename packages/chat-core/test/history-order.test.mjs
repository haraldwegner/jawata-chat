// History order (28hb-228): the sessions of this window's workspace come first, the rest after, each group in the agent's own
// order, on every page the person sees. The agent is a stand-in at the session boundary: it lists sessions of two workspaces
// interleaved and pages them by index; it honours the `cwd` filter only when told to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatWith } from '../dist/test-support.js';

// window workspace is '/workspace' (fakeHost default); the agent lists a1 b1 a2 b2 a3 b3
const LISTED = [
  { id: 'a1', cwd: '/workspace' }, { id: 'b1', cwd: '/other' },
  { id: 'a2', cwd: '/workspace' }, { id: 'b2', cwd: '/other' },
  { id: 'a3', cwd: '/workspace' }, { id: 'b3', cwd: '/other' },
];

function standIn(list, { honoursFilter = true, pageSize = 2 } = {}) {
  return async (_agent, page = {}) => {
    const rows = honoursFilter && page.cwd ? list.filter(s => s.cwd === page.cwd) : list;
    const start = page.cursor ? Number(page.cursor) : 0;
    const next = start + pageSize < rows.length ? String(start + pageSize) : undefined;
    return {
      sessions: rows.slice(start, start + pageSize).map(s => ({ sessionId: s.id, title: s.id, updatedAt: null })),
      nextCursor: next,
    };
  };
}

function listed(c) {
  return c.port.toView.filter(m => m.type === 'sessionList');
}

test('the first page holds this window\'s workspace sessions first, and no other workspace\'s before them', async () => {
  const c = chatWith(() => undefined);
  c.sessions.listSessions = standIn(LISTED);
  try {
    await c.port.deliver({ type: 'listSessions' });
    const [first] = listed(c);
    assert.deepEqual(first.sessions.map(s => s.sessionId), ['a1', 'a2'], 'the window\'s sessions, in the agent\'s order, first');
    assert.ok(first.nextCursor, 'more is to come, so the page can ask for it');
  } finally { c.dispose(); }
});

test('a second Show more continues where the first page stopped and repeats no session', async () => {
  const c = chatWith(() => undefined);
  c.sessions.listSessions = standIn(LISTED);
  try {
    await c.port.deliver({ type: 'listSessions' });
    const [first] = listed(c);
    await c.port.deliver({ type: 'listSessions', cursor: first.nextCursor });
    const [, second] = listed(c);
    assert.equal(second.append, true);
    assert.deepEqual(second.sessions.map(s => s.sessionId), ['a3'], 'the next window session, not one already shown');

    // then every page to the end: no repeat, and the window's sessions all come before the others
    const shown = [...first.sessions, ...second.sessions].map(s => s.sessionId);
    let cursor = second.nextCursor;
    while (cursor) {
      await c.port.deliver({ type: 'listSessions', cursor });
      const last = listed(c).at(-1);
      shown.push(...last.sessions.map(s => s.sessionId));
      cursor = last.nextCursor;
    }
    assert.deepEqual(shown, ['a1', 'a2', 'a3', 'b1', 'b2', 'b3'], 'every session once, the window\'s first');
  } finally { c.dispose(); }
});

test('an agent that lists no workspace per session and ignores the filter still gives the list in its own order', async () => {
  const c = chatWith(() => undefined);
  c.sessions.listSessions = standIn(LISTED, { honoursFilter: false });
  try {
    const shown = [];
    let cursor;
    do {
      await c.port.deliver({ type: 'listSessions', ...(cursor ? { cursor } : {}) });
      const last = listed(c).at(-1);
      shown.push(...last.sessions.map(s => s.sessionId));
      cursor = last.nextCursor ?? undefined;
    } while (cursor);
    assert.deepEqual(shown, LISTED.map(s => s.id), 'the agent\'s own order, each session once');
  } finally { c.dispose(); }
});

// C2 (28hb-2c): each posted session says whether it is this window's own (listed for the workspace) or another workspace's.
async function listAllPages(c) {
  await c.port.deliver({ type: 'listSessions' });
  let cursor = listed(c).at(-1).nextCursor;
  while (cursor) {
    await c.port.deliver({ type: 'listSessions', cursor });
    cursor = listed(c).at(-1).nextCursor;
  }
  return listed(c).flatMap(m => m.sessions.map(s => [s.sessionId, s.own]));
}

test('a session the agent lists for the window\'s workspace is posted own; one it lists only without a filter is posted not own', async () => {
  const c = chatWith(() => undefined);
  c.sessions.listSessions = async (_agent, page = {}) => (page.cwd
    ? { sessions: [{ sessionId: 'w1', title: 'w1', updatedAt: null }] }
    : { sessions: [{ sessionId: 'w1', title: 'w1', updatedAt: null }, { sessionId: 'o1', title: 'o1', updatedAt: null }, { sessionId: 'o2', title: 'o2', updatedAt: null }] });
  try {
    assert.deepEqual(await listAllPages(c), [['w1', true], ['o1', false], ['o2', false]]);
  } finally { c.dispose(); }
});

test('a session the agent lists in both phases is posted once, as own', async () => {
  const c = chatWith(() => undefined);
  c.sessions.listSessions = async (_agent, page = {}) => (page.cwd
    ? { sessions: [{ sessionId: 'w1', title: 'w1', updatedAt: null }] }
    : { sessions: [{ sessionId: 'w1', title: 'w1', updatedAt: null }, { sessionId: 'o1', title: 'o1', updatedAt: null }] });
  try {
    assert.deepEqual(await listAllPages(c), [['w1', true], ['o1', false]]);
  } finally { c.dispose(); }
});

test('the reducer keeps own on each session of a sessionList message', async () => {
  const { initialViewState, reduce } = await import('../dist/view-state.js');
  const state = reduce(initialViewState(), { type: 'sessionList', sessions: [{ sessionId: 'a', own: true }, { sessionId: 'b', own: false }, { sessionId: 'c' }], nextCursor: null, append: false });
  assert.deepEqual(state.history.sessions.map(s => s.own), [true, false, undefined]);
});
