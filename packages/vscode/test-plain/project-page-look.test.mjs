// The Jawata Project Manager's page takes its look from the chat's one stylesheet (28i R1.1 page repair P2, ledger row 28i-UX-2).
// Until 0.2.30 the page loaded no style at all: its html carried one script, its entry a margin reset, so every button was the
// browser's bare button and nothing followed the editor's theme ("This is fucking ugly.").
// The built bundle (dist/project-webview.js) is run in a page with no vscode host and answered as the bridge answers it; then the
// laid-out page is read: which stylesheets it holds, and which rules reach each of its buttons.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { CHAT_CSS, STYLE_SCOPE } from '@jawata/chat-view/styles';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const bundle = fs.readFileSync(path.join(root, 'dist', 'project-webview.js'), 'utf8');
const fixtureDir = path.resolve(root, '..', 'project-view', 'test', 'fixtures');
const fixtures = fs.readdirSync(fixtureDir).filter(name => name.endsWith('.json')).sort();

/** The margin reset an entry of ours puts first: the editor gives a webview page a margin of its own. */
const RESET = 'html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; }';

/** What a button must be given by a rule, or it keeps the browser's own: its font, its colour, its ground and its edge. */
const A_BUTTONS_LOOK = ['font', 'color', 'background', 'border'];

const until = async (met, what) => {
  for (let i = 0; i < 150; i++) {
    if (met()) { return; }
    await new Promise(r => setTimeout(r, 20));
  }
  assert.fail(`never happened: ${what}`);
};

/** Runs the bundle in a page and answers its first snapshot request with `answer` (a snapshot, or an error as the bridge sends one). */
async function laidOut(answer) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const sent = [];
  dom.window.acquireVsCodeApi = () => ({ postMessage: m => { sent.push(m); } });
  dom.window.eval(bundle);
  await until(() => sent.some(m => m.type === 'snapshot' && m.id === 1), 'the page asks for the snapshot');
  dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { type: 'snapshot', id: 1, ...answer } }));
  const page = dom.window.document;
  return {
    page,
    until,
    $: selector => page.querySelector(selector),
    buttons: () => [...page.querySelectorAll('button')],
    close: () => dom.window.close(),
  };
}

/** [selector, names of the properties it declares] of each plain rule in the stylesheets the page holds. */
function rulesOf(page) {
  const css = [...page.querySelectorAll('style')].map(s => s.textContent).join('\n')
    .replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, '');
  const rules = [];
  for (const match of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const declared = match[2].split(';').map(d => d.split(':')[0].trim()).filter(name => name !== '');
    for (const selector of match[1].split(',').map(s => s.trim())) { rules.push([selector, declared]); }
  }
  return rules;
}

/** The properties the page's rules give this element as it stands (no rule of a state such as :hover counts). */
function givenTo(element, rules) {
  const given = new Set();
  for (const [selector, declared] of rules) {
    if (selector.includes(':')) { continue; }
    if (element.matches(selector)) { for (const name of declared) { given.add(name); } }
  }
  return given;
}

const say = button => `"${button.textContent}"${button.dataset.role ? ` (${button.dataset.role})` : ''}`;

/** The buttons of the page that keep the browser's own look: those no rule gives a font, a colour, a ground and an edge. */
function bareButtons(v) {
  const rules = rulesOf(v.page);
  return v.buttons().filter(b => A_BUTTONS_LOOK.some(name => !givenTo(b, rules).has(name))).map(say);
}

describe('the Jawata Project Manager\'s page takes the chat\'s stylesheet', () => {
  it('its entry installs the chat\'s stylesheet, whole and once, and puts the stylesheet\'s scope on the page\'s root', async () => {
    const v = await laidOut({ snapshot: JSON.parse(fs.readFileSync(path.join(fixtureDir, 'empty.json'), 'utf8')) });
    try {
      const styles = [...v.page.querySelectorAll('style')].map(s => s.textContent);
      assert.equal(styles.filter(text => text === CHAT_CSS).length, 1, `the chat's stylesheet is in the page ${styles.filter(text => text === CHAT_CSS).length} times`);
      assert.ok(v.$('#root').classList.contains(STYLE_SCOPE), `the root carries the class ${STYLE_SCOPE}`);
    } finally { v.close(); }
  });

  it('the page carries no style of its own: besides the chat\'s stylesheet it holds only the margin reset, which the chat\'s entry puts too', async () => {
    const v = await laidOut({ snapshot: JSON.parse(fs.readFileSync(path.join(fixtureDir, 'stages-28h-bugfixes.json'), 'utf8')) });
    try {
      await v.until(() => v.$('.project-view') !== null, 'the page draws the snapshot');
      const others = [...v.page.querySelectorAll('style')].map(s => s.textContent).filter(text => text !== CHAT_CSS);
      assert.deepEqual(others, [RESET]);
      assert.ok(fs.readFileSync(path.join(root, 'src', 'webview', 'main.ts'), 'utf8').includes(RESET), 'the chat\'s entry puts the same reset');
    } finally { v.close(); }
  });
});

describe('on the laid-out page no button has the browser\'s own look', () => {
  for (const name of fixtures) {
    it(`${name}: every button is given its font, its colour, its ground and its edge by the stylesheet`, async () => {
      const v = await laidOut({ snapshot: JSON.parse(fs.readFileSync(path.join(fixtureDir, name), 'utf8')) });
      try {
        await v.until(() => v.$('.project-view') !== null, `${name}: the page draws the snapshot`);
        assert.ok(v.buttons().length >= 1, `${name}: the page draws buttons`);
        assert.deepEqual(bareButtons(v), []);
      } finally { v.close(); }
    });
  }

  // The click is made the moment the page has drawn, with no wait: until 0.2.30 such a click opened nothing. The page ended its open
  // question in an effect that ran after each draw, and that effect also ended a question opened between the draw and itself, so the
  // first click on a freshly drawn page seemed to do nothing and only the second one asked (found by this test, 28i R1.1 page repair).
  // Round 2 removed the Close sprint button, so the click is made on the top run button, drawn when stages are marked.
  it('a click made the moment the page has drawn opens its question, in the top place, where the run button is, and its Confirm and Cancel are given their look too', async () => {
    const v = await laidOut({ snapshot: JSON.parse(fs.readFileSync(path.join(fixtureDir, 'marked-two.json'), 'utf8')) });
    try {
      await v.until(() => v.$('[data-role="run-marked"]') !== null, 'the page draws the run button for the marked stages');
      v.$('[data-role="run-marked"]').click();
      await v.until(() => v.$('[data-role="confirm-question"]') !== null, 'the question opens on the first click');
      assert.ok(v.$('[data-role="top-run"] [data-role="cancel-question"]') !== null, 'the question is in the top place, with its Cancel');
      assert.deepEqual(bareButtons(v), []);
    } finally { v.close(); }
  });

  it('the Try again of a project that could not be read is given its look too', async () => {
    const v = await laidOut({ error: 'the engine is not reachable' });
    try {
      await v.until(() => v.$('[role="alert"] button') !== null, 'the page says it could not read the project');
      assert.deepEqual(bareButtons(v), []);
    } finally { v.close(); }
  });
});
