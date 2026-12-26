// 28i round 9, ARCH-4 (architect P1): the rows of the Agent Control panel are derived here, in the core, and held by the reducer as the
// `agentRows` slice of the view state. The view only draws them. Pure: no React, no Map or Set in what is returned (the state is posted to the page).
// view-state.ts and this file import each other; each uses the other only inside functions, never while it loads.
import { everRan, isWorking, latestAttempts, latestTeam, workingTree } from './view-state.js';
import type { HireView, TreeRow, ViewState } from './view-state.js';

/** One lead's ended hires of the latest team, as the Done (this run) section lists them. */
export interface DoneGroup {
  /** The planId of the lead the hires were hired under; undefined for the principal. */
  leadId: string | undefined;
  /** The lead as the line names it: 'principal · main' for the principal, else its name (or seat) and seat. */
  lead: string;
  /** The ended hires this lead hired directly; observers are never among them. */
  hires: HireView[];
  /**
   * How many of them ended, by how: `kind` is the engine's outcome kind (DONE, NOT_PROVEN, LIMIT_KEPT, LIMIT_NOTHING, NOTHING_DONE, CUT_OFF), with
   * the engine's `counted` text of that kind (the first card of that kind gives it). A hire WITHOUT an outcome (an older engine's card) whose state is
   * failed is counted under the legacy kind `failed`, with the text `failed`. Entries are in the order first seen; a hire that is neither is counted under nothing.
   */
  byOutcome: { kind: string; count: number; counted: string }[];
  /** How many hires this lead made in this run were refused or never started: attempts, not ended agents (28h z42). */
  attempted: number;
  /** What the reported costs add up to. */
  cost: number;
  /** How many of them reported no cost. */
  unreported: number;
}

/** One earlier run: what the person asked, the agents it hired that have ended, and what they cost. */
export interface EarlierRun { key: string; task: string; hires: HireView[]; cost: number; unreported: number }

/** One ended observer check with the name of the hire it judged, as listed once under Earlier. */
export interface EndedCheck { check: HireView; judged: string }

/** Everything the Agent Control panel draws that is derived from the hires, the entries and the runs' turns. Plain data. */
export interface AgentRows {
  /** The hires of this run the engine refused or never started. */
  neverStarted: HireView[];
  /** The refused or never started hires of earlier runs. */
  earlierNeverStarted: HireView[];
  /** One card per agent: its latest task, parents re-pointed to the latest task of the agent they were hired under. */
  agents: HireView[];
  /** The agents that are not observers. */
  others: HireView[];
  /** The Hires tree: the hires that work, the failed ones nothing has handled, and what stands under them. */
  rows: TreeRow[];
  /** The ended hires of the latest team that Hires does not show, one group per lead. */
  done: DoneGroup[];
  /** The runs before the latest team, newest first. */
  runs: EarlierRun[];
  /** The ended observer checks of an agent no longer shown, each once. */
  orphanChecks: EndedCheck[];
  /** The working observer checks of an agent not shown, each drawn alone in the running list. */
  aloneChecks: HireView[];
  /** The earlier tasks of each agent, newest first, by the planId of its latest task. */
  earlier: Record<string, HireView[]>;
  /** The observer checks of each agent, by the planId of the hire checked. */
  checks: Record<string, HireView[]>;
}

/**
 * The agents among the hires (28h-bugfixes D4): a hire that continues an agent (the same role and name, which the engine keeps for a continued
 * session) is that agent's new task, so each agent is shown once, by its latest task, with its earlier tasks newest first. A hire hired under an
 * earlier task of an agent stands under the agent.
 */
export function agentsOf(hires: readonly HireView[]): { agents: HireView[]; earlier: Record<string, HireView[]> } {
  const tasksOf = new Map<string, HireView[]>();
  for (const h of hires) {
    const key = h.name ? `${h.seat}\n${h.name}` : `\n${h.planId}`;
    tasksOf.set(key, [...(tasksOf.get(key) ?? []), h]);
  }
  const agentOf = new Map<string, string>();
  const earlier: Record<string, HireView[]> = {};
  const latest: HireView[] = [];
  for (const tasks of tasksOf.values()) {
    const now = tasks[tasks.length - 1];
    tasks.forEach(t => agentOf.set(t.planId, now.planId));
    earlier[now.planId] = tasks.slice(0, -1).reverse();
    latest.push(now);
  }
  const agents = latest.map(h => (h.parentPlanId !== undefined && agentOf.has(h.parentPlanId) && agentOf.get(h.parentPlanId) !== h.parentPlanId
    ? { ...h, parentPlanId: agentOf.get(h.parentPlanId) } : h));
  return { agents, earlier };
}

/**
 * Splits the observers off the agents: an observer is a hire whose seat is 'observer'. Each observer is listed under the planId of the hire it
 * checks (its parentPlanId, already re-parented to the latest arrival of that agent), in the order of the list.
 */
export function splitObservers(agents: readonly HireView[]): { others: HireView[]; checks: Record<string, HireView[]> } {
  const others: HireView[] = [];
  const checks: Record<string, HireView[]> = {};
  for (const h of agents) {
    if (h.seat !== 'observer') { others.push(h); continue; }
    if (h.parentPlanId === undefined) { continue; }
    checks[h.parentPlanId] = [...(checks[h.parentPlanId] ?? []), h];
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
export function endedChecks(agents: readonly HireView[], shown: readonly HireView[], hires: readonly HireView[]): EndedCheck[] {
  const ids = new Set(shown.map(h => h.planId));
  const seen = new Set<string>();
  const out: EndedCheck[] = [];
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
        hires: [], byOutcome: [], attempted: 0, cost: 0, unreported: 0,
      };
      groups.set(lead, group);
    }
    group.hires.push(h);
    // 28hb-235 (FX-C5): the engine's outcome counts the hire; a card without one keeps the legacy word of its state
    const key = h.outcome ? h.outcome.kind : h.state === 'failed' ? 'failed' : undefined;
    if (key !== undefined) {
      const at = group.byOutcome.find(o => o.kind === key);
      if (at) { at.count += 1; } else { group.byOutcome.push({ kind: key, count: 1, counted: h.outcome ? h.outcome.counted : 'failed' }); }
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

/**
 * The latest team with the agents above each of its hires added (28h-bugfixes C2): the team holds the hires the principal made and those
 * under them, not the agents that hired those, so an ended agent whose hired agent is in the team stands in Done with its own lead.
 */
export function teamWithAncestors(team: ReadonlySet<string>, hires: readonly HireView[]): Set<string> {
  const parentOf = new Map(hires.map(h => [h.planId, h.parentPlanId]));
  const out = new Set(team);
  for (const id of team) {
    let up = parentOf.get(id);
    while (up !== undefined && !out.has(up)) { out.add(up); up = parentOf.get(up); }
  }
  return out;
}

/** How many words of a message or brief a run's title keeps. */
const TASK_WORDS = 10;

/** The first words of a message or brief, its first line only, with an ellipsis where words were left out. */
export function firstWords(text: string): string {
  const words = (text.trim().split('\n')[0] ?? '').split(/\s+/).filter(w => w.length > 0);
  return words.length > TASK_WORDS ? words.slice(0, TASK_WORDS).join(' ') + '…' : words.join(' ');
}

/**
 * The runs before the latest team, newest first: each turn that hired anyone, with the message of the person it answered and the hires under
 * them that have ended. A hire no turn of this conversation names (one a reloaded conversation brought back) forms a last run of its own.
 */
export function earlierRuns(state: Pick<ViewState, 'hires' | 'entries' | 'runTurns'>, team: ReadonlySet<string>): EarlierRun[] {
  const byPlan = new Map(state.hires.map(h => [h.planId, h]));
  const taken = new Set<string>(team);
  const groups: { ids: Set<string>; asked: string }[] = [];
  let asked = '';
  for (const entry of state.entries) {
    if (entry.kind === 'user') { asked = entry.text; continue; }
    if (entry.kind !== 'turn') { continue; }
    const ids = new Set<string>();
    for (const part of entry.turn.parts) {
      if (part.kind === 'tool' && part.tool.planId && byPlan.has(part.tool.planId) && !taken.has(part.tool.planId)) { ids.add(part.tool.planId); }
    }
    ids.forEach(id => taken.add(id));
    for (let grown = true; grown;) {
      grown = false;
      for (const h of state.hires) {
        if (h.parentPlanId && ids.has(h.parentPlanId) && !taken.has(h.planId)) { ids.add(h.planId); taken.add(h.planId); grown = true; }
      }
    }
    if (ids.size > 0) { groups.push({ ids, asked }); }
  }
  // The hires the engine's runs put in a turn (sessionRuns) and no entry names: one run per turn, older than every run the entries name, newest
  // turn first. A hire with no turn of its own joins the turn of its parent.
  const turnOf = (h: HireView): number | undefined => state.runTurns[h.planId] ?? (h.parentPlanId ? state.runTurns[h.parentPlanId] : undefined);
  const byTurn = new Map<number, Set<string>>();
  for (const h of state.hires) {
    const turn = turnOf(h);
    if (taken.has(h.planId) || turn === undefined) { continue; }
    byTurn.set(turn, (byTurn.get(turn) ?? new Set<string>()).add(h.planId));
  }
  // a hire no turn names, the engine's runs not having it either, forms the last run of its own, as before
  const unnamed = state.hires.filter(h => !taken.has(h.planId) && turnOf(h) === undefined).map(h => h.planId);
  const runs = groups.map(g => ({ ids: g.ids, asked: g.asked })).reverse();
  for (const turn of [...byTurn.keys()].sort((a, b) => b - a)) { runs.push({ ids: byTurn.get(turn) ?? new Set<string>(), asked: '' }); }
  if (unnamed.length > 0) { runs.push({ ids: new Set(unnamed), asked: '' }); }
  return runs.flatMap(g => {
    const hires = state.hires.filter(h => g.ids.has(h.planId) && !isWorking(h) && everRan(h));
    if (hires.length === 0) { return []; }
    const reported = hires.filter(h => h.costUsd !== undefined);
    // 28h-bugfixes H25 (e): a run is titled with what it did, the task of the hire the turn started, not with the first line of the message it
    // answered (his screenshot of 2026-12-04: runs read "Resume 2a" and "Waiting for my commit by hand: …"); the message only when no task came.
    // The few words the hirer gave come first, as on the agent's own card: a brief that continues an agent opens with the same sentence every
    // time, and ten runs read "You continue Emil 2's run (same seat, your session is…" (his screenshot of 2026-12-06)
    const started = hires.find(h => !h.parentPlanId || !g.ids.has(h.parentPlanId)) ?? hires[0];
    return [{
      key: hires[0].planId,
      task: started.workingOn || firstWords(started.task) || firstWords(g.asked),
      hires,
      cost: reported.reduce((sum, h) => sum + (h.costUsd ?? 0), 0),
      unreported: hires.length - reported.length,
    }];
  });
}

/**
 * The selector: every row the Agent Control panel draws, derived from the hires, the entries and the runs' turns of the state. Pure; the reducer
 * holds the answer as `ViewState.agentRows` and derives it again only when one of those three changed.
 */
export function agentRows(state: Pick<ViewState, 'hires' | 'entries' | 'runTurns'>): AgentRows {
  const team = latestTeam(state);
  const ran = state.hires.filter(everRan);
  // Phase 1b H6: only the refusals of this run are counted; an older one is said once, apart (his words 2026-12-03: "7 releases and 10 restarts")
  const thisRun = latestAttempts(state);
  const neverStarted = state.hires.filter(h => !everRan(h) && thisRun.has(h.planId));
  const earlierNeverStarted = state.hires.filter(h => !everRan(h) && !thisRun.has(h.planId));
  // 28h-bugfixes D4: one card per agent; a hire that continues an agent is its new task, and its earlier tasks are in its fold
  const { agents, earlier } = agentsOf(ran);
  // 28h-bugfixes C2: the observers are checks on an agent, not rows; a failed hire of the latest team stays in Hires until it is handled
  const { others, checks } = splitObservers(agents);
  // 8f-c: an ended check of an agent no longer shown is listed once under Earlier, with the name of the hire it judged
  const orphanChecks = endedChecks(agents, others, state.hires);
  const aloneChecks = unshownChecks(agents, others);
  const rows = workingTree(others, unhandledFailed(others, ran, team));
  const shownIds = new Set(rows.map(r => r.hire.planId));
  // 28h z42: a hire refused or never started under a team lead is in the team (latestTeam grows through parents), so it is this run's attempt
  const done = doneGroups(others, shownIds, teamWithAncestors(team, others), state.hires.filter(h => !everRan(h) && team.has(h.planId)));
  const runs = earlierRuns(state, team);
  return { neverStarted, earlierNeverStarted, agents, others, rows, done, runs, orphanChecks, aloneChecks, earlier, checks };
}
