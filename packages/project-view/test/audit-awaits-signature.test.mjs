// The page asks the sign-off question of an imported sprint for exactly the audit rows the engine marks awaitsSignature, and draws
// the words "imported, not yet signed" on exactly those rows. The page decides from awaitsSignature alone, never from kind or signedAt.
import { JSDOM } from 'jsdom';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importedState } from './imported-state.mjs';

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

const { ProjectPage, isProjectSnapshot } = await import('../dist/index.js');
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

// A stub source that answers snapshot() with the snapshot it holds and records every command.
function stubSource(snapshot) {
  const state = { commands: [] };
  const source = {
    snapshot: () => Promise.resolve(snapshot),
    onChanged: () => () => {},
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
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (el) => { await act(async () => { el.click(); }); await flush(); },
    unmount: () => { act(() => root.unmount()); container.remove(); },
  };
}

const questionOf = (v) => v.$('[data-role="question-text"]')?.textContent ?? null;
const sprintOf = (v, name) => v.$(`[data-role="sprint"][data-sprint="${name}"]`);

const audit = (id, file, round, verdict, signedAt, awaitsSignature) => ({
  audited: '', baseline: '', checkpoint: '', counts: false, file, gate: 'RAW_SPEC', hireId: null,
  id, kind: 'imported', round, signedAt, verdict, awaitsSignature,
});

// The state of importedState() with the sprint 28h holding three imported audit rows: R1 unsigned and not awaiting, R2 signed and awaiting,
// R3 unsigned and awaiting. Only awaitsSignature tells the page which rows to ask about.
function threeRows(r1Awaits, r2Awaits, r3Awaits) {
  const snapshot = importedState();
  snapshot.sprints.find(s => s.name === '28h').audits = [
    audit('aud-28h-01', '/home/me/fixture/import-found/28h/R1-spec-audit.md', 1, 'SIGN_OFF', null, r1Awaits),
    audit('aud-28h-02', '/home/me/fixture/import-found/28h/R2-spec-audit.md', 2, 'REFUSE', '2026-12-10T10:00:00Z', r2Awaits),
    audit('aud-28h-03', '/home/me/fixture/import-found/28h/R3-spec-audit.md', 3, 'SIGN_OFF', null, r3Awaits),
  ];
  return snapshot;
}

test('the sign-off question of 28h lists exactly the rows whose awaitsSignature is true, in order, with their rounds and verdict words', async () => {
  const { source } = stubSource(threeRows(false, true, true));
  const v = await mount(source);
  try {
    await v.click(sprintOf(v, '28h').querySelector('[data-role="sign-import-sprint"]'));
    assert.equal(questionOf(v), 'Sign off the import of 28h? It signs: R2-spec-audit.md (round 2, refused), R3-spec-audit.md (round 3, signed off).');
  } finally { v.unmount(); }
});

test('the sign-off question of 28h reads No audit is waiting for it when no row has awaitsSignature true', async () => {
  const { source } = stubSource(threeRows(false, false, false));
  const v = await mount(source);
  try {
    await v.click(sprintOf(v, '28h').querySelector('[data-role="sign-import-sprint"]'));
    assert.equal(questionOf(v), 'Sign off the import of 28h? No audit is waiting for it.');
  } finally { v.unmount(); }
});

test('the audit rows R2 and R3 draw the words not yet signed, and R1 does not', async () => {
  const { source } = stubSource(threeRows(false, true, true));
  const v = await mount(source);
  try {
    const rows = sprintOf(v, '28h').querySelectorAll('[data-role="audit-row"]');
    assert.equal(rows.length, 3, 'three audit rows are drawn');
    assert.equal(rows[0].textContent.includes(', not yet signed'), false, 'R1 does not read not yet signed');
    assert.equal(rows[1].textContent.includes(', not yet signed'), true, 'R2 reads not yet signed');
    assert.equal(rows[2].textContent.includes(', not yet signed'), true, 'R3 reads not yet signed');
  } finally { v.unmount(); }
});

test('the guard refuses an audit row with no awaitsSignature, and one whose awaitsSignature is the text "true"', () => {
  const missing = threeRows(false, true, true);
  delete missing.sprints.find(s => s.name === '28h').audits[0].awaitsSignature;
  assert.equal(isProjectSnapshot(missing), false, 'a row with no awaitsSignature is refused');

  const text = threeRows(false, true, true);
  text.sprints.find(s => s.name === '28h').audits[1].awaitsSignature = 'true';
  assert.equal(isProjectSnapshot(text), false, 'awaitsSignature as the text "true" is refused');
});

test('the guard accepts an audit row whose awaitsSignature is true, and one whose awaitsSignature is false', () => {
  assert.equal(isProjectSnapshot(threeRows(false, true, true)), true, 'true and false are accepted');
  assert.equal(isProjectSnapshot(threeRows(false, false, false)), true, 'all false is accepted');
});

test('the page source decides the sign-off question and the words from awaitsSignature alone: the text signedAt occurs in no line of ProjectView.tsx', () => {
  const src = readFileSync(new URL('../src/ProjectView.tsx', import.meta.url), 'utf8');
  const lines = src.split('\n').filter(line => line.includes('signedAt'));
  assert.deepEqual(lines, [], 'no line of ProjectView.tsx reads signedAt');
});
