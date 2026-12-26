// 28i round 9 (R1.2, the chat-view crash), slice 2: when a part of the page throws, the core is told the error's message and the first lines of the
// component stack, so the host's log says which component broke; the person still sees the notice with the message only.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act, closeDom } from './dom.mjs';
import { PageFailed } from '../dist/PageFailed.js';

after(closeDom);

/** A part of the page that throws while it is drawn. */
function ThrowingPart() { throw new Error('boom'); }

/** Mounts the failing part under `PageFailed` with a transport that records what it is sent; returns what was sent and the container. */
async function mountFailing() {
  const sent = [];
  const transport = { send: (message) => sent.push(message) };
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(PageFailed, { transport }, createElement(ThrowingPart))); });
  return { sent, container, root };
}

test('the core is told the message of the error and a second line that names the component that threw, at most six lines in all', async () => {
  const { sent, root } = await mountFailing();
  try {
    const failed = sent.find((m) => m.type === 'pageFailed');
    assert.ok(failed, 'no pageFailed message was sent');
    const lines = failed.message.split('\n');
    assert.equal(lines[0], 'boom');
    assert.ok(lines.length >= 2 && lines[1].includes('ThrowingPart'), `the second line does not name the component: ${JSON.stringify(failed.message)}`);
    assert.ok(lines.length <= 6, `the message has ${lines.length} lines, not at most 6`);
  } finally { await act(async () => { root.unmount(); }); }
});

test('the person sees the notice with the message, and not the component stack', async () => {
  const { container, root } = await mountFailing();
  try {
    const notice = container.querySelector('.page-failed');
    assert.ok(notice, 'the notice is not drawn');
    assert.ok(notice.textContent.includes('boom'), 'the notice does not contain the message');
    assert.ok(!notice.textContent.includes('ThrowingPart'), 'the notice contains the component stack');
  } finally { await act(async () => { root.unmount(); }); }
});

test('with an error info that has no component stack the message sent is exactly the message of the error', () => {
  const sent = [];
  const failing = new PageFailed({ transport: { send: (message) => sent.push(message) } });
  failing.componentDidCatch(new Error('boom'), {});
  assert.deepEqual(sent, [{ type: 'pageFailed', message: 'boom' }]);
});
