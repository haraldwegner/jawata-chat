// Helpers shared by the Agent Control hierarchy tests: the hire card and the engine's team row as the chat receives them, and the reads of depth in the panel.
import { act } from './dom.mjs';

/** A hire card as HireWatch sends it: planId is the card id; enginePlan and parentPlanId only when the engine has them. */
export function card(planId, seat, state, extra = {}) {
  return { sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
    _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state, elapsedMs: 1000, tokens: 10, ...extra } } };
}

/** A row of the engine's team list (teamTruth), as HireRegistry#teamOf draws it: planId is the engine plan id; parentPlanId the lead's engine plan id or ''. */
export function row(planId, name, seat, extra = {}) {
  return { planId, name, seat, task: 'task of ' + planId, brief: 'brief of ' + planId, brain: 'Claude Code', model: 'sonnet', parentPlanId: '',
    elapsedMs: 5000, facts: { state: 'working', sinceSeconds: 5, currentCall: 'run_tests X', currentCallSeconds: 2, lastSaid: 'Working.' },
    calls: [], answers: [], ...extra };
}

/** planId to data-depth, for the rows of one section. */
export function depthsIn(v, section) {
  return new Map(v.$$(`${section} .hire[data-plan-id]`).map(r => [r.getAttribute('data-plan-id'), Number(r.getAttribute('data-depth'))]));
}

// jsdom does not fire a toggle event when the summary is clicked, so the run is opened the way the panel learns of it:
// the details element's open is set and its toggle event dispatched (Agents.tsx onToggle sets openRuns from it).
export async function openEarlier(v) {
  for (const details of v.$$('.agents-earlier-run')) {
    if (!details.open) {
      await act(async () => { details.open = true; details.dispatchEvent(new window.Event('toggle')); });
    }
  }
}
