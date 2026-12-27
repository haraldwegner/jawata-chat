// T4b (28i R1.2-3, census C41 goes): a sprint with phases draws no his-phase block, no fold-phase button and no mark-phase check box,
// and still draws each of its stages once.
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

/** stages-28h-bugfixes.json whose first, open sprint holds two of his phases; its stages are split between them. */
const withPhases = () => {
  const snapshot = structuredClone(fixture('stages-28h-bugfixes.json'));
  const sprint = snapshot.sprints[0];
  sprint.phases = [
    { name: 'Phase A', plan: '', approved: true },
    { name: 'Phase B', plan: '', approved: false },
  ];
  sprint.stages.forEach((s, i) => { s.phase = i < sprint.stages.length / 2 ? 'Phase A' : 'Phase B'; });
  return snapshot;
};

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

test('a sprint with phases draws no his-phase block', async () => {
  const v = await drawWith(withPhases());
  try {
    assert.ok(v.$$('[data-role="his-phase"]').length === 0, 'no his-phase block is drawn');
  } finally { v.dispose(); }
});

test('a sprint with phases draws no fold-phase button', async () => {
  const v = await drawWith(withPhases());
  try {
    assert.ok(v.$$('[data-role="fold-phase"]').length === 0, 'no fold-phase button is drawn');
  } finally { v.dispose(); }
});

test('a sprint with phases draws no mark-phase check box', async () => {
  const v = await drawWith(withPhases());
  try {
    assert.ok(v.$$('[data-role="mark-phase"]').length === 0, 'no mark-phase check box is drawn');
  } finally { v.dispose(); }
});

test('a sprint with phases still draws every one of its stages, and no stage the sprint does not hold', async () => {
  const snapshot = withPhases();
  const v = await drawWith(snapshot);
  try {
    const sprint = v.$$('[data-role="sprint"]')[0];
    const ids = [...sprint.querySelectorAll('[data-role="stage-row"]')].map(s => s.getAttribute('data-stage-id'));
    const held = snapshot.sprints[0].stages.map(s => s.id);
    assert.ok(held.every(id => ids.includes(id)), 'every stage of the sprint is drawn');
    assert.ok(ids.every(id => held.includes(id)), 'no stage outside the sprint is drawn');
  } finally { v.dispose(); }
});
