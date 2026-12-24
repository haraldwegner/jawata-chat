// T2 (R1.2-3): a marked stage row has data-marked="true" and a mark-state span "to do" titled "Marked to be done.";
// an unmarked row has neither.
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

test('T2: a marked stage row has data-marked and a to do mark-state; an unmarked row has neither', async () => {
  const v = await drawWith(fixture('marked-two.json'));
  try {
    const rows = v.$$('[data-role="stage-row"]');
    const marked = rows.find(r => r.getAttribute('data-marked') === 'true');
    const unmarked = rows.find(r => r.getAttribute('data-marked') === null);
    assert.ok(marked, 'the fixture has a marked stage row');
    assert.ok(unmarked, 'the fixture has an unmarked stage row');
    assert.equal(marked.getAttribute('data-marked'), 'true', 'a marked row carries data-marked="true"');
    const state = marked.querySelector('[data-role="mark-state"]');
    assert.ok(state, 'a marked row draws the mark-state span');
    assert.equal(state.textContent, 'to do');
    assert.equal(state.getAttribute('title'), 'Marked to be done.');
    assert.equal(unmarked.getAttribute('data-marked'), null, 'an unmarked row has no data-marked');
    assert.equal(unmarked.querySelector('[data-role="mark-state"]'), null, 'an unmarked row has no mark-state span');
  } finally { v.dispose(); }
});
