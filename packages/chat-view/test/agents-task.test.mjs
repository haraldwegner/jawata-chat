// 28h-bugfixes D4: each agent's card says what it is working on, in three lines on one left edge, as in the agreed mockup
// (jawata-plans sprint-28/mcp/28h-bugfixes-P1.4-mockup); a hire that continues an agent is that agent with a new task.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';
import { post, ready } from './agents-shared.mjs';

after(closeDom);

/** A card as the engine sends it in `_meta["jawata/hire"]` on a tool call of the chat's own agent. */
const card = (hire, sessionUpdate = 'tool_call') => ({
  sessionUpdate, toolCallId: `call-${hire.planId}`, status: hire.state === 'running' ? 'pending' : 'completed', title: 'mcp__jawata__hire', rawInput: {},
  _meta: { 'jawata/hire': { brain: 'claude-code', brainTitle: 'Claude Code', model: 'Sonnet 5.5', elapsedMs: 60_000, tokens: 0, seatCommand: `/${hire.seat}`, ...hire } },
});

const PM = { planId: 'p-pm', seat: 'pm', name: 'Ines', state: 'running', task: 'Run Phase 1 of 28h-bugfixes.', workingOn: 'splitting Phase 1 into pieces by file', costUsd: 1.4 };
const ZOE_FIRST = { planId: 'p-zoe-1', seat: 'chief-engineer', name: 'Zoe', parentPlanId: 'p-pm', state: 'done', task: 'Find why role files stay frozen.',
  workingOn: 'finding why role files stay frozen', elapsedMs: 240_000, costUsd: 0.35, changedFileCount: 0 };
const ZOE_NOW = { planId: 'p-zoe-2', seat: 'chief-engineer', name: 'Zoe', parentPlanId: 'p-pm', state: 'running',
  task: 'Remove the setting one_server and the old gateway, so one server is the only path.', workingOn: 'removing the one-server switch', elapsedMs: 40_000, costUsd: 0.8 };
const GRETA = { planId: 'p-greta', seat: 'developer', name: 'Greta', parentPlanId: 'p-zoe-2', state: 'running', task: 'Delete the old gateway in lib.rs.',
  workingOn: 'deleting the old gateway in lib.rs', model: 'Haiku 5.5', costUsd: 0.04 };
const LENA = { planId: 'p-lena', seat: 'tester', name: 'Lena', parentPlanId: 'p-pm', state: 'done', task: 'Check a stale role file is caught.',
  workingOn: 'checking that a stale role file is caught today', elapsedMs: 120_000, costUsd: 0.2, changedFileCount: 0 };

async function team(v, hires) {
  await ready(v);
  for (const hire of hires) { await post(v, card(hire)); }
}

const text = (el) => el?.textContent.replace(/\s+/g, ' ').trim();
const row = (v, planId) => v.$(`.hire[data-plan-id="${planId}"]`);

test('D4: every agent shows three lines: name and command with Stop; program, model, state, time, cost; Working on or Did', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await team(v, [PM, GRETA_UNDER_PM(), LENA]);
    const pm = row(v, 'p-pm');
    const lines = [...pm.querySelectorAll(':scope > .hire-line')];
    assert.equal(lines.length, 3, `three lines: ${lines.map(text).join(' | ')}`);
    assert.match(text(lines[0]), /^Ines · pm \(\/pm\)/);
    assert.ok(lines[0].querySelector('.hire-stop'), 'Stop is on the first line');
    assert.match(text(lines[1]), /^Claude Code · Sonnet 5\.5/, 'the program by the name a person reads, as in the mockup');
    assert.match(text(lines[1]), /running/);
    assert.match(text(lines[1]), /\$1\.40/);
    assert.equal(text(lines[2]), 'Working on: splitting Phase 1 into pieces by file');
    const lena = row(v, 'p-lena');
    assert.equal(text(lena.querySelector(':scope > .hire-line.hire-task')), 'Did: checking that a stale role file is caught today', 'an ended agent says what it did');
    assert.match(text(lena.querySelector(':scope > .hire-line.hire-figures')), /0 files changed/);
  } finally { v.dispose(); }
});

/** Greta hired straight by the pm, for the shape test without the continued chief engineer. */
function GRETA_UNDER_PM() { return { ...GRETA, parentPlanId: 'p-pm' }; }

test('D4: the lines of a card start at one edge, each tree level is indented by the fold column, and Hires and Earlier sit on the same edges', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await team(v, [PM, ZOE_NOW, GRETA]);
    // the fold column is 14px and the gap after it 4px, as in the mockup: one tree level is 18px
    const indent = (planId) => row(v, planId).style.paddingLeft;
    assert.equal(indent('p-pm'), '18px', 'a hire of the principal stands one fold column in');
    assert.equal(indent('p-zoe-2'), '36px');
    assert.equal(indent('p-greta'), '54px');
    for (const planId of ['p-pm', 'p-zoe-2', 'p-greta']) {
      const r = row(v, planId);
      assert.ok(r.classList.contains('hire-grid'), `${planId}: one grid, so every line starts at the same edge`);
      assert.ok(r.querySelector(':scope > .hire-fold-cell'), `${planId}: the fold sits in its own column`);
    }
    assert.ok(v.$('.agents-hires-title').classList.contains('hire-grid'), 'the Hires heading stands on the same grid');
    assert.ok(v.$('.principal').classList.contains('hire-grid'), 'and the principal');
  } finally { v.dispose(); }
});

test('D4: a second task for the same agent replaces its line and shows new task; its earlier task is in its fold, newest first, with how it ended', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await team(v, [PM, ZOE_FIRST, ZOE_NOW]);
    assert.equal(row(v, 'p-zoe-1'), null, 'the earlier task is not a second agent');
    const zoe = row(v, 'p-zoe-2');
    assert.equal(text(zoe.querySelector('.hire-task .hire-task-text')), 'removing the one-server switch');
    const badge = zoe.querySelector('.hire-new-task');
    assert.equal(text(badge), 'new task');
    assert.match(badge.getAttribute('title'), /Zoe got this task .* ago\. Her earlier task is in the fold\.|Zoe got this task .* ago\. The earlier task is in the fold\./);
    await v.click(zoe.querySelector('.hire-fold'));
    const sections = [...zoe.querySelectorAll('.hire-opened > .hire-section')].map(s => s.getAttribute('data-section'));
    assert.deepEqual(sections, ['brief', 'earlier', 'calls'], 'the brief, then the earlier tasks, then the calls');
    assert.equal(text(zoe.querySelector('[data-section="brief"] .hire-section-title')), 'Brief from Ines');
    assert.equal(text(zoe.querySelector('[data-section="brief"] .hire-brief-text')), ZOE_NOW.task, 'the whole brief, not its first line');
    const earlier = [...zoe.querySelectorAll('[data-section="earlier"] .hire-earlier-task')].map(text);
    assert.deepEqual(earlier, ['finding why role files stay frozen · done · 4m 00s · $0.35 · 0 files changed']);
    assert.equal(zoe.querySelectorAll('.hire-opened input, .hire-opened textarea, .hire-opened select, .hire-opened [contenteditable]').length, 0, 'read only');
  } finally { v.dispose(); }
});

test('D4: a card from an engine that sends no task falls back to the first line of the brief and says it is the brief', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    const { workingOn, ...older } = PM;
    await team(v, [older]);
    assert.equal(text(row(v, 'p-pm').querySelector('.hire-task')), 'Brief: Run Phase 1 of 28h-bugfixes.');
  } finally { v.dispose(); }
});

test('D4: every new part of the card has a mouseover', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await team(v, [PM, ZOE_FIRST, ZOE_NOW, LENA]);
    const zoe = row(v, 'p-zoe-2');
    await v.click(zoe.querySelector('.hire-fold'));
    const parts = [...v.$$('.hire-task, .hire-new-task, .hire-figures, .hire-section, .hire-fold, .hire-stop')];
    assert.ok(parts.length >= 8, `the parts are there: ${parts.length}`);
    for (const el of parts) { assert.ok(el.closest('[title]'), `${el.className} has a mouseover`); }
    await act(async () => {});
  } finally { v.dispose(); }
});
