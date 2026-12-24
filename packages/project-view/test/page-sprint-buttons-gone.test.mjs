// T3 (R1.2-3): the sprint row draws no Sign off import, no Close sprint, no Cut this sprint into phases… and no details sprint-menu.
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

test('T3: the sprint row draws no Sign off import, no Close sprint, no Cut this sprint into phases… and no details sprint-menu', async () => {
  const v = await drawWith(fixture('marked-two.json'));
  try {
    assert.ok(v.$('[data-role="sprint-head"]'), 'the page draws a sprint head, so the absence checks mean something');
    assert.ok(v.$('[data-role="sign-import-sprint"]') === null, 'no Sign off import button');
    assert.ok(v.$('[data-role="close-sprint"]') === null, 'no Close sprint button');
    assert.ok(v.$('[data-role="menu-cut-phases"]') === null, 'no Cut this sprint into phases… button');
    assert.ok(v.$('details[data-role="sprint-menu"]') === null, 'no details sprint-menu');
  } finally { v.dispose(); }
});
