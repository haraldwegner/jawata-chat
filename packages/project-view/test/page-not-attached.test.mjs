// The project page counts the plans that name no stage, from the snapshot's list and nothing else, and names them in its mouseover.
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

async function shown(snapshot) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectView, { snapshot })); });
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const withPlans = (notAttachedPlans) => ({ ...fixture('marked-two.json'), notAttachedPlans });
const threePlans = [
  { planId: 'plan-a', name: 'Alpha' },
  { planId: 'plan-b', name: 'Beta' },
  { planId: 'plan-c', name: '' },
];

test('three plans not attached draw one element with the count 3 as its text', async () => {
  const v = await shown(withPlans(threePlans));
  try {
    const counts = v.$$('[data-role="not-attached"]');
    assert.equal(counts.length, 1, 'one element for the plans not attached');
    assert.equal(counts[0].textContent, '3 plans not attached');
  } finally { v.dispose(); }
});

test('the mouseover of the count names each plan once, and a plan with no name by its planId', async () => {
  const v = await shown(withPlans(threePlans));
  try {
    const el = v.$('[data-role="not-attached"]');
    assert.equal(el.getAttribute('title'), 'Plans that name no stage, so no bar counts them: Alpha, Beta, plan-c');
  } finally { v.dispose(); }
});

test('one plan not attached draws the singular wording 1 plan not attached', async () => {
  const v = await shown(withPlans([{ planId: 'plan-a', name: 'Alpha' }]));
  try {
    assert.equal(v.$('[data-role="not-attached"]').textContent, '1 plan not attached');
  } finally { v.dispose(); }
});

test('an empty list and a snapshot without the key draw no not-attached element', async () => {
  const empty = await shown(withPlans([]));
  try {
    assert.equal(empty.$('[data-role="not-attached"]'), null);
  } finally { empty.dispose(); }
  const absent = await shown(fixture('marked-two.json'));
  try {
    assert.equal(absent.$('[data-role="not-attached"]'), null);
  } finally { absent.dispose(); }
});

test('the count shown is the length of the list, for two different lists (2 and 5)', async () => {
  const two = [{ planId: 'p1', name: 'One' }, { planId: 'p2', name: 'Two' }];
  const five = [1, 2, 3, 4, 5].map(i => ({ planId: `p${i}`, name: `Plan ${i}` }));
  const a = await shown(withPlans(two));
  try {
    assert.equal(a.$('[data-role="not-attached"]').textContent, '2 plans not attached');
  } finally { a.dispose(); }
  const b = await shown(withPlans(five));
  try {
    assert.equal(b.$('[data-role="not-attached"]').textContent, '5 plans not attached');
  } finally { b.dispose(); }
});
