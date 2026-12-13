// The project page scrolls: its root element carries the scroll rule, and no inner element does, so a nested list cannot trap the wheel.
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

const pageRoot = (v) => v.container.querySelector('.project-view');

test('the root element of the drawn page scrolls: overflow-y auto, height 100vh, box-sizing border-box', async () => {
  const v = await shown(fixture('stages-28h-bugfixes.json'));
  try {
    const root = pageRoot(v);
    assert.ok(root !== null, 'the page has a .project-view root');
    assert.equal(root.style.overflowY === 'auto', true, 'root overflow-y is auto');
    assert.equal(root.style.height === '100vh', true, 'root height is 100vh');
    assert.equal(root.style.boxSizing === 'border-box', true, 'root box-sizing is border-box');
  } finally { v.dispose(); }
});

test('the empty page and the page with the Not in the record yet list carry the same scroll rule on the root', async () => {
  for (const name of ['empty.json', 'import-found.json']) {
    const v = await shown(fixture(name));
    try {
      const root = pageRoot(v);
      assert.ok(root !== null, `${name}: the page has a .project-view root`);
      assert.equal(root.style.overflowY === 'auto', true, `${name}: root overflow-y is auto`);
      assert.equal(root.style.height === '100vh', true, `${name}: root height is 100vh`);
      assert.equal(root.style.boxSizing === 'border-box', true, `${name}: root box-sizing is border-box`);
    } finally { v.dispose(); }
  }
});

test('exactly one element of the drawn page has overflow-y auto, and it is the root', async () => {
  const v = await shown(fixture('stages-28h-bugfixes.json'));
  try {
    const scrolling = [...v.container.querySelectorAll('*')].filter(el => el.style.overflowY === 'auto');
    const names = scrolling.map(el => `${el.tagName.toLowerCase()}.${el.className}`).join(', ');
    assert.equal(scrolling.length, 1, `one scrolling element, found: ${names}`);
    assert.equal(scrolling[0].classList.contains('project-view'), true, `the scrolling element is the root, found: ${names}`);
  } finally { v.dispose(); }
});
