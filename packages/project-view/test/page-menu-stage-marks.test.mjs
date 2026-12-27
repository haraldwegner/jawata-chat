// R1.2-3 (ruling 2026-12-24): the stage menu holds Mark to be done on an unmarked row and Unmark on a marked row, each with its mouseover;
// choosing one sends only the mark or unmark command and no run command.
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
  const state = { snapshot, commands: [], prompts: [], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) { state.listeners.add(listener); return () => { state.listeners.delete(listener); }; },
    command(command) { state.commands.push(command); return Promise.resolve({ ok: true }); },
    open() {},
  };
  return { source, state };
}

async function mount(source) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source })); });
  await flush();
  return {
    container,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    row: (id) => container.querySelector(`[data-role="stage-row"][data-stage-id="${id}"]`),
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

test('R1.2-3: the stage menu holds Mark to be done on an unmarked row and Unmark on a marked row, each with its mouseover, and choosing one sends only that command', async () => {
  const { source, state } = stubSource(fixture('marked-two.json'));
  const v = await mount(source);
  try {
    const marked = v.$$('[data-role="stage-row"]').find(r => r.getAttribute('data-marked') === 'true');
    const unmarked = v.$$('[data-role="stage-row"]').find(r => r.getAttribute('data-marked') === null);
    assert.ok(marked && unmarked, 'the fixture holds a marked and an unmarked stage row');

    await v.click(unmarked.querySelector('[data-role="stage-more"]'));
    const markEntry = unmarked.querySelector('[data-role="mark-entry"]');
    assert.ok(markEntry, 'an unmarked row menu holds Mark to be done');
    assert.equal(markEntry.textContent, 'Mark to be done');
    assert.equal(markEntry.title, `Marks ${unmarked.dataset.stageId} to be done. Marking only selects: nothing starts until you run the marked stages. The mark is kept in the engine's record of the plan, not in this view, so every editor shows the same mark.`);
    assert.ok(unmarked.querySelector('[data-role="unmark-entry"]') === null, 'an unmarked row menu holds no Unmark');
    await v.click(markEntry);
    assert.deepEqual(state.commands, [{ name: 'mark', arguments: { sprint: '28j', stage: unmarked.dataset.stageId } }], 'Mark to be done sends only the mark command');

    await v.click(marked.querySelector('[data-role="stage-more"]'));
    const unmarkEntry = marked.querySelector('[data-role="unmark-entry"]');
    assert.ok(unmarkEntry, 'a marked row menu holds Unmark');
    assert.equal(unmarkEntry.textContent, 'Unmark');
    assert.equal(unmarkEntry.title, `Takes the mark off ${marked.dataset.stageId}.`);
    assert.ok(marked.querySelector('[data-role="mark-entry"]') === null, 'a marked row menu holds no Mark to be done');
    await v.click(unmarkEntry);
    assert.deepEqual(state.commands.slice(1), [{ name: 'unmark', arguments: { sprint: '28j', stage: marked.dataset.stageId } }], 'Unmark sends only the unmark command');
    assert.ok(state.commands.every(c => c.name !== 'run'), 'no run command is sent');
  } finally { v.unmount(); }
});
