// The Comments screen: no React key warning. This file holds one test, the only mount of its process, so React's once-per-process warning is not spent before the spy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = fs.readFileSync(path.join(here, 'fixtures', 'callouts.md'), 'utf8');
const { applyEdit, comment, suggestChange } = await import('../dist/comments-model.js');

// The five-mark text of the fixture: a comment, a suggested change (removal then addition), the hand-typed addition and removal.
function fiveMarkText() {
  const s1 = 'The first sentence gets a comment made with the command.';
  const commentEnd = fixture.indexOf(s1) + s1.length - 1;
  const afterComment = applyEdit(fixture, comment(commentEnd, 'shorten this'));
  const start = afterComment.indexOf('an old name');
  const end = start + 'an old name'.length;
  return applyEdit(afterComment, suggestChange(afterComment, start, end, 'a new name'));
}

// ---- the screen on a jsdom page and a fake host ----
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();

const { mountScreen } = await import('../dist/index.js');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, what) {
  for (let i = 0; i < 300; i++) {
    if (check()) { return; }
    await sleep(10);
  }
  assert.fail(`timed out waiting for: ${what}`);
}

function fileHost({ writeError = null } = {}) {
  const host = {
    text: fiveMarkText(),
    calls: { openDialog: [], readDocument: [], writeDocument: [] },
    theme: () => 'light',
    openDialog: async (options) => { host.calls.openDialog.push(options); return '/docs/callouts.md'; },
    readDocument: async (p) => { host.calls.readDocument.push(p); return host.text; },
    writeDocument: async (p, text, expected) => {
      host.calls.writeDocument.push([p, text, expected]);
      if (writeError) { throw writeError; }
      host.text = text;
      return null;
    },
  };
  return host;
}

async function withScreen(host, body) {
  const el = document.createElement('div');
  document.body.append(el);
  const handle = mountScreen(el, host, 'comments');
  try {
    await body(el, handle);
  } finally {
    handle.unmount();
  }
}

const openButton = (el) => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Open…');

async function openFile(el) {
  await until(() => openButton(el), 'the Open button');
  openButton(el).click();
  await until(() => el.querySelector('.comments-doc'), 'the document');
}

test('mounting and opening the five-mark text prints no React warning about keys', async () => {
  const seen = [];
  const original = console.error;
  console.error = (...args) => { seen.push(args); };
  try {
    const host = fileHost();
    await withScreen(host, async (el) => {
      await openFile(el);
      await sleep(30);
    });
  } finally {
    console.error = original;
  }
  assert.equal(seen.filter((args) => String(args[0]).includes('key')).length, 0);
});
