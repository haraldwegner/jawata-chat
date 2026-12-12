// 28h-bugfixes 28hb-96 (1b H9; his words: "they don't unfold and show agent models", "The dropdown here doesn't work"): the agent and
// model menu of the Agent Control is SEEN, not only present in the page. The other tests run in a DOM that has no layout, so they found the
// menu's rows while a line that hides what overflows it cut the whole menu off in his window. Here a real browser lays the page out, and
// each row of an open menu must be the element under its own middle point. 28hb-97 is measured the same way: the colours a person sees.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeDom, viewOn } from './dom.mjs';
import { hireUpdates, post, ready } from './agents-shared.mjs';

after(closeDom);

/** A browser that lays a page out, on this machine; none where the list finds nothing, and the tests then say they did not run. */
const BROWSER = [process.env.JAWATA_TEST_BROWSER, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe']
  .find(path => path && existsSync(path));
const needsABrowser = { skip: BROWSER ? false : 'no browser that lays a page out is installed here' };

/**
 * Run in the laid-out page. For every row of every open menu: whether the row is what a click on its middle would reach. And the colours of
 * the Stop all button beside the colour of the panel's plain text.
 */
const MEASURE = `
  const menuBox = document.querySelector('.brain-menu')?.getBoundingClientRect() ?? null;
  const rows = [...document.querySelectorAll('.brain-menu [role="option"]')].map(row => {
    const box = row.getBoundingClientRect();
    const middle = box.top + box.height / 2;
    const inMenu = !!menuBox && middle >= menuBox.top && middle <= menuBox.bottom;
    const reached = document.elementFromPoint(box.left + box.width / 2, middle);
    return { text: row.textContent, scrolledOut: !inMenu, seen: inMenu && !!reached && (reached === row || row.contains(reached)), top: Math.round(box.top), height: Math.round(box.height) };
  });
  const stopAll = document.querySelector('.hire-stop-all');
  const plain = document.querySelector('.agents-title');
  const colours = stopAll && plain ? { label: getComputedStyle(stopAll).color, border: getComputedStyle(stopAll).borderTopColor, text: getComputedStyle(plain).color } : null;
  const out = document.createElement('pre');
  out.id = 'jawata-measure';
  const menu = menuBox && { top: Math.round(menuBox.top), bottom: Math.round(menuBox.bottom) };
  out.textContent = encodeURIComponent(JSON.stringify({ menu, rows, colours }));
  document.body.appendChild(out);
`;

/** The page as it stands, laid out by the browser in a panel as wide as his: what {@link MEASURE} found in it. */
function measuredInABrowser() {
  const folder = mkdtempSync(join(tmpdir(), 'jawata-menu-seen-'));
  try {
    const page = join(folder, 'page.html');
    writeFileSync(page, '<!doctype html>' + document.documentElement.outerHTML.replace('</body>', `<script>${MEASURE}</script></body>`));
    const laidOut = execFileSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-sandbox', `--user-data-dir=${join(folder, 'profile')}`,
      '--window-size=780,700', '--virtual-time-budget=1500', '--dump-dom', 'file://' + page], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const measured = /<pre id="jawata-measure">([^<]*)<\/pre>/.exec(laidOut);
    assert.ok(measured, 'the browser did not run the measurement');
    return JSON.parse(decodeURIComponent(measured[1]));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test('a hire\'s agent and model menu, once opened, shows every one of its rows', needsABrowser, async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, hireUpdates[0]);
    await v.click(v.$('.hire[data-plan-id="p-pm"] .brain-btn'));
    await v.settle(() => v.$$('.brain-item').length > 0);
    const { rows } = measuredInABrowser();
    assert.equal(rows.length, 4, 'the menu holds one row for each model the engine offers: ' + JSON.stringify(rows));
    assert.deepEqual(rows.filter(row => !row.seen).map(row => row.text), [], 'rows of the open menu that a person cannot see or click: ' + JSON.stringify(rows));
  } finally { v.dispose(); }
});

test('the principal\'s agent and model menu, once opened, shows every one of its rows', needsABrowser, async () => {
  const v = await viewOn('R5', { role: 'agents' });
  try {
    await v.connect();
    await v.settle();
    await v.click(v.$('.hire.principal .brain-btn'));
    assert.ok(v.$('.brain-menu'), 'the menu is in the page');
    const { menu, rows } = measuredInABrowser();
    assert.ok(rows.length > 1, 'the menu holds the models the agent offers: ' + JSON.stringify(rows));
    const visible = rows.filter(row => !row.scrolledOut);
    assert.ok(visible.length >= 3, 'at least three rows lie inside the menu\'s visible area: ' + JSON.stringify({ menu, rows }));
    assert.deepEqual(visible.filter(row => !row.seen).map(row => row.text), [], 'rows inside the menu\'s visible area that a person cannot click: ' + JSON.stringify({ menu, rows }));
  } finally { v.dispose(); }
});

test('with the menu closed the line of figures is still one line, cut with an ellipsis and not wrapped', needsABrowser, async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, hireUpdates[0]);
    const { rows } = measuredInABrowser();
    assert.deepEqual(rows, [], 'CONTROL: no menu is open, so no row is measured');
    assert.ok(v.$('.hire[data-plan-id="p-pm"] .hire-figures > .hire-figures-rest'), 'the figures after the control are in the span that is cut');
    assert.ok(v.$('.hire[data-plan-id="p-pm"] .hire-figures > .brain-wrap'), 'and the control stands beside that span, outside what is cut');
  } finally { v.dispose(); }
});

test('28hb-97: Stop all has a red border and its label is the colour of the panel\'s plain text', needsABrowser, async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, hireUpdates[0]);
    assert.ok(v.$('.principal .hire-stop-all'), 'Stop all is shown once an agent was hired');
    const { colours } = measuredInABrowser();
    assert.ok(colours, 'the browser found the button and the plain text');
    assert.equal(colours.label, colours.text, 'the label is not the colour of the plain text: ' + JSON.stringify(colours));
    assert.notEqual(colours.border, colours.text, 'the border is not set apart from the text: ' + JSON.stringify(colours));
    assert.equal(colours.border, 'rgb(217, 65, 65)', 'the border is not the red the view falls back to where the host names none: ' + JSON.stringify(colours));
  } finally { v.dispose(); }
});
