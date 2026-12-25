// The project page marks a phase row whose document the engine reports missing (documentMissing true): the mark reads 'document missing' in the
// warning colour, and a row that is not missing, or a snapshot without the field, draws no mark and no words.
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

const { ProjectPage } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

function stubSource(snapshot) {
  return {
    snapshot: () => Promise.resolve(snapshot),
    onChanged: () => () => {},
    command: () => Promise.resolve({ ok: true }),
    open() {},
  };
}

async function mount(snapshot) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source: stubSource(snapshot) })); });
  await flush();
  return {
    container,
    text: () => container.textContent,
    marks: () => [...container.querySelectorAll('[data-role="document-missing"]')],
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

// The marked-two fixture with the documentMissing field of the first sprint's phase rows set by the given function (undefined deletes it).
const withMissing = (flagOf, documentOf) => {
  const snapshot = structuredClone(fixture('marked-two.json'));
  for (const phase of snapshot.sprints[0].documentSteps) {
    const flag = flagOf(phase.documentStep);
    if (flag === undefined) { delete phase.documentMissing; } else { phase.documentMissing = flag; }
    if (documentOf) { phase.document = documentOf(phase.documentStep, phase.document); }
  }
  return snapshot;
};

test('a phase row whose documentMissing is true is the only one that draws the mark, with the exact text, inside its own row', async () => {
  const v = await mount(withMissing(phase => phase === 'SPEC'));
  try {
    const marks = v.marks();
    assert.equal(marks.length, 1, 'exactly one mark on the page');
    const row = marks[0].closest('li[data-phase]');
    assert.ok(row, 'the mark is inside a phase row');
    assert.equal(row.getAttribute('data-phase'), 'SPEC');
    assert.equal(marks[0].textContent, 'document missing');
  } finally { v.unmount(); }
});

test('with documentMissing true on PLAN only, the one mark sits inside the PLAN row and none inside SPEC', async () => {
  const v = await mount(withMissing(phase => phase === 'PLAN'));
  try {
    const marks = v.marks();
    assert.equal(marks.length, 1, 'exactly one mark on the page');
    assert.equal(marks[0].closest('li[data-phase]').getAttribute('data-phase'), 'PLAN');
    assert.equal(marks[0].textContent, 'document missing', 'the text is the exact words');
    const spec = v.container.querySelector('li[data-phase="SPEC"]');
    assert.ok(spec, 'the SPEC row is drawn');
    assert.equal(spec.querySelector('[data-role="document-missing"]'), null, 'no mark inside SPEC');
  } finally { v.unmount(); }
});

test('with documentMissing false on every phase there is no mark and the words do not appear on the page', async () => {
  const v = await mount(withMissing(() => false));
  try {
    assert.equal(v.marks().length, 0, 'no mark is drawn');
    assert.equal(v.text().includes('document missing'), false, 'the words are not on the page');
  } finally { v.unmount(); }
});

test('with the documentMissing field absent on every phase (format 2 requires it, so the snapshot is refused) there is no mark, no phase row and the words do not appear', async () => {
  const v = await mount(withMissing(() => undefined));
  try {
    assert.equal(v.marks().length, 0, 'no mark is drawn');
    assert.equal(v.container.querySelectorAll('[data-role="phase"]').length, 0, 'no phase row is drawn');
    assert.equal(v.text().includes('document missing'), false, 'the words are not on the page');
  } finally { v.unmount(); }
});

test('the closed-startup-missing record draws the missing-document mark on the SPEC row of sprint 28n and on no other row', async () => {
  const v = await mount(fixture('closed-startup-missing.json'));
  try {
    const marks = v.marks();
    assert.equal(marks.length, 1, 'exactly one mark on the page');
    assert.equal(marks[0].closest('li[data-phase]').getAttribute('data-phase'), 'SPEC', 'the mark is inside the SPEC row');
    assert.equal(marks[0].textContent, 'document missing', 'the text is the exact words');
  } finally { v.unmount(); }
});

test('the mark is drawn for a row whose documentMissing is true also when its document is the empty string', async () => {
  const v = await mount(withMissing(phase => phase === 'SPEC', (phase, document) => (phase === 'SPEC' ? '' : document)));
  try {
    const marks = v.marks();
    assert.equal(marks.length, 1, 'the mark is drawn');
    assert.equal(marks[0].closest('li[data-phase]').getAttribute('data-phase'), 'SPEC');
  } finally { v.unmount(); }
});
