// 3.4a gate A: the popup of the input area is one component; its open class, headings, active row, click and notice are pinned here.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { closeDom } from './dom.mjs';
import { CandidatePopup } from '../dist/CandidatePopup.js';

after(closeDom);

const rowA = { key: 'alpha', name: '/alpha', description: 'first command', kind: 'command', heading: { label: 'Commands', what: 'commands of the session' } };
const rowB = { key: 'beta', name: '/beta', description: 'second command', kind: 'seat', heading: { label: 'Seats', what: 'engineering roles' } };
const plain = { key: 'gamma', name: '/gamma', description: 'third command' };

test('(a) open true renders slash-popup open; open false renders slash-popup without open', () => {
  const on = renderToStaticMarkup(createElement(CandidatePopup, { open: true, notice: null, rows: [], active: 0, onPick: () => {}, onHover: () => {} }));
  const off = renderToStaticMarkup(createElement(CandidatePopup, { open: false, notice: null, rows: [], active: 0, onPick: () => {}, onHover: () => {} }));
  assert.match(on, /class="slash-popup open"/);
  assert.match(off, /class="slash-popup"/);
  assert.doesNotMatch(off, /open/);
});

test('(b) a heading renders once before its row, with its label and title; only the active row carries active', () => {
  const html = renderToStaticMarkup(createElement(CandidatePopup, { open: true, notice: null, rows: [rowA, rowB], active: 1, onPick: () => {}, onHover: () => {} }));
  assert.equal((html.match(/class="slash-popup-group"/g) || []).length, 2);
  assert.match(html, /<div class="slash-popup-group" title="commands of the session">Commands<\/div>/);
  assert.match(html, /<div class="slash-popup-group" title="engineering roles">Seats<\/div>/);
  assert.equal((html.match(/slash-popup-item active/g) || []).length, 1);
  assert.match(html, /class="slash-popup-item active"[^>]*title="second command"/);
});

test('(c) a row without kind or heading has no cmd-kind and no heading; its title is its description; click picks its key; mouse-enter hovers its index', async () => {
  const html = renderToStaticMarkup(createElement(CandidatePopup, { open: true, notice: null, rows: [plain], active: 0, onPick: () => {}, onHover: () => {} }));
  assert.doesNotMatch(html, /cmd-kind/);
  assert.doesNotMatch(html, /slash-popup-group/);
  assert.match(html, /title="third command"/);

  const container = document.createElement('div');
  document.body.appendChild(container);
  const picked = [];
  const hovered = [];
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(CandidatePopup, { open: true, notice: null, rows: [rowA, plain], active: 0, onPick: k => picked.push(k), onHover: i => hovered.push(i) }));
  });
  const item = container.querySelectorAll('.slash-popup-item')[1];
  await act(async () => { item.click(); });
  await act(async () => { item.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true })); });
  assert.deepEqual(picked, ['gamma']);
  assert.deepEqual(hovered, [1]);
  await act(async () => { root.unmount(); });
  container.remove();
});

test('(d) a notice renders as a slash-popup-group line with that text and no row', () => {
  const html = renderToStaticMarkup(createElement(CandidatePopup, { open: true, notice: 'Nothing here.', rows: [], active: 0, onPick: () => {}, onHover: () => {} }));
  assert.match(html, /<div class="slash-popup-group">Nothing here\.<\/div>/);
  assert.doesNotMatch(html, /slash-popup-item/);
});
