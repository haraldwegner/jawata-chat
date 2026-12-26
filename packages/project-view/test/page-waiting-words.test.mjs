// The page's Waiting for you list draws the contract words: a signOff, approvePlan or decisions row reads `<sprint> · <gateWord>  <needWord>`
// (two spaces before the need word), a showstopper keeps its block, and a row without the words keeps its present words.
// The recorded states are the engine's own: fixtures/waiting-sign-off.json (signOff 28j, decisions 28i), fixtures/waiting-approval.json
// (approvePlan 28k) and fixtures/waiting-showstopper.json (showstopper 28p).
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

const { ProjectPage, isProjectSnapshot } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));
const signOff = () => fixture('waiting-sign-off.json');
const approval = () => fixture('waiting-approval.json');
const showstop = () => fixture('waiting-showstopper.json');
const bugfixes = () => fixture('stages-28h-bugfixes.json');
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

// A stub source: it answers snapshot() with the snapshot it holds and records every command.
function stubSource(snapshot) {
  const state = { snapshot, commands: [], listeners: new Set() };
  const source = {
    snapshot: () => Promise.resolve(state.snapshot),
    onChanged(listener) {
      state.listeners.add(listener);
      return () => { state.listeners.delete(listener); };
    },
    command(command) {
      state.commands.push(command);
      return Promise.resolve({ ok: true });
    },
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

const waitingRows = (v) => v.$$('[data-role="waiting-row"]');
const rowWithText = (v, text) => waitingRows(v).find(row => row.textContent.trim() === text);

test('the signOff row of the recorded sign-off state draws `28j · Spec  sign-off`', async () => {
  const { source } = stubSource(signOff());
  const v = await mount(source);
  try {
    assert.ok(rowWithText(v, '28j · Spec  sign-off'), 'no waiting row reads 28j · Spec  sign-off');
  } finally { v.unmount(); }
});

test('the approvePlan row of the recorded approval state draws `28k · Plan  plan approval`', async () => {
  const { source } = stubSource(approval());
  const v = await mount(source);
  try {
    assert.ok(rowWithText(v, '28k · Plan  plan approval'), 'no waiting row reads 28k · Plan  plan approval');
  } finally { v.unmount(); }
});

test('the decisions row of the recorded sign-off state draws `28i · Brainstorm  decisions`', async () => {
  const { source } = stubSource(signOff());
  const v = await mount(source);
  try {
    assert.ok(rowWithText(v, '28i · Brainstorm  decisions'), 'no waiting row reads 28i · Brainstorm  decisions');
  } finally { v.unmount(); }
});

test('the showstopper row of the recorded showstopper state still draws its Stopped: lead and `Needs: ` followed by its requirement', async () => {
  const { source } = stubSource(showstop());
  const v = await mount(source);
  try {
    const row = waitingRows(v).find(r => r.textContent.includes('Stopped:'));
    assert.ok(row, 'no showstopper row draws a Stopped: lead');
    assert.ok(row.textContent.includes('Needs: decide whether the spec goes on'), row.textContent);
  } finally { v.unmount(); }
});

test('a signOff row without gateWord and needWord draws `Sign off the spec of 28j`, and a decisions row without them draws `28i · Brainstorm  decisions`', async () => {
  const state = signOff();
  for (const row of state.waitingForYou) {
    if (row.kind === 'signOff' || row.kind === 'decisions') { delete row.gateWord; delete row.needWord; }
  }
  const { source } = stubSource(state);
  const v = await mount(source);
  try {
    assert.ok(rowWithText(v, 'Sign off the spec of 28j'), 'the signOff row without the words does not draw its present words');
    assert.ok(rowWithText(v, '28i · Brainstorm  decisions'), 'the decisions row without the words does not draw its fallback words');
  } finally { v.unmount(); }
});

test('the guard accepts the recorded sign-off state and refuses a decisions row whose documentStep is missing', () => {
  assert.equal(isProjectSnapshot(signOff()), true, 'the recorded sign-off state is refused by the guard');
  const broken = signOff();
  broken.waitingForYou = broken.waitingForYou.map(row => (row.kind === 'decisions' ? { ...row, documentStep: undefined } : row));
  assert.equal(isProjectSnapshot(broken), false, 'a decisions row without documentStep is accepted by the guard');
});

test('clicking the decisions row unfolds its sprint 28i without sending a command', async () => {
  // The recorded sign-off state keeps sprint 28i with no stages; the page draws its fold button only for a sprint with a stage,
  // so the test gives 28i one stage (a copy of the first stage of 28h-bugfixes) and keeps the recorded BRAINSTORM step and decisions row.
  const built = signOff();
  const sprint28i = built.sprints.find(s => s.name === '28i');
  const stage = structuredClone(bugfixes().sprints.find(s => s.name === '28h-bugfixes').stages[0]);
  sprint28i.stages = [stage];
  const { source, state } = stubSource(built);
  const v = await mount(source);
  try {
    assert.equal(sprint28i.stateStep, 'BRAINSTORM', 'sprint 28i of the built state is not at BRAINSTORM');
    assert.ok(rowWithText(v, '28i · Brainstorm  decisions'), 'the waiting list does not hold the 28i decisions row');
    const sprintFold = () => v.$('[data-role="sprint"][data-sprint="28i"] [data-role="fold-sprint"]');
    assert.ok(sprintFold(), 'no fold-sprint button for sprint 28i');
    await v.click(sprintFold());
    assert.equal(sprintFold().getAttribute('aria-expanded'), 'false', 'sprint 28i did not fold before the click');
    await v.click(rowWithText(v, '28i · Brainstorm  decisions'));
    assert.equal(sprintFold().getAttribute('aria-expanded'), 'true', 'sprint 28i did not unfold');
    assert.deepEqual(state.commands, [], 'a command was sent by the click');
  } finally { v.unmount(); }
});
