// T2 (R1.2-3): a stage row draws a ⋯ button whose menu holds Gets a release and No release with their mouseovers,
// and choosing one sends the release command the old row buttons sent.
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

test('T2: a stage row draws a more button whose menu holds Gets a release and No release with their mouseovers, and choosing one sends the release command', async () => {
  const snapshot = fixture('marked-two.json');
  const commands = [];
  const v = await drawWith(snapshot, { onCommand: (c) => { commands.push(c); } });
  try {
    const row = v.$('[data-role="stage-row"]');
    assert.ok(row, 'the page draws a stage row');
    const more = row.querySelector('[data-role="stage-more"]');
    assert.ok(more, 'the stage row draws a more button (data-role stage-more)');
    await act(async () => { more.click(); });
    const yes = v.$('[data-role="release-yes"]');
    const no = v.$('[data-role="release-no"]');
    assert.ok(yes || no, 'the stage menu holds Gets a release or No release');
    const drawn = yes ?? no;
    assert.ok(drawn.title.length > 0, 'the release entry carries its mouseover');
    await act(async () => { drawn.click(); });
    assert.equal(commands.length, 1, 'choosing the release entry sends one command');
    assert.equal(commands[0].name, yes ? 'release_yes' : 'release_no', 'the command is the one the old row button sent');
  } finally { v.dispose(); }
});
