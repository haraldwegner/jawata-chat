// 28h-bugfixes C2: the grouping of the Agent Control panel's Hires, Done (this run) and observer sections. Pure: no React.
import { isWorking } from '@jawata/chat-core/view';
import type { HireView } from '@jawata/chat-core/view';

/** One lead's ended hires of the latest team, as the Done (this run) section lists them. */
export interface DoneGroup {
  /** The planId of the lead the hires were hired under; undefined for the principal. */
  leadId: string | undefined;
  /** The lead as the line names it: 'principal · main' for the principal, else its name (or seat) and seat. */
  lead: string;
  /** The ended hires this lead hired directly; observers are never among them. */
  hires: HireView[];
  /**
   * How many of them ended, by how: the key is the engine's outcome kind (DONE, NOT_PROVEN, LIMIT_KEPT, LIMIT_NOTHING, NOTHING_DONE, CUT_OFF), with
   * the engine's `counted` text of that kind (the first card of that kind gives it). A hire WITHOUT an outcome (an older engine's card) whose state is
   * failed is counted under the legacy key `failed`, with the text `failed`. Keys are in the order first seen; a hire that is neither is counted under nothing.
   */
  byOutcome: Map<string, { count: number; counted: string }>;
  /** How many hires this lead made in this run were refused or never started: attempts, not ended agents (28h z42). */
  attempted: number;
  /** What the reported costs add up to. */
  cost: number;
  /** How many of them reported no cost. */
  unreported: number;
}

/**
 * Splits the observers off the agents: an observer is a hire whose seat is 'observer'. Each observer is listed under the planId of the hire it
 * checks (its parentPlanId, already re-parented to the latest arrival of that agent), in the order of the list.
 */
export function splitObservers(agents: readonly HireView[]): { others: HireView[]; checks: Map<string, HireView[]> } {
  const others: HireView[] = [];
  const checks = new Map<string, HireView[]>();
  for (const h of agents) {
    if (h.seat !== 'observer') { others.push(h); continue; }
    if (h.parentPlanId === undefined) { continue; }
    checks.set(h.parentPlanId, [...(checks.get(h.parentPlanId) ?? []), h]);
  }
  return { others, checks };
}

/**
 * The WORKING observers whose agent is not among the shown hires, or that name no agent: each is drawn alone as `observer check` in the running
 * list, never under a blank name and never dropped (28hb-227). An ended one leaves the running list (8g): see endedChecks.
 */
export function unshownChecks(agents: readonly HireView[], shown: readonly HireView[]): HireView[] {
  const ids = new Set(shown.map(h => h.planId));
  return agents.filter(h => h.seat === 'observer' && isWorking(h) && (h.parentPlanId === undefined || !ids.has(h.parentPlanId)));
}

/**
 * The ENDED observers whose agent is not among the shown hires, or that name no agent, each once (by planId), with the name of the hire it
 * judged: the name (or seat) of the hire in `hires` (all the hires of the state, a refused one too) whose planId is the observer's parentPlanId;
 * else the words after `checks the steps of ` up to the first ` · ` of its task; else `an agent no longer shown`. Never undefined, null or blank.
 * These are listed once under Earlier (8f-c), not in the running list.
 */
export function endedChecks(agents: readonly HireView[], shown: readonly HireView[], hires: readonly HireView[]): { check: HireView; judged: string }[] {
  const ids = new Set(shown.map(h => h.planId));
  const seen = new Set<string>();
  const out: { check: HireView; judged: string }[] = [];
  for (const h of agents) {
    if (h.seat !== 'observer' || isWorking(h)) { continue; }
    if (h.parentPlanId !== undefined && ids.has(h.parentPlanId)) { continue; }
    if (seen.has(h.planId)) { continue; }
    seen.add(h.planId);
    out.push({ check: h, judged: judgedName(h, hires) });
  }
  return out;
}

/** The name of the agent an observer judged, for endedChecks: the hire it names, else the words of its task, else a fixed phrase. */
function judgedName(check: HireView, hires: readonly HireView[]): string {
  const hire = check.parentPlanId === undefined ? undefined : hires.find(o => o.planId === check.parentPlanId);
  const named = (hire?.name || hire?.seat || '').trim();
  if (named !== '') { return named; }
  const prefix = 'checks the steps of ';
  const task = check.task || '';
  if (task.startsWith(prefix)) {
    const rest = task.slice(prefix.length);
    const cut = rest.indexOf(' · ');
    const words = (cut < 0 ? rest : rest.slice(0, cut)).trim();
    if (words !== '') { return words; }
  }
  return 'an agent no longer shown';
}

/**
 * The failed hires of the latest team that nothing has handled yet. A failed hire is handled in one of two ways: the same lead hires the same
 * seat again after it (a hire later in `ran`, the list of hires that ever ran in arrival order), or its lead has ended (the lead is the hire in
 * `others` whose planId is its parentPlanId, and it is not working). A failed hire of a principal (no lead among `others`) is not handled by the
 * second way.
 */
export function unhandledFailed(others: readonly HireView[], ran: readonly HireView[], team: ReadonlySet<string>): Set<string> {
  const position = new Map(ran.map((h, i) => [h.planId, i]));
  const out = new Set<string>();
  for (const h of others) {
    if (h.state !== 'failed' || !team.has(h.planId)) { continue; }
    const at = position.get(h.planId) ?? -1;
    const lead = others.find(o => o.planId === h.parentPlanId && o.planId !== h.planId);
    const leadEnded = lead !== undefined && !isWorking(lead);
    const seatAgain = others.some(o => o.planId !== h.planId && o.parentPlanId === h.parentPlanId && o.seat === h.seat
      && (position.get(o.planId) ?? -1) > at);
    if (!seatAgain && !leadEnded) { out.add(h.planId); }
  }
  return out;
}

/**
 * The ended hires of the latest team that are not shown in Hires, one group per lead in the order each lead first appears. A hire belongs to
 * Done when it is in the team, is not working, and is not among the planIds shown in Hires.
 */
export function doneGroups(others: readonly HireView[], shownIds: ReadonlySet<string>, team: ReadonlySet<string>, attempts: readonly HireView[] = []): DoneGroup[] {
  const byId = new Map(others.map(h => [h.planId, h]));
  const groups = new Map<string | undefined, DoneGroup>();
  for (const h of others) {
    if (h.seat === 'observer' || !team.has(h.planId) || isWorking(h) || shownIds.has(h.planId)) { continue; }
    const lead = h.parentPlanId !== undefined && byId.has(h.parentPlanId) && h.parentPlanId !== h.planId ? h.parentPlanId : undefined;
    let group = groups.get(lead);
    if (!group) {
      const leadHire = lead === undefined ? undefined : byId.get(lead);
      group = {
        leadId: lead,
        lead: leadHire ? `${leadHire.name || leadHire.seat} · ${leadHire.seat}` : 'principal · main',
        hires: [], byOutcome: new Map(), attempted: 0, cost: 0, unreported: 0,
      };
      groups.set(lead, group);
    }
    group.hires.push(h);
    // 28hb-235 (FX-C5): the engine's outcome counts the hire; a card without one keeps the legacy word of its state
    const key = h.outcome ? h.outcome.kind : h.state === 'failed' ? 'failed' : undefined;
    if (key !== undefined) {
      const counted = h.outcome ? h.outcome.counted : 'failed';
      const at = group.byOutcome.get(key);
      group.byOutcome.set(key, { count: (at?.count ?? 0) + 1, counted: at?.counted ?? counted });
    }
    if (h.costUsd === undefined) { group.unreported += 1; } else { group.cost += h.costUsd; }
  }
  // 28h z42: a refused or never-started hire is an attempt of the lead it was hired under; it counts only where that lead has a Done group
  for (const a of attempts) {
    const lead = a.parentPlanId !== undefined && byId.has(a.parentPlanId) && a.parentPlanId !== a.planId ? a.parentPlanId : undefined;
    const group = groups.get(lead);
    if (group) { group.attempted += 1; }
  }
  return [...groups.values()];
}
