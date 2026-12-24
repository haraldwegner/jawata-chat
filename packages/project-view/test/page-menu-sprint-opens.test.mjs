// T3 (R1.2-3): the sprint head draws a ⋯ button, and a right click on it opens the sprint menu.
import { JSDOM } from 'jsdom';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const { window } = dom;
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
for (const key of Object.getOwnPropertyNames(window)) {
  if (!(key in globalThis)) { try { globalThis[key] = window[key]; } catch { /* a read-only global */ } }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
after(() => window.close());

const { ProjectView } = await import('../dist/index.js');
const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

async function drawWith(snapshot, props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {}, ...props }));
  });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('T3: the sprint head draws a ⋯ button, and a right click on it prevents the browser menu and opens the sprint menu', async () => {
  const v = await drawWith(fixture('marked-two.json'));
  try {
    const head = v.$('[data-role="sprint-head"]');
    assert.ok(head, 'the page draws a sprint head');
    const more = [...head.querySelectorAll('button')].find(b => b.textContent === '⋯');
    assert.ok(more, 'the sprint head holds a ⋯ button');
    const event = new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    await act(async () => { head.dispatchEvent(event); });
    assert.equal(event.defaultPrevented, true, 'the right click on the sprint head prevents the browser menu');
    const menu = v.$('[data-role="sprint-menu"]');
    assert.ok(menu, 'the right click opens the sprint menu');
    assert.ok(menu.tagName !== 'DETAILS', 'the sprint menu is the pop-up, not the old details element');
  } finally { v.dispose(); }
});
