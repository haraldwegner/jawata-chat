// T3 (R1.2-3): a closed sprint draws no sprint section, and no closed-stages section is drawn.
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

test('T3: a snapshot with an open sprint and a closed sprint draws a section for the open one only, and no closed section', async () => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  const open = snapshot.sprints[0];
  snapshot.sprints.push({ ...structuredClone(open), name: 'closed-sprint', standing: 'closed' });
  const v = await drawWith(snapshot);
  try {
    const sections = v.$$('[data-role="sprint"]');
    assert.equal(sections.length, 1, 'only the open sprint draws a section');
    assert.equal(sections[0].getAttribute('data-sprint'), open.name, 'the one section is the open sprint');
    assert.ok(v.$('[data-role="closed"]') === null, 'no closed-stages section is drawn');
  } finally { v.dispose(); }
});
