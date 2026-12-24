// T2 (R1.2-3): a right click on a stage row opens the stage's pop-up menu, and the browser's own menu is prevented.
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

test('T2: a right click on a stage row opens a pop-up menu and its default is prevented', async () => {
  const v = await drawWith(fixture('marked-two.json'));
  try {
    const row = v.$('[data-role="stage-row"]');
    assert.ok(row, 'the page draws a stage row');
    const event = new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    await act(async () => { row.dispatchEvent(event); });
    assert.equal(event.defaultPrevented, true, 'the right click on the stage row prevents the browser menu');
    assert.ok(v.$('[data-role="stage-menu"]'), 'the right click opens the stage menu');
  } finally { v.dispose(); }
});
