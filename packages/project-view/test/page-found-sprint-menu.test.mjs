// T3 (R1.2-3): a found sprint draws its name line and a ⋯ menu whose entry Take into the record → chat asks Import <name>? and then sends import_sprint once.
// It draws no found-phases, no found-unplaced, no found-documents and no close-found-sprint.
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
    $$: (selector) => [...container.querySelectorAll(selector)],
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('T3: a found sprint draws its name line and a ⋯ menu; choosing Take into the record → chat asks Import <name>? and then sends import_sprint once', async () => {
  const sent = [];
  const v = await drawWith(fixture('import-found.json'), { onCommand: (c) => sent.push(c) });
  try {
    const found = v.$('[data-role="found-sprint"]');
    assert.ok(found, 'the page draws a found sprint');
    const name = found.querySelector('span').textContent;
    assert.ok(name, 'the found sprint keeps its name line');
    assert.ok(v.$('[data-role="found-phases"]') === null, 'no found-phases list');
    assert.ok(v.$('[data-role="found-unplaced"]') === null, 'no found-unplaced list');
    assert.ok(v.$('[data-role="found-documents"]') === null, 'no found-documents list');
    assert.ok(v.$('[data-role="close-found-sprint"]') === null, 'no close-found-sprint button');
    const more = [...found.querySelectorAll('button')].find(b => b.textContent === '⋯');
    assert.ok(more, 'the found sprint holds a ⋯ menu');
    await act(async () => { found.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    const entry = [...v.container.querySelectorAll('button')].find(b => b.textContent === 'Take into the record → chat');
    assert.ok(entry, 'the menu holds the entry Take into the record → chat');
    await act(async () => { entry.click(); });
    assert.ok(v.$('[data-role="ask"]') || v.container.textContent.includes(`Import ${name}?`), 'choosing it asks Import <name>?');
    assert.equal(sent.length, 0, 'choosing it sends nothing until the question is confirmed');
    const confirm = [...v.container.querySelectorAll('button')].find(b => b.textContent === 'Confirm');
    assert.ok(confirm, 'the question has a Confirm');
    await act(async () => { confirm.click(); });
    assert.equal(sent.length, 1, 'Confirm sends one command');
    assert.equal(sent[0].name, 'import_sprint', 'the command is import_sprint');
    assert.equal(sent[0].arguments.sprint, name, 'the command names the found sprint');
  } finally { v.dispose(); }
});
