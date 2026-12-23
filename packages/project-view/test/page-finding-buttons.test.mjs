// The page answers a finding with its own buttons: the See-live row and a BUILT finding hold Seen live, which sends a fixed word; an OPEN finding holds Close with a text field for the person's words, and sends nothing while the words are empty.
import { JSDOM } from 'jsdom';
import { createElement } from 'react';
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

const { createRoot } = await import('react-dom/client');
const { act } = await import('react');
const { ProjectPage } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

// A stub source: it answers snapshot() with the snapshot it holds and records every command and prompt.
function stubSource(snapshot, answers = []) {
  const state = { snapshot, commands: [], prompts: [], listeners: new Set(), answers: [...answers] };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) {
      state.commands.push(command);
      const next = state.answers.length > 0 ? state.answers.shift() : { ok: true };
      if (next instanceof Error) { return Promise.reject(next); }
      return Promise.resolve(next);
    },
    open() {},
  };
  const notify = () => { for (const listener of [...state.listeners]) { listener(); } };
  return { source, state, notify };
}

async function mount(source) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(ProjectPage, { source })); });
  await flush();
  return {
    container,
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

// Types into a controlled text field the way a person does: the value is set and an input event is sent.
async function typeInto(input, text) {
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setValue.call(input, text);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
}

async function click(button) {
  await act(async () => { button.click(); });
  await flush();
}

const SEEN_WORDS = 'seen live on the project page';
const findingLi = (page, id) => page.$(`[data-role="finding"][data-finding="${id}"]`);

test('a click on the Seen live button of the See-live row of finding f2 sends finding_seen_live once', async () => {
  const { source, state } = stubSource(fixture('findings.json'));
  const page = await mount(source);
  try {
    const row = page.$('[data-role="waiting-row"][data-kind="seeLive"][data-finding="f2"]');
    assert.ok(row, 'the See-live row of f2 is drawn');
    const button = row.querySelector('[data-role="finding-seen-live"]');
    assert.ok(button, 'the row holds a Seen live button');
    assert.equal(button.textContent, 'Seen live', 'its label');
    await click(button);
    assert.deepEqual(state.commands, [{ name: 'finding_seen_live', arguments: { sprint: '28j', finding: 'f2', words: SEEN_WORDS } }], 'one finding_seen_live command with the sprint, the finding and the fixed words');
  } finally {
    page.unmount();
  }
});

test('the BUILT finding f2 holds its own Seen live button; the OPEN f1 and the SEEN_LIVE f3 hold none', async () => {
  const { source, state } = stubSource(fixture('findings.json'));
  const page = await mount(source);
  try {
    const button = findingLi(page, 'f2')?.querySelector('[data-role="finding-seen-live"]');
    assert.ok(button, 'the BUILT finding f2 holds a Seen live button');
    await click(button);
    assert.deepEqual(state.commands, [{ name: 'finding_seen_live', arguments: { sprint: '28j', finding: 'f2', words: SEEN_WORDS } }], 'the click sends the same finding_seen_live command');
    assert.equal(findingLi(page, 'f1')?.querySelector('[data-role="finding-seen-live"]') ?? null, null, 'the OPEN finding f1 holds no Seen live button');
    assert.equal(findingLi(page, 'f3')?.querySelector('[data-role="finding-seen-live"]') ?? null, null, 'the SEEN_LIVE finding f3 holds no Seen live button');
  } finally {
    page.unmount();
  }
});

test('the OPEN finding f1 holds Close and a text field: Close sends nothing while the words are empty or spaces, and after typing sends finding_close once', async () => {
  const { source, state } = stubSource(fixture('findings.json'));
  const page = await mount(source);
  try {
    const fieldOf = () => findingLi(page, 'f1')?.querySelector('[data-role="finding-close-words"]');
    const closeOf = () => findingLi(page, 'f1')?.querySelector('[data-role="finding-close"]');
    assert.ok(fieldOf(), 'the OPEN finding f1 holds a text field');
    assert.ok(closeOf(), 'the OPEN finding f1 holds a Close button');
    assert.equal(closeOf().textContent, 'Close', 'the Close label');

    await click(closeOf());
    assert.equal(state.commands.length, 0, 'empty words send nothing');

    await typeInto(fieldOf(), '   ');
    await click(closeOf());
    assert.equal(state.commands.length, 0, 'spaces-only words send nothing');

    await typeInto(fieldOf(), 'I checked it by hand');
    assert.equal(fieldOf().value, 'I checked it by hand', 'the field holds the typed words after typing');
    await flush();
    assert.equal(fieldOf().value, 'I checked it by hand', 'the field still holds the typed words after one flush');
    assert.equal(closeOf().closest('[data-role="finding"]').getAttribute('data-finding'), 'f1', 'the Close button belongs to finding f1, as the field does');
    await click(closeOf());
    assert.deepEqual(state.commands, [{ name: 'finding_close', arguments: { sprint: '28j', finding: 'f1', words: 'I checked it by hand' } }], 'one finding_close with the sprint, the finding and the typed words');

    assert.equal(findingLi(page, 'f2')?.querySelector('[data-role="finding-close"]') ?? null, null, 'the BUILT finding f2 holds no Close button');
    assert.equal(findingLi(page, 'f3')?.querySelector('[data-role="finding-close"]') ?? null, null, 'the SEEN_LIVE finding f3 holds no Close button');
  } finally {
    page.unmount();
  }
});
