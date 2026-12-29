// The sign-off words of a document step on the project page: a signed step draws, in its row, the last of its entries with his words, the way and the date.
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

// A stub source: it answers snapshot() with the snapshot it holds, records every command, prompt and open, and answers each command ok.
function stubSource(snapshot) {
  const state = { snapshot, commands: [], prompts: [], opened: [], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) { state.commands.push(command); return Promise.resolve({ ok: true }); },
    open(path) { state.opened.push(path); },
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
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    phase: (name) => container.querySelector(`[data-role="phase"][data-phase="${name}"]`),
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

const audit = (over = {}) => ({
  state: 'signed',
  text: 'audited, SIGN-OFF, round 2',
  against: 'spec.md at 3fa9c1d20b7e',
  file: null,
  hireId: 'h1',
  round: 2,
  overridable: false,
  ...over,
});

const phase = (name, over = {}) => ({ documentStep: name, state: 'DONE', document: `${name.toLowerCase()}.md`, documentMissing: false, ...over });

/** A copy of a snapshot as the engine wrote it before the audit rows: no `audit` on a phase or a stage, and no `lock` on a phase. */
function withoutAudits(snapshot) {
  const copy = structuredClone(snapshot);
  for (const sprint of copy.sprints) {
    for (const p of sprint.documentSteps) { delete p.audit; delete p.lock; }
    for (const st of sprint.stages) { delete st.audit; }
  }
  return copy;
}

/** The marked-two fixture with the first sprint's document steps replaced by `phases`. */
function snap(phases) {
  const s = withoutAudits(fixture('marked-two.json'));
  s.sprints[0].documentSteps = phases;
  return s;
}

const entries = (...list) => list;
const signOffs = (row) => [...row.querySelectorAll('[data-role="sign-off-entry"]')];

test('a SPEC row whose last entry carries words draws one sign-off entry with the words, the way and the date', async () => {
  const { source } = stubSource(snap([
    phase('SPEC', {
      entries: entries(
        { at: '2026-12-20T10:00:00Z', words: '', way: 'VIEW', document: 'spec.md', commit: 'c1', sha256: 's1' },
        { at: '2026-12-29T09:30:00Z', words: 'Sign-off from me!', way: 'CHAT', document: 'spec.md', commit: 'c2', sha256: 's2' },
      ),
    }),
    phase('PLAN'),
  ]));
  const v = await mount(source);
  try {
    const row = v.phase('SPEC');
    const found = signOffs(row);
    assert.equal(found.length, 1, 'one sign-off entry in the SPEC row');
    assert.equal(found[0].textContent, 'signed: "Sign-off from me!" in the chat, 2026-12-29');
  } finally { v.unmount(); }
});

test('a SPEC row whose only entry is a VIEW entry with empty words draws the dashboard sign-off without quotes', async () => {
  const { source } = stubSource(snap([
    phase('SPEC', {
      entries: entries({ at: '2026-12-20T10:00:00Z', words: '', way: 'VIEW', document: 'spec.md', commit: 'c1', sha256: 's1' }),
    }),
    phase('PLAN'),
  ]));
  const v = await mount(source);
  try {
    const found = signOffs(v.phase('SPEC'));
    assert.equal(found.length, 1, 'one sign-off entry in the SPEC row');
    assert.equal(found[0].textContent, 'signed in the dashboard, 2026-12-20');
  } finally { v.unmount(); }
});

test('a FILE entry with words draws the file sign-off with its words and its date', async () => {
  const { source } = stubSource(snap([
    phase('SPEC', {
      entries: entries({ at: '2026-11-29T08:00:00Z', words: 'Sign off', way: 'FILE', document: 'spec.md', commit: 'c3', sha256: 's3' }),
    }),
    phase('PLAN'),
  ]));
  const v = await mount(source);
  try {
    const found = signOffs(v.phase('SPEC'));
    assert.equal(found.length, 1, 'one sign-off entry in the SPEC row');
    assert.equal(found[0].textContent, 'signed: "Sign off" written in the file, 2026-11-29');
  } finally { v.unmount(); }
});

test('a step with an empty entries list and a step with no entries field draw no sign-off entry', async () => {
  const { source } = stubSource(snap([
    phase('SPEC', { entries: [] }),
    phase('PLAN'),
  ]));
  const v = await mount(source);
  try {
    assert.equal(signOffs(v.phase('SPEC')).length, 0, 'an empty list draws nothing');
    assert.equal(signOffs(v.phase('PLAN')).length, 0, 'no entries field draws nothing');
    assert.equal(v.$$('[data-role="sign-off-entry"]').length, 0, 'nothing drawn anywhere on the page');
  } finally { v.unmount(); }
});

test('the sign-off entry stands after the audit text and before the row menu, so one row shows the audit and the sign-off side by side', async () => {
  const { source } = stubSource(snap([
    phase('SPEC', {
      audit: audit(),
      entries: entries({ at: '2026-12-29T09:30:00Z', words: 'Sign-off from me!', way: 'CHAT', document: 'spec.md', commit: 'c2', sha256: 's2' }),
    }),
    phase('PLAN'),
  ]));
  const v = await mount(source);
  try {
    const row = v.phase('SPEC');
    const a = row.querySelector('[data-role="phase-audit"]');
    const entry = row.querySelector('[data-role="sign-off-entry"]');
    const menu = [...row.querySelectorAll('button')].find(b => b.textContent.includes('⋯'));
    assert.ok(a, 'the row draws its audit');
    assert.ok(entry, 'the row draws its sign-off entry');
    assert.ok(menu, 'the row offers its ⋯ menu');
    assert.ok(a.compareDocumentPosition(entry) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'the entry follows the audit');
    assert.ok(entry.compareDocumentPosition(menu) & window.Node.DOCUMENT_POSITION_FOLLOWING, 'the ⋯ menu follows the entry');
  } finally { v.unmount(); }
});
