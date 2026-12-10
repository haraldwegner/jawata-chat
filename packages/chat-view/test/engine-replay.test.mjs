// The engine's own card and team sequence (test/fixtures/engine-card-sequence.jsonl) replayed through the chat's real entry points,
// in three orders, one fresh view per scenario per order. Nothing is stubbed in the reducer: cards go in as sessionUpdate messages,
// each team answer goes in as one teamTruth message whose rows pass through teamRowOf.
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { teamRowOf } from '@jawata/chat-core/test-support';
import { act, closeDom, viewOn } from './dom.mjs';
import { post, ready } from './agents-shared.mjs';
import { depthsIn, openEarlier } from './hierarchy-shared.mjs';

after(closeDom);

const LINES = readFileSync(new URL('./fixtures/engine-card-sequence.jsonl', import.meta.url), 'utf8')
  .split('\n').filter(Boolean).map(l => JSON.parse(l));
const SCENARIOS = ['new', 'continued'];
const said = (text) => ({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text } });
const stateOf = (s, normalise) => (normalise && s === 'failed' ? 'done' : s);

/** A card line as the engine sends it: a null field is left out of the card. */
function cardUpdate(l, normalise) {
  const hire = { planId: l.planId, seat: l.seat, seatCommand: '/' + l.seat, brain: 'claude', model: 'sonnet', state: stateOf(l.state, normalise), elapsedMs: 1000, tokens: 10 };
  if (l.task) hire.task = l.task;
  if (l.name) hire.name = l.name;
  if (l.parentPlanId) hire.parentPlanId = l.parentPlanId;
  if (l.enginePlan) hire.enginePlan = l.enginePlan;
  return { sessionUpdate: l.sessionUpdate, toolCallId: l.toolCallId, title: l.seat, kind: 'execute', status: 'in_progress', _meta: { 'jawata/hire': hire } };
}

/** A team line as the engine's list row (the fields the fixture keeps, the rest plain defaults). */
const rowOf = (l) => ({ planId: l.planId, name: l.name, seat: l.seat, parentPlanId: l.parentPlanId ?? '', task: 'task of ' + l.planId, brief: 'brief of ' + l.planId,
  brain: 'Claude Code', model: 'sonnet', elapsedMs: 5000, facts: { state: 'working', sinceSeconds: 5, currentCall: 'run_tests X', currentCallSeconds: 2, lastSaid: 'Working.' }, calls: [], answers: [] });

/** Each card's engine ids: an engine plan id names the card it belongs to. Seat, parent and name are read from the fixture. */
function chainOf(lines) {
  const alias = new Map(lines.filter(l => l.kind === 'card' && l.enginePlan).map(l => [l.enginePlan, l.planId]));
  const res = (id) => alias.get(id) ?? id;
  const seat = new Map(), parent = new Map(), name = new Map();
  for (const l of lines.filter(l => l.kind !== 'ended')) {
    const id = res(l.planId);
    if (l.seat) seat.set(id, l.seat);
    if (l.name) name.set(id, l.name);
    if (l.parentPlanId) parent.set(id, res(l.parentPlanId));
  }
  return { res, seat, parent, name };
}

/** The fixture lines of one scenario as messages: each card alone, each team answer (a run of team and ended lines) as one item. */
function itemsOf(lines, order) {
  const items = []; let answer = null;
  for (const l of lines) {
    if (l.kind === 'card') { answer = null; items.push({ card: l }); }
    else { if (!answer) { answer = { answer: [] }; items.push(answer); } answer.answer.push(l); }
  }
  if (order === 'B') return [...items.filter(i => i.answer), ...items.filter(i => i.card)];
  if (order === 'C') return [...items.filter(i => i.card), ...items.filter(i => i.answer)];
  return items;
}

const labelOf = (item) => item.card ? `seq ${item.card.seq}` : `seq ${item.answer[0].seq}-${item.answer.at(-1).seq}`;

async function postItem(v, item, normalise) {
  if (item.card) return post(v, cardUpdate(item.card, normalise));
  const running = item.answer.filter(l => l.kind === 'team').flatMap(l => teamRowOf(rowOf(l)));
  const ended = item.answer.filter(l => l.kind === 'ended').map(l => ({ planId: l.planId, state: stateOf(l.state, normalise) }));
  await act(async () => { v.port.post({ type: 'teamTruth', running, ended }); });
}

const idsIn = (el, res) => [...el.querySelectorAll('.hire[data-plan-id]')].map(e => res(e.getAttribute('data-plan-id')));
const depthsOf = (el, res) => new Map([...el.querySelectorAll('.hire[data-plan-id]')].map(e => [res(e.getAttribute('data-plan-id')), Number(e.getAttribute('data-depth'))]));

async function openAll(v, selector) {
  for (const d of v.$$(selector)) {
    if (!d.open) await act(async () => { d.open = true; d.dispatchEvent(new window.Event('toggle')); });
  }
}

/** Assertions (1), (2) and (4) at one message. */
function checkMessage(v, where, ch, rows, cardsSeen, posted, endedSeen) {
  const { res, seat, parent, name } = ch;
  const byRes = new Map([...rows].map(([id, d]) => [res(id), d]));
  const inPanel = new Set(v.$$('.hire[data-plan-id]').map(e => res(e.getAttribute('data-plan-id'))));
  const cards = [...posted.values()].map(l => `${res(l.planId)} parent=${l.parentPlanId} engine=${l.enginePlan} name=${l.name} state=${l.state} depth=${byRes.get(res(l.planId)) ?? '-'}`).join('; ');
  const fail = (text) => assert.fail(`${where}: ${text}. Every card of the chain so far: ${cards}`);
  // (1) no chief engineer or developer stands at the root of Hires while its lead is in the panel
  const min = Math.min(...rows.values());
  for (const [id, d] of rows) {
    const r = res(id), p = parent.get(r);
    if (['chief-engineer', 'developer'].includes(seat.get(r)) && p && inPanel.has(p) && d === min) fail(`${id} (${seat.get(r)}) stands at the root depth ${min} while its lead ${p} is in the panel`);
  }
  // (2) a child stands exactly one level below its lead, once the child's own card has been posted and its lead is in Hires
  for (const [id, d] of rows) {
    const r = res(id), p = parent.get(r);
    if (!cardsSeen.has(r) || !cardsSeen.has(p) || !byRes.has(p)) continue;
    if (d !== byRes.get(p) + 1) fail(`${id} is at depth ${d} but its lead ${p} is at depth ${byRes.get(p)}: it must be one level below`);
  }
  // (4) the chief engineer Ravi is one row in Hires, under the pm, whenever one of his cards has been posted
  const ravi = [...rows.keys()].filter(id => name.get(res(id)) === 'Ravi');
  if (ravi.length > 1) fail(`Ravi stands ${ravi.length} times in Hires (${ravi.join(', ')}), not once`);
  // a working Ravi (latest card running, not listed ended by the engine) must be in Hires; an ended one is in Done or Earlier
  const working = [...posted.values()].filter(l => name.get(res(l.planId)) === 'Ravi' && l.state === 'running' && !endedSeen.has(res(l.planId)));
  if (ravi.length === 0 && working.length) fail(`Ravi is working (${working.map(l => l.planId).join(', ')}) but is not in Hires`);
  if (ravi.length === 1 && byRes.has(parent.get(res(ravi[0]))) && rows.get(ravi[0]) !== byRes.get(parent.get(res(ravi[0]))) + 1) fail(`Ravi (${ravi[0]}) does not stand one level below his pm`);
}

/** Assertion (3) after the fold: each hire once across Hires, Done and Earlier; one Earlier run holds the pm, its chief engineers and developers; a working hire is in none of them. */
function endChecks(v, ch, lines, posted, tag) {
  const { res, seat, parent } = ch;
  const ids = [...new Set(lines.filter(l => l.kind === 'card').map(l => res(l.planId)))];
  const all = v.$$('.agents-hires .hire[data-plan-id], .agents-done .hire[data-plan-id], .agents-earlier-run .hire[data-plan-id]').map(e => res(e.getAttribute('data-plan-id')));
  for (const id of ids) assert.equal(all.filter(x => x === id).length, 1, `[${tag} end] ${id} is not shown exactly once across Hires, Done and Earlier`);
  const pm = ids.find(id => seat.get(id) === 'pm');
  const runs = v.$$('.agents-earlier-run').filter(r => idsIn(r, res).includes(pm));
  assert.equal(runs.length, 1, `[${tag} end] the pm ${pm} is in ${runs.length} Earlier runs, not one`);
  const depth = depthsOf(runs[0], res);
  for (const id of ids.filter(i => ['chief-engineer', 'developer'].includes(seat.get(i)))) {
    const p = parent.get(id);
    assert.ok(depth.has(id), `[${tag} end] ${id} is not in the Earlier run of its pm ${pm}`);
    assert.equal(depth.get(id), depth.get(p) + 1, `[${tag} end] ${id} must stand one level below its lead ${p} in the Earlier run`);
  }
  for (const e of v.$$('.agents-earlier-run .hire[data-plan-id], .agents-done .hire[data-plan-id]')) {
    const id = res(e.getAttribute('data-plan-id'));
    assert.notEqual(posted.get(id)?.state, 'running', `[${tag} end] ${id} is working but shown in Earlier or Done`);
  }
  console.log(`[${tag} end] earlier: ${v.$$('.agents-earlier-run').map(r => idsIn(r, res).map((id, i) => `${id}@${[...r.querySelectorAll('.hire[data-plan-id]')][i].getAttribute('data-depth')}`).join(' ')).join(' | ')}`);
  console.log(`[${tag} end] done: ${v.$$('.agents-done .hire[data-plan-id]').map(e => `${e.getAttribute('data-plan-id')}@${e.getAttribute('data-depth')}`).join(' ')}`);
}

/** One scenario in one order: a fresh view, every message replayed and checked, then the fold and the end checks. */
async function replay(order, scenario, normalise) {
  const lines = LINES.filter(l => l.scenario === scenario);
  const ch = chainOf(lines);
  const tag = `${order} ${scenario}${normalise ? '' : ' recorded-states'}`;
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const posted = new Map(), cardsSeen = new Set(), endedSeen = new Set();
    for (const item of itemsOf(lines, order)) {
      await postItem(v, item, normalise);
      if (item.card) { posted.set(item.card.planId, item.card); cardsSeen.add(ch.res(item.card.planId)); }
      if (item.answer) for (const l of item.answer) if (l.kind === 'ended') endedSeen.add(ch.res(l.planId));
      const rows = depthsIn(v, '.agents-hires');
      const where = `[${tag} ${labelOf(item)}]`;
      console.log(`${where} hires: ${[...rows].map(([id, d]) => `${id}@${d}`).join(' ')}`);
      checkMessage(v, where, ch, rows, cardsSeen, posted, endedSeen);
    }
    if (!normalise) return;
    await post(v, said('Next task'));
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    await post(v, cardUpdate({ planId: 'next-task-dev', seat: 'developer', name: 'Rafael 4', task: 'next task', state: 'running', parentPlanId: null, enginePlan: null, sessionUpdate: 'tool_call', toolCallId: 'next-task-dev' }, true));
    await openEarlier(v);
    await openAll(v, '.agents-done-lead');
    endChecks(v, ch, lines, posted, tag);
  } finally { v.dispose(); }
}

test('(a) order A, the fixture order: assertions (1) to (4) hold at every message of both scenarios, and the fold holds', async () => {
  for (const s of SCENARIOS) await replay('A', s, true);
});

test('(b) order B, each team answer moved ahead of its scenario cards: assertions (1) to (4) hold at every message of both scenarios', async () => {
  for (const s of SCENARIOS) await replay('B', s, true);
});

test('(c) order C, each team answer moved after its scenario cards: assertions (1) to (4) hold at every message of both scenarios', async () => {
  for (const s of SCENARIOS) await replay('C', s, true);
});

test('(a2) order A with the states as recorded (failed kept): assertions (1), (2) and (4) hold at every message', async () => {
  for (const s of SCENARIOS) await replay('A', s, false);
});
