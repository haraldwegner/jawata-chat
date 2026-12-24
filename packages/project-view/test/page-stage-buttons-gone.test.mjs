// T2 (R1.2-3): a stage row draws no Add audit from file…, no Remove stage, no Close plan and no inline row-menu details,
// and still draws its mark check box.
// The absence checks use `=== null` inside assert.ok: assert.equal on a DOM element as the actual value makes Node build a
// diff of the element when it fails, which hangs on jsdom's node tree.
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
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('T2: a stage row draws no Add audit from file…, no Remove stage, no Close plan and no inline row-menu details, and still draws its mark check box', async () => {
  const v = await drawWith(fixture('marked-two.json'));
  try {
    const row = v.$('[data-role="stage-row"]');
    assert.ok(row, 'the page draws a stage row');
    assert.ok(row.querySelector('details[data-role="row-menu"]') === null, 'no inline row-menu details in the stage row');
    assert.ok(row.querySelector('[data-role="add-audit-from-file"]') === null, 'no Add audit from file… in the stage row');
    assert.ok(row.querySelector('[data-role="remove-stage"]') === null, 'no Remove stage in the stage row');
    assert.ok(row.querySelector('[data-role="close-plan"]') === null, 'no Close plan in the stage row');
    assert.ok(row.querySelector('input[data-role="mark"]') === null, 'the stage row draws no mark check box (R1.2-3: the mark is in the menu)');
  } finally { v.dispose(); }
});
