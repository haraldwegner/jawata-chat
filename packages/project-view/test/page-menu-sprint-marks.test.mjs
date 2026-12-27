// T3 (R1.2-3): the sprint menu holds Mark the whole sprint to be done while a stage is unmarked.
// Choosing it sends only the mark command with the sprint; no mark-sprint check box is drawn.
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

test('T3: the sprint menu offers Mark the whole sprint to be done while a stage is unmarked, with its title, and choosing it sends only mark with the sprint', async () => {
  const sent = [];
  const v = await drawWith(fixture('marked-two.json'), { onCommand: (c) => sent.push(c) });
  try {
    const head = v.$('[data-role="sprint-head"]');
    await act(async () => { head.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    const menu = v.$('[data-role="sprint-menu"]');
    assert.ok(menu, 'the sprint menu opens');
    const mark = [...menu.querySelectorAll('button')].find(b => b.textContent === 'Mark the whole sprint to be done');
    assert.ok(mark, 'the sprint menu holds Mark the whole sprint to be done while a stage is unmarked');
    assert.ok(mark.title.startsWith('Marks every open stage of '), 'the entry carries its title');
    await act(async () => { mark.click(); });
    assert.equal(sent.length, 1, 'choosing the entry sends one command');
    assert.equal(sent[0].name, 'mark', 'the command is mark');
    assert.equal(sent[0].arguments.sprint, head.closest('[data-role="sprint"]').getAttribute('data-sprint'), 'the command names the sprint');
    assert.ok(v.$('[data-role="mark-sprint"]') === null, 'no mark-sprint check box is drawn');
  } finally { v.dispose(); }
});
