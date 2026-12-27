// T2a (28i R1.2-3 round 4): the checkpoint mark of a stage row is drawn last, after the count of the bar, before the row menu.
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

/** Draws the page. The caller disposes it. */
async function drawWith(snapshot, props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {}, ...props }));
  });
  return {
    container,
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('the checkpoint mark follows the count in every stage row, and precedes the row menu', async () => {
  const v = await drawWith(fixture('stages-28h-bugfixes.json'));
  try {
    const rows = v.$$('[data-role="stage-row"]').filter((r) => r.querySelector('[data-role="checkpoint-mark"]'));
    assert.ok(rows.length > 0, 'the fixture draws at least one stage row with a checkpoint mark');
    for (const row of rows) {
      const mark = row.querySelector('[data-role="checkpoint-mark"]');
      const count = row.querySelector('[data-role="bar-count"]');
      const menu = row.querySelector('[data-role="row-menu-wrap"]');
      assert.ok(count, 'the stage row holds its count');
      assert.ok(menu, 'the stage row holds its row menu');
      assert.ok(
        count.compareDocumentPosition(mark) & window.Node.DOCUMENT_POSITION_FOLLOWING,
        'the checkpoint mark comes after the count',
      );
      assert.ok(
        mark.compareDocumentPosition(menu) & window.Node.DOCUMENT_POSITION_FOLLOWING,
        'the checkpoint mark comes before the row menu',
      );
    }
  } finally {
    v.dispose();
  }
});

after(() => dom.window.close());
