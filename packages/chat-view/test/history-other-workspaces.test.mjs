// C2 (28hb-2c): the sessions of other workspaces sit in one closed group labelled "Other workspaces", below this window's own rows.
// A session with no `own` member counts as own, so it stands outside the group.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

const OWN = [
  { sessionId: 'w1', title: 'Own one', updatedAt: null, own: true },
  { sessionId: 'w2', title: 'Own two', updatedAt: null, own: true },
];
const OTHER = [
  { sessionId: 'o1', title: 'Other one', updatedAt: null, own: false },
  { sessionId: 'o2', title: 'Other two', updatedAt: null, own: false },
];

async function withSessions(sessions) {
  const v = await viewOn('R5', { role: 'chat' });
  await v.connect();
  await v.settle();
  await act(async () => { v.port.post({ type: 'sessionList', sessions, nextCursor: null, append: false, show: true }); });
  return v;
}

const names = (elements) => elements.map(e => e.querySelector('.history-name').textContent);
const outsideGroups = (v) => [...v.$$('.history-item')].filter(e => !e.closest('details'));

test('the other workspaces\' sessions sit in one closed group labelled Other workspaces, and the own rows stay outside it', async () => {
  const v = await withSessions([...OWN, ...OTHER]);
  try {
    const groups = v.$$('.history details');
    assert.equal(groups.length, 1, 'one group');
    assert.equal(groups[0].open, false, 'closed by default');
    assert.equal(groups[0].querySelector('summary').textContent, 'Other workspaces');
    assert.deepEqual(names([...groups[0].querySelectorAll('.history-item')]), ['Other one', 'Other two']);
    assert.deepEqual(names(outsideGroups(v)), ['Own one', 'Own two']);
  } finally { v.dispose(); }
});

test('with no session of another workspace the History document holds no details element', async () => {
  const v = await withSessions(OWN);
  try {
    assert.equal(v.$$('.history details').length, 0);
  } finally { v.dispose(); }
});

test('a session with no own member stands outside the Other workspaces group', async () => {
  const v = await withSessions([{ sessionId: 'n1', title: 'No flag', updatedAt: null }, OTHER[0]]);
  try {
    const groups = v.$$('.history details');
    assert.equal(groups.length, 1);
    assert.deepEqual(names([...groups[0].querySelectorAll('.history-item')]), ['Other one']);
    assert.deepEqual(names(outsideGroups(v)), ['No flag']);
  } finally { v.dispose(); }
});

test('a click on a row inside the group sends the same openSession intent as a click on an own row', async () => {
  const v = await withSessions([...OWN, ...OTHER]);
  try {
    const intents = [];
    const deliver = v.port.deliver.bind(v.port);
    v.port.deliver = async (intent) => { intents.push(intent); await deliver(intent); };
    v.$$('.history details')[0].open = true;
    const inside = v.$$('.history details .history-item')[0];
    await v.click(inside);
    assert.ok(intents.some(i => i.type === 'openSession' && i.sessionId === 'o1'), JSON.stringify(intents));
  } finally { v.dispose(); }
});

test('a click on an own row sends openSession with that session id', async () => {
  const v = await withSessions([...OWN, ...OTHER]);
  try {
    const intents = [];
    const deliver = v.port.deliver.bind(v.port);
    v.port.deliver = async (intent) => { intents.push(intent); await deliver(intent); };
    await v.click(outsideGroups(v)[0]);
    assert.ok(intents.some(i => i.type === 'openSession' && i.sessionId === 'w1'), JSON.stringify(intents));
  } finally { v.dispose(); }
});
