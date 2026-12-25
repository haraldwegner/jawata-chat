// T2d (R1.2-3 round 2, ruling 15): no "Not placed" group is drawn; each stage of a sprint stands once,
// directly under the sprint line; the document rows come before the first stage row.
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

async function drawWith(snapshot) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {} }));
  });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('T2d: no row of an opened sprint reads Not placed, and no progress row is of the unplaced kind', async () => {
  const v = await drawWith(fixture('marked-two.json'));
  try {
    const names = v.$$('[data-role="progress-name"]').map(n => n.textContent);
    assert.ok(!names.includes('Not placed'), `no Not placed row, found ${JSON.stringify(names)}`);
    assert.equal(v.$$('[data-row="unplaced"]').length, 0, 'no progress row of the unplaced kind is drawn');
  } finally { v.dispose(); }
});

test('T2d: every stage of the recorded state stands as its own row once, directly under its sprint', async () => {
  const snap = fixture('marked-two.json');
  const v = await drawWith(snap);
  try {
    for (const sprint of snap.sprints) {
      const section = v.$(`[data-role="sprint"][data-sprint="${sprint.name}"]`);
      assert.ok(section, `the sprint ${sprint.name} is drawn`);
      const ids = [...section.querySelectorAll('[data-role="stage-row"]')].map(r => r.getAttribute('data-stage-id'));
      assert.deepEqual([...ids].sort(), sprint.stages.map(s => s.id).sort(), `each stage of ${sprint.name} once`);
    }
  } finally { v.dispose(); }
});

test('T2d: the document rows come before the first stage row in document order', async () => {
  const v = await drawWith(fixture('marked-two.json'));
  try {
    const phases = v.$('[data-role="phases"]');
    const firstStage = v.$('[data-role="stage-row"]');
    assert.ok(phases, 'the document rows are drawn');
    assert.ok(firstStage, 'a stage row is drawn');
    assert.ok(phases.compareDocumentPosition(firstStage) & window.Node.DOCUMENT_POSITION_FOLLOWING,
      'the document rows stand before the first stage row');
  } finally { v.dispose(); }
});

test('T2d: a snapshot with the 28h stage list draws as many stage rows as it has stages', async () => {
  const snap = fixture('stages-28h-bugfixes.json');
  const expected = snap.sprints.reduce((n, s) => n + s.stages.length, 0);
  const v = await drawWith(snap);
  try {
    assert.equal(v.$$('[data-role="stage-row"]').length, expected, `stage rows for ${expected} stages`);
  } finally { v.dispose(); }
});
