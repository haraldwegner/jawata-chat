// The cross of a waiting prompt, clicked as a person clicks it: a double click takes out one line, not two (28i-UX-9 X2).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

// A click with a click count, as a mouse sends it: detail 1 is a lone click, detail 2 the second click of a double click, detail 0 a keyboard press.
const clickWithDetail = (v, el, detail) => act(async () => {
  el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, detail }));
});

async function threeWaiting() {
  const v = await viewOn('R1');
  await v.connect();
  await v.settle();
  const intents = [];
  const deliver = v.port.deliver.bind(v.port);
  v.port.deliver = async (intent) => { intents.push(intent); await deliver(intent); };
  await act(async () => {
    v.port.post({ type: 'promptStart' });
    for (const [id, text] of [[11, 'the first'], [12, 'the middle one'], [13, 'the last']]) { v.port.post({ type: 'promptQueued', id, text }); }
  });
  return { v, intents };
}

const drops = (intents) => intents.filter(i => i.type === 'dropQueued');
const crossOf = (v, index) => v.$$('.queued')[index].querySelector('.queued-drop');

test('a double click on the cross of a waiting prompt takes out one line: the second click of the pair sends nothing (28i-UX-9 X2)', async () => {
  const { v, intents } = await threeWaiting();
  try {
    await clickWithDetail(v, crossOf(v, 0), 1);
    assert.deepEqual(drops(intents), [{ type: 'dropQueued', id: 11 }], 'the lone click takes out the first line');
    await act(async () => { v.port.post({ type: 'promptDropped', id: 11 }); });
    assert.deepEqual(v.$$('.queued .queued-text').map(t => t.textContent), ['the middle one', 'the last'], 'the list closes up');
    await clickWithDetail(v, crossOf(v, 0), 2);
    assert.deepEqual(drops(intents), [{ type: 'dropQueued', id: 11 }], 'the second click of the double click sends no second drop');
    assert.deepEqual(v.$$('.queued .queued-text').map(t => t.textContent), ['the middle one', 'the last'], 'and changes no line');
  } finally { v.dispose(); }
});

test('a single click after a removed line still takes out its own line (28i-UX-9 X2)', async () => {
  const { v, intents } = await threeWaiting();
  try {
    await clickWithDetail(v, crossOf(v, 0), 1);
    await act(async () => { v.port.post({ type: 'promptDropped', id: 11 }); });
    await clickWithDetail(v, crossOf(v, 0), 1);
    assert.deepEqual(drops(intents), [{ type: 'dropQueued', id: 11 }, { type: 'dropQueued', id: 12 }], 'a separate click is not swallowed');
  } finally { v.dispose(); }
});

test('a cross activated from the keyboard, detail 0, still takes its line out (28i-UX-9 X2)', async () => {
  const { v, intents } = await threeWaiting();
  try {
    await clickWithDetail(v, crossOf(v, 2), 0);
    assert.deepEqual(drops(intents), [{ type: 'dropQueued', id: 13 }], 'the keyboard press sends its line\'s drop');
  } finally { v.dispose(); }
});
