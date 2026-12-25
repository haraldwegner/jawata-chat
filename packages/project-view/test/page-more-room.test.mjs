// r6-T2 (28i R1.2-3 round 6): the ⋯ of a row takes its own room. The button has its own box in em, no vertical padding and
// a line height of 1; the row line reserves room for it on the right; the button is no taller than one text line; and the
// wrap keeps its place on the row's first line at the right end. jsdom has no layout, so these read inline styles only.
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

const SNAPSHOTS = ['release-states.json', 'closed-startup-missing.json', 'stages-28h-bugfixes.json'];
const WIDTHS = [300, 350];

/** The value of one property in the element's own style attribute, '' when it has none. */
const css = (el, prop) => {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(el.getAttribute('style') ?? '');
  return m ? m[1].trim() : '';
};

/** A value in em as a number, NaN when it is not given in em. */
const em = (value) => {
  const m = /^(-?\d*\.?\d+)em$/.exec(value);
  return m ? Number(m[1]) : NaN;
};

/** Whether a value is zero, with or without a unit. */
const isZero = (value) => /^(0|0px|0em)$/.test(value);

/** Draws a snapshot at the given side-bar width and returns every row-menu-wrap with its button and row line. */
async function menusOf(name, width) {
  const container = document.createElement('div');
  container.style.width = `${width}px`;
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot: fixture(name), onCommand() {}, onOpen() {} }));
  });
  const menus = [...container.querySelectorAll('[data-role="row-menu-wrap"]')].map((wrap) => ({
    wrap,
    button: wrap.querySelector('button'),
    line: wrap.parentElement,
  }));
  const dispose = () => { act(() => root.unmount()); container.remove(); };
  return { menus, dispose };
}

/** Runs a check over every menu of every snapshot at every width; it fails naming the snapshot and width. */
async function everyMenu(check) {
  let seen = 0;
  for (const name of SNAPSHOTS) {
    for (const width of WIDTHS) {
      const { menus, dispose } = await menusOf(name, width);
      try {
        for (const menu of menus) {
          seen += 1;
          check(menu, `${name} at ${width} px`);
        }
      } finally {
        dispose();
      }
    }
  }
  assert.ok(seen > 0, 'no row-menu-wrap was drawn in any snapshot: the test would pass vacuously');
}

test('(1) every ⋯ button has its own box in em, no vertical padding and a line height of 1', async () => {
  await everyMenu(({ button }, where) => {
    assert.ok(button, `a row-menu-wrap without a button (${where})`);
    const width = em(css(button, 'width'));
    const height = em(css(button, 'height'));
    assert.ok(Number.isFinite(width), `the ⋯ width is not an explicit em value, got "${css(button, 'width')}" (${where})`);
    assert.ok(Number.isFinite(height), `the ⋯ height is not an explicit em value, got "${css(button, 'height')}" (${where})`);
    const top = css(button, 'padding-top') || css(button, 'padding');
    const bottom = css(button, 'padding-bottom') || css(button, 'padding');
    assert.ok(isZero(top) && isZero(bottom), `the ⋯ has vertical padding (top "${top}", bottom "${bottom}") (${where})`);
    assert.equal(css(button, 'line-height'), '1', `the ⋯ line height is not 1 (${where})`);
  });
});

test('(2) every row line that holds a ⋯ keeps padding-right of at least the button width plus 0.2 em', async () => {
  await everyMenu(({ button, line }, where) => {
    const width = em(css(button, 'width'));
    const reserved = em(css(line, 'padding-right'));
    assert.ok(Number.isFinite(reserved), `the row line's padding-right is not in em, got "${css(line, 'padding-right')}" (${where})`);
    assert.ok(reserved >= width + 0.2,
      `the row line reserves ${reserved} em on the right, less than the ⋯ width ${width} em plus 0.2 em (${where})`);
  });
});

test('(3) the ⋯ button is not taller than 1.2 em, one text line of its row', async () => {
  await everyMenu(({ button }, where) => {
    const height = em(css(button, 'height'));
    assert.ok(Number.isFinite(height) && height <= 1.2,
      `the ⋯ height is ${css(button, 'height')}, more than 1.2 em (${where})`);
  });
});

test('(4) the ⋯ wrap keeps its place: absolute, top 0, right 0, on the first line at the right end', async () => {
  await everyMenu(({ wrap }, where) => {
    assert.equal(css(wrap, 'position'), 'absolute', `the ⋯ wrap is not position absolute (${where})`);
    assert.ok(isZero(css(wrap, 'top')), `the ⋯ wrap top is "${css(wrap, 'top')}", not 0 (${where})`);
    assert.ok(isZero(css(wrap, 'right')), `the ⋯ wrap right is "${css(wrap, 'right')}", not 0 (${where})`);
  });
});
