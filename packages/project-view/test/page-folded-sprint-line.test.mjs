// T2a (28i R1.2-3 round 4): a folded sprint draws only its own line; unfolding draws its document rows again.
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

/** The parts a folded sprint must not draw. */
const FOLDED_AWAY = ['phases', 'phase', 'document-more', 'unread', 'other-headings', 'stages-count', 'progress', 'loose-stages'];

for (const fixtureName of ['stages-28h-bugfixes.json', 'closed-startup-missing.json']) {
  test(`a folded sprint draws only its own line, and unfolding draws its document rows again (${fixtureName})`, async () => {
    const v = await drawWith(fixture(fixtureName));
    try {
      const count = v.$$('[data-role="fold-sprint"]').length;
      assert.ok(count > 0, 'the fixture has at least one open sprint to fold');
      for (let i = 0; i < count; i++) {
        const button = v.$$('[data-role="fold-sprint"]')[i];
        const section = button.closest('section');
        assert.ok(section, 'the sprint is drawn in a section');
        const phasesBefore = section.querySelectorAll('[data-role="phase"]').length;

        await v.click(button);
        const folded = v.$$('[data-role="fold-sprint"]')[i].closest('section');
        assert.ok(folded.querySelector('[data-role="sprint-head"]'), 'the folded sprint keeps its head');
        for (const role of FOLDED_AWAY) {
          assert.equal(folded.querySelector(`[data-role="${role}"]`) === null, true, `a folded sprint draws no ${role}`);
        }

        await v.click(v.$$('[data-role="fold-sprint"]')[i]);
        const unfolded = v.$$('[data-role="fold-sprint"]')[i].closest('section');
        assert.equal(unfolded.querySelectorAll('[data-role="phase"]').length, phasesBefore, 'unfolding draws the phase rows again');
      }
    } finally {
      v.dispose();
    }
  });
}
