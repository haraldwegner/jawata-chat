// A found sprint that is not imported shows its phases, each with its plan, and under them the headings that were not placed, with the
// sentence that the placing is a guess for him to settle. Drawn from the recorded state alone.
import { JSDOM } from 'jsdom';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importedState } from './imported-state.mjs';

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

// The program words of the states of a document step, which the page must not draw.
const PROGRAM_WORDS = ['BRAINSTORM', 'NOT_STARTED', 'RAW_SPEC', 'SPEC_PLAN', 'CHECKPOINT', 'IN_PROGRESS', 'SIGN_OFF'];

/** Renders the page with the snapshot given; returns the query helpers and dispose. */
async function shown(snapshot, props = {}) {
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

/** The found-sprint row of the named sprint. */
const foundRow = (v, name) => v.$$('[data-role="found-sprint"]').find(r => r.textContent.startsWith(name));

const DOCUMENT_POSITION_FOLLOWING = 4;

test('a found sprint with no phases and no unplaced headings holds none of the three elements', async () => {
  const v = await shown(importedState());
  try {
    const row = foundRow(v, '28l');
    assert.ok(row, 'the found sprint 28l is drawn');
    assert.equal(row.querySelector('[data-role="found-phases"]'), null);
    assert.equal(row.querySelector('[data-role="found-unplaced"]'), null);
    assert.equal(row.querySelector('[data-role="found-unplaced-note"]'), null);
  } finally { v.dispose(); }
});

test('the texts drawn in the found sprint 28k of import-found.json hold no program word', async () => {
  const v = await shown(fixture('import-found.json'));
  try {
    const row = foundRow(v, '28k');
    const text = row.textContent;
    for (const word of PROGRAM_WORDS) {
      assert.ok(!text.includes(word), `no program word ${word} in the found sprint`);
    }
  } finally { v.dispose(); }
});
