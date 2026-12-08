// Stage 27 (u), his words 2026-11-18: after a fold, Agent Control said "8 finished" and showed none. The hires of the latest turn that hired anyone stay
// shown after they end, each under the agent that hired it; an earlier team is not part of that, and is counted instead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialViewState, latestTeam, workingTree } from '../dist/view-state.js';

const hire = (planId, extra = {}) => ({ planId, seat: 'dev', seatCommand: '', task: '', brain: 'b', model: 'm', state: 'done', elapsedMs: 0, tokens: 0, ...extra });
const hiringCall = (planId) => ({ kind: 'tool', tool: { toolCallId: 'c-' + planId, title: 'hire', status: 'completed', planId } });
const turn = (...parts) => ({ kind: 'turn', turn: { parts, ended: true } });
const typed = (text) => ({ kind: 'user', text, files: [] });

function stateWith(entries, hires) {
  return { ...initialViewState(), entries, hires };
}

test('the latest team is the hires made since the person\'s latest message that led to a hire, with everyone hired under them', () => {
  const state = stateWith(
    [typed('first'), turn(hiringCall('old-1')), typed('a question'), turn({ kind: 'text', text: 'no hire this turn' }), typed('second'),
      turn(hiringCall('new-1')), typed('and one more'), turn({ kind: 'text', text: 'and none in the last' })],
    [hire('old-1'), hire('new-1'), hire('new-2', { parentPlanId: 'new-1' }), hire('new-3', { parentPlanId: 'new-2' }), hire('old-2', { parentPlanId: 'old-1' })]);

  assert.deepEqual([...latestTeam(state)].sort(), ['new-1', 'new-2', 'new-3'], 'the team is the latest hiring message\'s and what hangs under it, and no earlier one');
});

test('28hb-137: a hire made in the answer to the person\'s message and the hires of the turns the engine started after it are one team', () => {
  // 2026-12-08: Ines (pm) was hired in the answer to 'resume 2b'; the reports and resumptions after it are turns the engine started, which send no
  // message of the person, and hired Vera, Tomas, Amara and Pavel. The panel showed those four as the team and put Ines among the earlier runs.
  const state = stateWith(
    [typed('an earlier order'), turn(hiringCall('earlier')), typed('resume 2b'), turn(hiringCall('ines')), turn(hiringCall('vera'), hiringCall('tomas')),
      turn(hiringCall('amara')), turn(hiringCall('pavel'))],
    [hire('earlier'), hire('ines'), hire('henrik', { parentPlanId: 'ines' }), hire('vera'), hire('tomas'), hire('amara'), hire('pavel')]);

  assert.deepEqual([...latestTeam(state)].sort(), ['amara', 'henrik', 'ines', 'pavel', 'tomas', 'vera'],
    'the team of his message is split: the engine-started turns alone count as the team');
});

test('with no hiring turn there is no team, and a hire that ended is then not shown, as before', () => {
  const state = stateWith([turn({ kind: 'text', text: 'hello' })], [hire('a')]);

  assert.equal(latestTeam(state).size, 0);
  assert.deepEqual(workingTree(state.hires, latestTeam(state)), [], 'a hire that is neither working nor in the latest team was shown');
});

test('an ended member of the team is shown under its parent, an ended one outside the team is not, and a working one always is', () => {
  const hires = [hire('lead', { state: 'running' }), hire('dev', { parentPlanId: 'lead' }), hire('earlier', { state: 'failed' }), hire('busy', { state: 'running' })];
  const rows = workingTree(hires, new Set(['lead', 'dev']));

  assert.deepEqual(rows.map(r => `${r.depth}:${r.hire.planId}`), ['0:lead', '1:dev', '0:busy'], 'THE CLAIM: the ended dev is shown; CONTROL: the earlier one is not, the working one is');
});
