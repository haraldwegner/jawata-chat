// TASK 2 (28i R1.2 ruling 7): the Spec row of an open sprint draws "N additions" after its state word, from the engine's sprints[].additions:
// only on the SPEC row, only when the count is above 0, with the singular words for one.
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
const fixture = (name) => structuredClone(JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')));

async function drawWith(snapshot, props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {}, ...props }));
  });
  return {
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

// marked-two (sprint 28j) with its document steps set as the document-row tests set them: BRAINSTORM, SPEC (done, with an audit), AUDIT,
// SIGN_OFF, DESIGN and PLAN; the caller sets the sprint's additions.
function withSteps(additions) {
  const snapshot = fixture('marked-two.json');
  const sprint = snapshot.sprints[0];
  sprint.documentSteps = [
    { documentStep: 'BRAINSTORM', state: 'DONE', document: '/p/brainstorm.md', documentMissing: false },
    { documentStep: 'SPEC', state: 'DONE', document: '/p/spec.md', documentMissing: false, lock: null,
      audit: { state: 'missing', text: 'not audited', against: '/p/brainstorm.md', file: '/p/audit-spec.md', hireId: null, overridable: true, round: null } },
    { documentStep: 'AUDIT', state: 'NOT_STARTED', document: '', documentMissing: false },
    { documentStep: 'SIGN_OFF', state: 'NOT_STARTED', document: '', documentMissing: false },
    { documentStep: 'DESIGN', state: 'NOT_STARTED', document: '', documentMissing: false },
    { documentStep: 'PLAN', state: 'DONE', document: '/p/plan.md', documentMissing: false },
  ];
  if (additions !== undefined) { sprint.additions = additions; }
  snapshot.waitingForYou = [];
  return snapshot;
}

const rowOf = (v, step) => v.$(`[data-role="phase"][data-phase="${step}"]`);
const ONE_TITLE = '1 addition was made to the raw document after the spec was signed off.';
const FIVE_TITLE = '5 additions were made to the raw document after the spec was signed off.';

test('(f) the deliverables-fixes-additions record draws 3 additions on its SPEC row, and no other row carries it', async () => {
  const v = await drawWith(fixture('deliverables-fixes-additions.json'));
  try {
    const span = rowOf(v, 'SPEC')?.querySelector('[data-role="spec-additions"]');
    assert.ok(span, 'the SPEC row holds a spec-additions span');
    assert.equal(span.textContent, '3 additions', 'the span reads 3 additions');
    assert.equal(v.$$('[data-role="spec-additions"]').length, 1, 'the span is drawn once on the page');
  } finally { v.dispose(); }
});

test('(a) a sprint with 5 additions draws on its SPEC row a spec-additions span reading "5 additions" with the plural title, after the state word', async () => {
  const v = await drawWith(withSteps(5));
  try {
    const span = rowOf(v, 'SPEC').querySelector('[data-role="spec-additions"]');
    assert.ok(span, 'the SPEC row holds a spec-additions span');
    assert.equal(span.textContent, '5 additions', 'the span reads 5 additions');
    assert.equal(span.getAttribute('title'), FIVE_TITLE, 'the span carries the plural title');
    const text = rowOf(v, 'SPEC').textContent;
    const before = text.slice(0, text.indexOf('5 additions'));
    assert.ok(before.endsWith('\u00a0·\u00a0'), 'the span follows the state word with a separator (a dot between non-breaking spaces)');
    assert.ok(!before.includes('spec.md'), 'the span comes before the document name');
  } finally { v.dispose(); }
});

test('(b) additions 1 reads "1 addition" with the singular title', async () => {
  const v = await drawWith(withSteps(1));
  try {
    const span = rowOf(v, 'SPEC').querySelector('[data-role="spec-additions"]');
    assert.ok(span, 'the SPEC row holds a spec-additions span');
    assert.equal(span.textContent, '1 addition', 'the span reads 1 addition');
    assert.equal(span.getAttribute('title'), ONE_TITLE, 'the span carries the singular title');
  } finally { v.dispose(); }
});

test('(c) additions 0 and additions absent draw no spec-additions span', async () => {
  const zero = await drawWith(withSteps(0));
  try {
    assert.equal(zero.$$('[data-role="spec-additions"]').length, 0, 'no span at 0');
  } finally { zero.dispose(); }
  const absent = await drawWith(withSteps(undefined));
  try {
    assert.equal(absent.$$('[data-role="spec-additions"]').length, 0, 'no span when additions is absent');
  } finally { absent.dispose(); }
});

test('(d) with additions 5 the span is drawn once, on the SPEC row and on no other document row', async () => {
  const v = await drawWith(withSteps(5));
  try {
    const spans = v.$$('[data-role="spec-additions"]');
    assert.equal(spans.length, 1, 'one span is drawn on the page');
    assert.equal(spans[0].closest('[data-role="phase"]').dataset.phase, 'SPEC', 'the span is on the SPEC row');
    for (const step of ['BRAINSTORM', 'DESIGN', 'PLAN']) {
      assert.equal(rowOf(v, step).querySelector('[data-role="spec-additions"]'), null, `no span on ${step}`);
    }
  } finally { v.dispose(); }
});
