// A hire's transcript turn keeps the call details the engine sends with it (status, diff, output), and drops what is not usable.
// The link is a fake put in place of the live one; the session is the replayed R1 conversation, as in session-request.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatOn } from './play.mjs';

/** A link that answers every request with `answer`. */
function fakeLink(answer) {
  return { request: async () => answer };
}

/** The replayed conversation, connected to its agent, with the link answering `turns` as the hire's transcript. */
async function withTurns(turns) {
  const c = chatOn('R1');
  await c.sessions.connectToAgent('agent');
  const link = fakeLink({ turns });
  c.sessions.supply.linkOf = () => link;
  return c;
}

test('a tool turn with status, diff and output comes back with all three as the engine sent them', async () => {
  const diff = { path: 'src/a.ts', oldText: 'old', newText: 'new' };
  const c = await withTurns([{ role: 'tool', text: 'Edit a.ts', status: 'failed', diff, output: 'boom' }]);
  try {
    const turns = await c.sessions.hireTranscript(c.sessions.getActiveSessionId(), 'p-1');
    assert.deepEqual(turns, [{ role: 'tool', text: 'Edit a.ts', status: 'failed', diff, output: 'boom' }]);
  } finally { c.dispose(); }
});

test('a tool turn with none of status, diff and output comes back as role and text only, with no extra keys', async () => {
  const c = await withTurns([{ role: 'tool', text: 'Read a.ts' }]);
  try {
    const turns = await c.sessions.hireTranscript(c.sessions.getActiveSessionId(), 'p-1');
    assert.deepEqual(turns, [{ role: 'tool', text: 'Read a.ts' }]);
    assert.deepEqual(Object.keys(turns[0]).sort(), ['role', 'text']);
  } finally { c.dispose(); }
});

test('a status that is not one of the three, and a diff without newText, are dropped and not passed on', async () => {
  const c = await withTurns([{ role: 'tool', text: 'Edit b.ts', status: 'bogus', diff: { path: 'b.ts', oldText: 'x' } }]);
  try {
    const turns = await c.sessions.hireTranscript(c.sessions.getActiveSessionId(), 'p-1');
    assert.deepEqual(turns, [{ role: 'tool', text: 'Edit b.ts' }]);
  } finally { c.dispose(); }
});
