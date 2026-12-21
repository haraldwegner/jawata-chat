// The page's words: over every recorded state no program word shows (text, titles or aria-labels), and no document step is called a phase.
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
    text: () => container.textContent,
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

// Every text the page shows: its text, and every title and aria-label attribute.
function allWords(view) {
  const attrs = view.$$('[title], [aria-label]').flatMap(el => [el.getAttribute('title'), el.getAttribute('aria-label')]);
  return [view.text(), ...attrs.filter(Boolean)].join('\n');
}

const STATES = ['empty.json', 'marked-two.json', 'marked-three.json', 'stages-28h-bugfixes.json', 'release-waiting.json', 'single-paused.json'];
const PROGRAM_WORDS = ['BRAINSTORM', 'NOT_STARTED', 'RAW_SPEC', 'SPEC_PLAN', 'CHECKPOINT'];

for (const name of STATES) {
  test(`over ${name} no program word shows in text, titles or aria-labels`, async () => {
    const { source } = stubSource(fixture(name));
    const view = await mount(source);
    try {
      const words = allWords(view);
      for (const word of PROGRAM_WORDS) {
        assert.doesNotMatch(words, new RegExp(`\\b${word}\\b`), `${word} shows on the page`);
      }
      assert.doesNotMatch(words, /\bIN_PROGRESS\b/);
      assert.doesNotMatch(words, /\bSIGN_OFF\b/);
    } finally { view.unmount(); }
  });

  test(`over ${name} no document row or waiting row calls a document step a phase`, async () => {
    const { source } = stubSource(fixture(name));
    const view = await mount(source);
    try {
      // The sprint menu's "Cut this sprint into phases…" orders His phases; it is not a document step, so only the document and waiting rows are read here.
      const rows = view.$$('[data-role="phase"], [data-role="waiting"]');
      const words = rows.map(el => [el.textContent, ...[el, ...el.querySelectorAll('[title],[aria-label]')].flatMap(x => [x.getAttribute('title'), x.getAttribute('aria-label')])].filter(Boolean).join('\n')).join('\n');
      assert.doesNotMatch(words, /phase/i, 'the word phase shows on a document or waiting row');
    } finally { view.unmount(); }
  });
}

test('a document row reads step · state · file name in words', async () => {
  const snapshot = fixture('marked-two.json');
  const sprint = snapshot.sprints[0];
  sprint.documentSteps = [{ documentStep: 'SPEC', state: 'IN_PROGRESS', document: '/a/b/spec.md', documentMissing: false }];
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    const row = view.$('[data-role="phase"][data-phase="SPEC"]');
    assert.ok(row, 'the SPEC document row is drawn');
    assert.equal(row.textContent.split(/Sign off|Open/)[0].trim(), 'spec · in progress · spec.md');
  } finally { view.unmount(); }
});

test('an audit of gate RAW_SPEC reads the spec\'s audit in words', async () => {
  const snapshot = fixture('marked-two.json');
  const sprint = snapshot.sprints[0];
  sprint.audits = [{ id: 'a1', gate: 'RAW_SPEC', checkpoint: 'spec', round: 1, verdict: 'SIGN_OFF', kind: 'imported', file: '/a/b/audit.md', baseline: '', audited: '', counts: true, signedAt: null, awaitsSignature: true }];
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    assert.match(view.text(), /the spec's audit round/);
  } finally { view.unmount(); }
});

// FX-C5 (P16, P20): the verdict in words, the import said once, the raw document as the raw spec.
import { importedState } from './imported-state.mjs';

test('the audit lines read the verdict in words and say imported once; no line reads audited by a hire or SIGN-OFF (P16)', async () => {
  const { source } = stubSource(importedState());
  const view = await mount(source);
  try {
    const linesOf = (name) => view.$$(`[data-role="sprint"][data-sprint="${name}"] [data-role="audit-row"]`).map(li => li.textContent);
    assert.deepEqual(linesOf('28h'), [
      "the spec's audit round 1 signed off, imported from R1-spec-audit.md, not run by the engine, not yet signed",
      "the spec's audit round 2 refused, imported from R2-spec-audit.md, not run by the engine, not yet signed",
    ]);
    assert.deepEqual(linesOf('28i'), [
      "the spec's audit round 1 signed off, imported from R1-spec-audit.md, not run by the engine",
      "the spec's audit round 2 signed off",
    ]);
    for (const line of [...linesOf('28h'), ...linesOf('28i')]) {
      assert.ok((line.match(/imported/g) ?? []).length <= 1, `imported is said at most once: ${line}`);
    }
    assert.ok(!view.text().includes('audited by a hire'), 'no "audited by a hire"');
    assert.ok(!view.text().includes('SIGN-OFF'), 'no SIGN-OFF capitals');
  } finally { view.unmount(); }
});

test('any other verdict (the guard lets NONE through) reads lower case (P16)', async () => {
  const snapshot = importedState();
  snapshot.sprints.find(s => s.name === '28h').audits[0].verdict = 'NONE';
  const { source } = stubSource(snapshot);
  const view = await mount(source);
  try {
    const first = view.$('[data-role="sprint"][data-sprint="28h"] [data-role="audit-row"]').textContent;
    assert.ok(first.startsWith("the spec's audit round 1 none, imported from"), first);
  } finally { view.unmount(); }
});

test('the found document of the kind raw reads raw spec and keeps data-document raw; the other kinds read as they are (P20)', async () => {
  const { source } = stubSource(importedState());
  const view = await mount(source);
  try {
    const items = view.$$('[data-role="found-sprint"]')[0].querySelectorAll('[data-role="found-document"]');
    assert.deepEqual([...items].map(li => li.getAttribute('data-document')), ['raw', 'spec', 'plan']);
    assert.deepEqual([...items].map(li => li.textContent.replace(/\s*Open$/, '')), ['raw spec: raw.md', 'spec: spec.md', 'plan: plan.md']);
  } finally { view.unmount(); }
});

test('the sign-off question of a document step reads in words and Confirm still sends sign_off', async () => {
  const snapshot = fixture('marked-two.json');
  const sprint = snapshot.sprints[0];
  sprint.documentSteps = [{ documentStep: 'SPEC', state: 'IN_PROGRESS', document: '/a/b/spec.md', documentMissing: false }];
  snapshot.waitingForYou = [{ kind: 'signOff', sprint: sprint.name, documentStep: 'SPEC' }];
  const { source, state } = stubSource(snapshot);
  const view = await mount(source);
  try {
    await view.click(view.$('[data-role="sign-off"]'));
    assert.match(view.text(), new RegExp(`Sign off the spec of ${sprint.name}\\?`));
    await view.click(view.$('[data-role="confirm-question"]'));
    assert.deepEqual(state.commands.at(-1), { name: 'sign_off', arguments: { sprint: sprint.name, documentStep: 'SPEC' } });
  } finally { view.unmount(); }
});
