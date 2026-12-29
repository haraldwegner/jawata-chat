// The members the project plug reads through: a request on the window's one connection, the connected state, and the agents'
// updates with their _meta. The links are fakes put in place of the live ones; the session is the replayed R1 conversation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assembleChat } from '../dist/create-chat.js';
import { fakeHost } from '../dist/test-support.js';
import { chatOn } from './play.mjs';

/** A link that records each request it is asked and answers with `answer`. */
function fakeLink(answer = { ok: true }) {
  const sent = [];
  return { sent, request: async (method, params) => { sent.push({ method, params }); return answer; } };
}

/** The replayed conversation, connected to its agent: the session is active and its link is up. */
async function connected() {
  const c = chatOn('R1');
  await c.sessions.connectToAgent('agent');
  return c;
}

test('1: with an active session, request sends the method and params on that session\'s link, and answers the link\'s result', async () => {
  const c = await connected();
  try {
    const link = fakeLink({ project: 'p' });
    const asked = [];
    c.sessions.supply.linkOf = (agentId) => { asked.push(agentId); return link; };
    const answer = await c.sessions.request('_jawata/project/snapshot', { a: 1 });
    assert.deepEqual(asked, [c.sessions.getActiveSession().agentId]);
    assert.deepEqual(link.sent, [{ method: '_jawata/project/snapshot', params: { a: 1 } }]);
    assert.deepEqual(answer, { project: 'p' });
  } finally { c.dispose(); }
});

test('2: with no active session, request rejects and sends nothing', async () => {
  const c = chatOn('R1');
  try {
    const link = fakeLink();
    c.sessions.supply.linkOf = () => link;
    await assert.rejects(c.sessions.request('_jawata/project/snapshot'), /not connected/i);
    assert.deepEqual(link.sent, []);
  } finally { c.dispose(); }
});

test('3: with the link down, request rejects and sends nothing', async () => {
  const c = await connected();
  try {
    const link = fakeLink();
    c.sessions.supply.linkOf = () => undefined;
    await assert.rejects(c.sessions.request('_jawata/project/snapshot'), /no connection/i);
    assert.deepEqual(link.sent, []);
  } finally { c.dispose(); }
});

test('4: isConnected is false with no session, true with an active session over a live link, and false after the link goes down', async () => {
  const none = chatOn('R1');
  try {
    assert.equal(none.sessions.isConnected(), false);
  } finally { none.dispose(); }

  const c = await connected();
  try {
    assert.equal(c.sessions.isConnected(), true);
    c.sessions.supply.linkOf = () => undefined;
    assert.equal(c.sessions.isConnected(), false);
  } finally { c.dispose(); }
});

test('5: onSessionUpdate hands a listener a session_info_update with its _meta["jawata/project"] intact, and stops after dispose', () => {
  const { chat, updates } = assembleChat(fakeHost(() => {}));
  try {
    const heard = [];
    const sub = chat.onSessionUpdate(notification => heard.push(notification));
    const meta = { 'jawata/project': { changed: true } };
    const note = { sessionId: 's1', update: { sessionUpdate: 'session_info_update', title: 'T', _meta: meta } };
    updates.publish(note);
    assert.equal(heard.length, 1);
    assert.deepEqual(heard[0].update._meta, meta);
    sub.dispose();
    updates.publish(note);
    assert.equal(heard.length, 1);
  } finally { chat.dispose(); }
});

test('7: sendCompleteFlags on a connected session puts one _jawata/complete/flags request on its link, with useList and useModel as given and no other param', async () => {
  const c = await connected();
  try {
    const link = fakeLink({});
    c.sessions.supply.linkOf = () => link;
    await c.sessions.sendCompleteFlags(c.sessions.getActiveSessionId(), { useList: true, useModel: false });
    assert.deepEqual(link.sent, [{ method: '_jawata/complete/flags', params: { useList: true, useModel: false } }]);
  } finally { c.dispose(); }
});

test('8: sendCompleteFlags with an unknown session id rejects with No connection for session', async () => {
  const c = chatOn('R1');
  try {
    await assert.rejects(c.sessions.sendCompleteFlags('no-such-session', { useList: true, useModel: true }), /No connection for session/);
  } finally { c.dispose(); }
});

test('6: the public news session-info-changed still fires with { title, updatedAt } unchanged', async () => {
  const c = await connected();
  try {
    const got = [];
    c.sessions.on('session-info-changed', (id, info) => got.push({ id, info }));
    c.updates.publish({ sessionId: c.sessions.getActiveSessionId(), update: { sessionUpdate: 'session_info_update', title: 'T', _meta: { 'jawata/project': { changed: true } } } });
    assert.equal(got.length, 1);
    assert.equal(got[0].id, c.sessions.getActiveSessionId());
    assert.deepEqual(Object.keys(got[0].info).sort(), ['title', 'updatedAt']);
    assert.equal(got[0].info.title, 'T');
  } finally { c.dispose(); }
});
