// T3a (28i R1.2-3 round 4): a row's ⋯ menu is drawn only when it holds an entry; the missing-document row offers no "Open the document"
// entry; the release entries of a stage carry the tick of the set choice. Same helpers as page-stage-order.test.mjs.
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
    click: async (target) => { await act(async () => { target.click(); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

/** The section of one sprint on the page. */
const sectionOf = (v, name) => v.$$(`section[data-role="sprint"][data-sprint="${name}"]`)[0] ?? null;

test('(1) a document row whose menu would hold no entry draws no ⋯ button and no menu wrap', async () => {
  const snapshot = fixture('closed-startup-missing.json');
  const brainstorm = snapshot.sprints.find(s => s.name === '28n').documentSteps.find(p => p.documentStep === 'BRAINSTORM');
  brainstorm.document = '';
  brainstorm.documentMissing = false;
  const v = await drawWith(snapshot);
  try {
    const row = sectionOf(v, '28n')?.querySelector('[data-role="phase"][data-phase="BRAINSTORM"]') ?? null;
    assert.equal(row !== null, true, 'the BRAINSTORM row of 28n is drawn');
    assert.equal(row.querySelector('[data-role="document-more"]') !== null, false, 'the row draws no ⋯ button');
    assert.equal(row.querySelector('[data-role="row-menu-wrap"]') !== null, false, 'the row draws no menu wrap');
  } finally {
    v.dispose();
  }
});

test('(2) a document row with an entry still draws its ⋯ button', async () => {
  const snapshot = fixture('closed-startup-missing.json');
  const v = await drawWith(snapshot);
  try {
    const row = sectionOf(v, '28n')?.querySelector('[data-role="phase"][data-phase="BRAINSTORM"]') ?? null;
    assert.equal(row !== null, true, 'the BRAINSTORM row of 28n is drawn');
    assert.equal(row.querySelector('[data-role="document-more"]') !== null, true, 'the row draws its ⋯ button');
  } finally {
    v.dispose();
  }
});

test('(3) the missing-document row holds no Open the document entry when its menu is opened', async () => {
  const snapshot = fixture('closed-startup-missing.json');
  const spec = snapshot.sprints.find(s => s.name === '28n').documentSteps.find(p => p.documentStep === 'SPEC');
  assert.equal(spec.documentMissing, true, 'the fixture holds a missing SPEC document in 28n');
  const v = await drawWith(snapshot);
  try {
    const row = sectionOf(v, '28n')?.querySelector('[data-role="phase"][data-phase="SPEC"]') ?? null;
    assert.equal(row !== null, true, 'the SPEC row of 28n is drawn');
    const more = row.querySelector('[data-role="document-more"]');
    if (more) await v.click(more);
    const again = sectionOf(v, '28n').querySelector('[data-role="phase"][data-phase="SPEC"]');
    assert.equal(again.querySelector('[data-role="doc-open-entry"]') !== null, false, 'the missing-document row holds no Open the document entry');
  } finally {
    v.dispose();
  }
});

test('(4) the release entries of a stage start with the tick of the set choice, and keep their words', async () => {
  for (const [row, yesTick, noTick] of [[true, '●', '○'], [false, '○', '●']]) {
    const snapshot = fixture('closed-startup-missing.json');
    const stage = snapshot.sprints.find(s => s.name === '28n').stages.find(s => s.id === '1');
    stage.release.row = row;
    const v = await drawWith(snapshot);
    try {
      const stageRow = sectionOf(v, '28n')?.querySelector('[data-role="stage-row"][data-stage-id="1"]') ?? null;
      assert.equal(stageRow !== null, true, `stage 1 of 28n is drawn (release row ${row})`);
      await v.click(stageRow.querySelector('[data-role="stage-more"]'));
      const yes = sectionOf(v, '28n').querySelector('[data-role="release-yes"]');
      const no = sectionOf(v, '28n').querySelector('[data-role="release-no"]');
      assert.equal(yes !== null && no !== null, true, `the release entries are drawn (release row ${row})`);
      assert.equal(yes.textContent.startsWith(yesTick), true, `Gets a release starts with ${yesTick} (release row ${row})`);
      assert.equal(yes.textContent.includes('Gets a release'), true, `Gets a release keeps its words (release row ${row})`);
      assert.equal(no.textContent.startsWith(noTick), true, `No release starts with ${noTick} (release row ${row})`);
      assert.equal(no.textContent.includes('No release'), true, `No release keeps its words (release row ${row})`);
    } finally {
      v.dispose();
    }
  }
});
