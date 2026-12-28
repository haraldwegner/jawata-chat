import type { PlanEntry, ToolCallContent, ToolCallStatus, ToolKind } from '@agentclientprotocol/sdk';

import { VIEW_CONTRACT_VERSION, type ViewMessage, type ViewSession } from './view.js';
import { noticeSeatsReleasedBy } from './hire-notices.js';
import { agentRows, type AgentRows } from './agent-rows.js';

/**
 * The view state: what a view shows, folded from the messages the core tells it. The core folds it
 * as it posts, so a view that attaches late is given the state itself (a `snapshot`), and a view that
 * keeps no state of its own folds the same messages with the same {@link reduce}. A pure function:
 * no clock, no host, no input but its two arguments.
 */

/** One tool call as it is shown: what it is, how it stands, what went in and what came out. */
export interface ToolCallView {
  toolCallId: string;
  title: string;
  status: ToolCallStatus;
  kind: ToolKind;
  /** What the agent said it would do it with, as it sent it. */
  input?: unknown;
  /** What came back, as it was sent. */
  output?: unknown;
  /** Diffs, terminal output and other content the call produced. */
  content: ToolCallContent[];
  /** The plan of the hire this call started, when it is a hire call. */
  planId?: string;
}

/** One hired agent as the agents view shows it: what the agent sent in `_meta["jawata/hire"]`, kept by plan. */
export interface HireView {
  planId: string;
  seat: string;
  /** The name the engine gave this hire for its conversation; absent from an older engine's cards. */
  name?: string;
  /** The command the person types for this seat, for example `/refactor`; empty when the agent sent none. */
  seatCommand: string;
  /** What the hire was asked to do: the whole brief its hirer gave. */
  task: string;
  /** What the hire works on, in the few words of the agent that hired it (28h-bugfixes D4); absent from an older engine's cards. */
  workingOn?: string;
  /** The hire that hired this one; absent for a root (a pm). */
  parentPlanId?: string;
  brain: string;
  /** The program's name as a person reads it (Claude Code), from the engine's description of the program; absent from an older engine's cards. */
  brainTitle?: string;
  model: string;
  /** `running`, `compacting`, `stalled`, `done`, `failed`, or `refused` (the engine did not start it). */
  state: string;
  /** Why the engine refused the hire, in its own words; present only when `state` is `refused`. */
  refusal?: string;
  /** The latest line a working hire wrote about what it is doing; absent before it wrote one and once it has ended. */
  step?: string;
  elapsedMs: number;
  tokens: number;
  /** What the agent reported; absent when it reported none (never 0 for a missing figure). */
  costUsd?: number;
  brainSessionId?: string;
  /** How many files the run changed, as the engine counted them when the hire ended; absent when the agent sent no count (never 0 for a missing one). */
  changedFileCount?: number;
  /** Why a failed hire failed, in the engine's words, with the check that did not pass (28h-bugfixes H9); absent for every other hire. */
  endedBecause?: string;
  /** How the engine says the hire ended, in its own kinds and words (28hb-235, FX-C5): `kind` (DONE, NOT_PROVEN, LIMIT_KEPT, LIMIT_NOTHING, NOTHING_DONE, CUT_OFF),
   * the `words` a person reads on the row, and the `counted` text the Done line counts it under; absent for an older engine's card, which keeps its state word. */
  outcome?: { kind: string; words: string; counted: string };
  /** The engine version the hire ran on, from its answer (28h-bugfixes H20 (e)); absent until it has answered. */
  engineVersion?: string;
  /** How the run used jawata, as the engine counted it when the hire ended; absent when the agent sent none. */
  toolUse?: ToolUseView;
  /** The engine's own plan id for this hire, which its registry knows it by; absent until the agent has said it. */
  enginePlan?: string;
  /** What the engine itself saw this hire do while it runs (Phase 1b H3, H5); absent once it has ended or from an older engine. */
  facts?: HireFacts;
  /** The latest calls the hire's brain made, as the engine keeps them while it runs (Phase 1b H5); absent once it has ended. */
  calls?: string[];
  /** The latest jawata calls of the hire with their input and what the engine answered, short (Phase 1b H5); absent once it has ended. */
  answers?: JawataAnswer[];
}

/** One jawata call of a running hire as the engine kept it: the tool, its input and its answer, each cut short (Phase 1b H5). */
export interface JawataAnswer {
  tool: string;
  input?: string;
  answer: string;
  /** The position, in the calls shown, of the call this answers, as the engine tied them (C1b round 2); absent when it could tie none. */
  callIndex?: number;
}

/**
 * What the engine itself saw a running hire do, from what ran and not from what any agent wrote (Phase 1b H3): working in a turn or waiting
 * for its own hires and since when, whom it waits for, its current call and for how long, its last test run, and its own last sentence.
 */
export interface HireFacts {
  state: string;
  sinceSeconds: number;
  waitingFor?: string[];
  /** The lead above it whose answer to its Upward message it waits for (28h-bugfixes H10); absent when it asked nothing or was answered. */
  waitingForLead?: string;
  currentCall?: string;
  currentCallSeconds?: number;
  lastTests?: string;
  lastSaid?: string;
  /** Whole seconds since the hire last wrote text (the engine's lastSaidSeconds); absent when it has written none. */
  lastSaidSeconds?: number;
  /** Set when a working hire has written no STEP line since it began (Phase 1b, row 1b.2): what the engine says of it. */
  kickOff?: string;
  /** How many of the steps of its plan passed, as the ledger says (Phase 1b H3). */
  steps?: string;
  /** How its session started: "new", "continued" (its seat's earlier session, H24) or "from a handover" (H15). */
  session?: string;
}

/** One hire the engine holds as running under the chat (`_jawata/hire/team`, Phase 1b H5): the panel's cards are built from this list. */
export interface TeamRow {
  planId: string;
  name: string;
  seat: string;
  task: string;
  /** The whole brief its hirer gave. */
  brief?: string;
  brain: string;
  model: string;
  /** The engine plan of the hire above this one when that is a hire too; empty for a hire of the principal. */
  parentPlanId: string;
  elapsedMs: number;
  facts: HireFacts;
  calls: string[];
  answers: JawataAnswer[];
}

/** A hire the engine lists as ended lately, with how it ended (C1b R4). */
export interface EndedRow {
  planId: string;
  state: string;
}

/**
 * How one run used jawata (Stage 27 (o)): its calls split into jawata calls, other calls and shell calls on Java. `observed` is false when the
 * run's calls were counted and not named, and the counts are then 0 and mean nothing; a shell call on Java keeps the reason it declared.
 */
export interface ToolUseView {
  observed: boolean;
  jawata: number;
  other: number;
  shellOnJava: { command: string; declared?: string }[];
  /** The jawata calls of the run that failed or were refused, each with the tool, the error code and the engine's message; the engine knows these whatever the stream named. */
  failed: { tool: string; code: string; said?: string }[];
  /** How many of the run's declared steps ended with no passed gate; 0 when every gate passed or the card says nothing of it. */
  stepsOpen: number;
  /** The tools with which the agent program started agents of its own, outside jawata's hierarchy (28h-bugfixes H34); empty when none. */
  ownAgents: string[];
  /** The program, when it can start agents of its own that jawata cannot switch off (28h-bugfixes H34); absent otherwise. */
  ownAgentsUnheld?: string;
}

/** A brain and model the agent offers; the person picks one to replace an agent's. */
export interface BrainChoice {
  brain: string;
  model: string;
}

/** One turn of a hired agent's transcript, read-only. */
export interface TranscriptTurn {
  role: string;
  text: string;
  /** The status of a tool turn's call, when the engine sent one (28hb-2c-C26-25). */
  status?: 'completed' | 'failed' | 'in_progress';
  /** The file change of a tool turn's call, when the engine sent one; oldText is a string, null or absent. */
  diff?: { path: string; oldText?: string | null; newText: string };
  /** The output of a tool turn's call, when the engine sent one. */
  output?: string;
}

/** The hire states that still work (the engine says stalled when it has shown no sign of life for five minutes and stops it at the second ceiling). The one declaration of the working rule.
 * @public the hire-states test imports it from the compiled module to pin the list against the contract's states; it is not part of the view surface. */
export const WORKING_HIRE_STATES: readonly string[] = ['running', 'compacting', 'stalled'];

/** Whether a hire still works: its state is one of {@link WORKING_HIRE_STATES}. */
export const isWorking = (hire: HireView): boolean => WORKING_HIRE_STATES.includes(hire.state);

/**
 * What changes when a call of a hire arrives (28hb-2c I2): the number of its calls, the last of them, the number of its answers and its current
 * call, as the engine's list lays them on the card. The seconds of the facts are left out, so the signal moves with a call and not with a clock.
 * A hire with none of them gives the same text every time.
 */
export function callSignal(hire: HireView): string {
  const calls = hire.calls ?? [];
  const last = calls.length > 0 ? calls[calls.length - 1] : '';
  return [calls.length, last, (hire.answers ?? []).length, hire.facts?.currentCall ?? ''].join('|');
}

/** Whether the hire ran at all: a hire the engine refused before a brain started is an attempt, not an agent (28h z42). */
export const everRan = (hire: HireView): boolean => hire.state !== 'refused' && hire.state !== 'unnamed';

/** What a tool call's `_meta` says about the hire it is, if it is one; undefined when it says nothing usable. */
function hireIn(meta: unknown): HireView | undefined {
  const h = (meta as { 'jawata/hire'?: Record<string, unknown> } | null | undefined)?.['jawata/hire'];
  return h ? hireFromEntry(h) : undefined;
}

/** A hire as the agent describes it (in `_meta` or as the answer to a brain change); undefined when it carries no plan id. */
export function hireFromEntry(h: Record<string, unknown>): HireView | undefined {
  if (typeof h.planId !== 'string') { return undefined; }
  const num = (x: unknown) => (typeof x === 'number' ? x : 0);
  const str = (x: unknown) => (typeof x === 'string' ? x : '');
  return {
    planId: h.planId, seat: str(h.seat), seatCommand: str(h.seatCommand), task: str(h.task), brain: str(h.brain), model: str(h.model),
    state: str(h.state) || 'running', elapsedMs: num(h.elapsedMs), tokens: num(h.tokens),
    ...(typeof h.name === 'string' && h.name !== '' ? { name: h.name } : {}),
    ...(typeof h.refusal === 'string' && h.refusal !== '' ? { refusal: h.refusal } : {}),
    ...(typeof h.endedBecause === 'string' && h.endedBecause !== '' ? { endedBecause: h.endedBecause } : {}),
    ...outcomeOf(h.outcome),
    ...(typeof h.engineVersion === 'string' && h.engineVersion !== '' ? { engineVersion: h.engineVersion } : {}),
    ...(typeof h.step === 'string' && h.step !== '' ? { step: h.step } : {}),
    ...(typeof h.workingOn === 'string' && h.workingOn.trim() !== '' ? { workingOn: h.workingOn.trim() } : {}),
    ...(typeof h.brainTitle === 'string' && h.brainTitle !== '' ? { brainTitle: h.brainTitle } : {}),
    ...(typeof h.costUsd === 'number' ? { costUsd: h.costUsd } : {}),
    ...(typeof h.parentPlanId === 'string' ? { parentPlanId: h.parentPlanId } : {}),
    ...(typeof h.brainSessionId === 'string' ? { brainSessionId: h.brainSessionId } : {}),
    ...(typeof h.changedFileCount === 'number' ? { changedFileCount: h.changedFileCount } : {}),
    ...(typeof h.enginePlan === 'string' && h.enginePlan !== '' ? { enginePlan: h.enginePlan } : {}),
    ...toolUseOf(h.toolUse),
  };
}

/** The engine's `outcome` of a card, as the field to spread into a hire (28hb-235, FX-C5): only an object whose kind, words and counted are strings, with kind and counted not empty; nothing otherwise (an older engine's card). */
function outcomeOf(x: unknown): { outcome?: { kind: string; words: string; counted: string } } {
  if (typeof x !== 'object' || x === null) { return {}; }
  const o = x as { kind?: unknown; words?: unknown; counted?: unknown };
  return typeof o.kind === 'string' && o.kind !== '' && typeof o.words === 'string' && typeof o.counted === 'string' && o.counted !== ''
    ? { outcome: { kind: o.kind, words: o.words, counted: o.counted } } : {};
}

/** The `toolUse` an engine card carries, as the field to spread into a hire; nothing when the card carries none or it is not an object. */
function toolUseOf(x: unknown): { toolUse?: ToolUseView } {
  if (typeof x !== 'object' || x === null) { return {}; }
  const u = x as { observed?: unknown; jawata?: unknown; other?: unknown; shellOnJava?: unknown; failed?: unknown; stepsOpen?: unknown; ownAgents?: unknown };
  const stepsOpen = typeof u.stepsOpen === 'number' && u.stepsOpen > 0 ? u.stepsOpen : 0;
  const ownAgents = (Array.isArray(u.ownAgents) ? u.ownAgents : []).filter((a): a is string => typeof a === 'string' && a !== '');
  const unheld = (x as { ownAgentsUnheld?: unknown }).ownAgentsUnheld;
  const ownAgentsUnheld = typeof unheld === 'string' && unheld !== '' ? { ownAgentsUnheld: unheld } : {};
  const failed = (Array.isArray(u.failed) ? u.failed : []).flatMap(f => {
    const c = f as { tool?: unknown; code?: unknown; said?: unknown };
    return typeof c.tool === 'string'
      ? [{ tool: c.tool, code: typeof c.code === 'string' ? c.code : 'ERROR', ...(typeof c.said === 'string' && c.said !== '' ? { said: c.said } : {}) }]
      : [];
  });
  if (u.observed !== true) { return { toolUse: { observed: false, jawata: 0, other: 0, shellOnJava: [], failed, stepsOpen, ownAgents, ...ownAgentsUnheld } }; }
  const shell = Array.isArray(u.shellOnJava) ? u.shellOnJava : [];
  return {
    toolUse: {
      observed: true,
      failed,
      stepsOpen,
      ownAgents,
      ...ownAgentsUnheld,
      jawata: typeof u.jawata === 'number' ? u.jawata : 0,
      other: typeof u.other === 'number' ? u.other : 0,
      shellOnJava: shell.flatMap(s => {
        const c = s as { command?: unknown; declared?: unknown };
        return typeof c.command === 'string' ? [{ command: c.command, ...(typeof c.declared === 'string' && c.declared !== '' ? { declared: c.declared } : {}) }] : [];
      }),
    },
  };
}

/** A hire in the tree the panel shows, with how deep it sits. */
export interface TreeRow {
  hire: HireView;
  depth: number;
}

/**
 * The hires that work, as the tree they were hired in: a hire shows when it works, when something under it does, or when it belongs to the
 * `team` given (the latest hiring turn's, which stays shown after it ends); a hire whose parent is not in the list is a root. Each hire
 * stands under its parent, in the order they first appeared.
 */
export function workingTree(hires: HireView[], team: ReadonlySet<string> = new Set()): TreeRow[] {
  const known = new Set(hires.map(h => h.planId));
  const children = new Map<string | undefined, HireView[]>();
  for (const h of hires) {
    const parent = h.parentPlanId && known.has(h.parentPlanId) && h.parentPlanId !== h.planId ? h.parentPlanId : undefined;
    children.set(parent, [...(children.get(parent) ?? []), h]);
  }
  const shows = (h: HireView, seen: Set<string>): boolean =>
    isWorking(h) || team.has(h.planId) || (!seen.has(h.planId) && (children.get(h.planId) ?? []).some(c => shows(c, new Set(seen).add(h.planId))));
  const rows: TreeRow[] = [];
  const walk = (parent: string | undefined, depth: number, seen: Set<string>) => {
    for (const h of children.get(parent) ?? []) {
      if (seen.has(h.planId) || !shows(h, seen)) { continue; }
      rows.push({ hire: h, depth });
      walk(h.planId, depth + 1, new Set(seen).add(h.planId));
    }
  };
  walk(undefined, 0, new Set());
  return rows;
}

/**
 * The latest team (Stage 27 (u), his ruling 2026-11-18): the hires the principal made since the person's latest message that led to a hire, and
 * every hire under them. They stay shown after they end, so what each did (how it ended, how many files it changed) is visible; an earlier team
 * is counted, not listed. Empty when no turn of the conversation hired anyone. A hire that never ran is nobody's team (28h z42).
 *
 * <p>28hb-137: the turns the engine starts by itself (a hire's report, an autocontinue resumption) send no message of the person, so all the
 * turns after the person's message belong to the work of that message. Counting only the latest turn that hired split the team: the pm hired
 * in the answer to the message went to the earlier runs.</p>
 */
export function latestTeam(state: Pick<ViewState, 'entries' | 'hires'>): Set<string> {
  const team = new Set<string>();
  const neverRan = new Set(state.hires.filter(h => !everRan(h)).map(h => h.planId));
  for (let i = state.entries.length - 1; i >= 0; i--) {
    const entry = state.entries[i];
    if (entry.kind === 'user' && team.size > 0) { break; }
    if (entry.kind !== 'turn') { continue; }
    for (const part of entry.turn.parts) {
      if (part.kind === 'tool' && part.tool.planId && !neverRan.has(part.tool.planId)) { team.add(part.tool.planId); }
    }
  }
  let grown = true;
  while (grown) {
    grown = false;
    for (const h of state.hires) {
      if (h.parentPlanId && team.has(h.parentPlanId) && !team.has(h.planId)) { team.add(h.planId); grown = true; }
    }
  }
  return team;
}

/**
 * The hires that never started which belong to this run (Phase 1b H6, his words 2026-12-03: refusals of 4.6.17 and 4.6.18 were still counted after
 * about seven releases and ten restarts): those the latest turn that made any hire call drew a card for. An older refusal is no part of this
 * run's count; it is said once, apart, as an earlier one.
 */
export function latestAttempts(state: Pick<ViewState, 'entries' | 'hires'>): Set<string> {
  const neverRan = new Set(state.hires.filter(h => !everRan(h)).map(h => h.planId));
  const here = new Set<string>();
  for (let i = state.entries.length - 1; i >= 0 && here.size === 0; i--) {
    const entry = state.entries[i];
    if (entry.kind !== 'turn') { continue; }
    const hireCalls = entry.turn.parts.filter(part => part.kind === 'tool' && part.tool.planId);
    for (const part of hireCalls) {
      if (part.kind === 'tool' && part.tool.planId && neverRan.has(part.tool.planId)) { here.add(part.tool.planId); }
    }
    if (hireCalls.length > 0) { break; }
  }
  return here;
}

/** The hires with this one added or replaced by its plan, in the order they first appeared. */
function withHire(hires: HireView[], hire: HireView): HireView[] {
  // A card the agent sends again keeps what the engine last said of the running hire (Phase 1b H5) until the next ask replaces it, and loses it once
  // the hire has ended; the engine's plan id, once known, is kept.
  const kept = (old: HireView): HireView => ({
    ...(old.enginePlan && !hire.enginePlan ? { enginePlan: old.enginePlan } : {}),
    ...hire,
    ...(!hire.parentPlanId && old.parentPlanId ? { parentPlanId: old.parentPlanId } : {}),
    ...(isWorking(hire) && !hire.facts && old.facts ? { facts: old.facts, calls: old.calls, answers: old.answers } : {}),
  });
  // C1b R4: a card drawn from the engine's list carries the engine's plan as its id; the agent's own card of that hire takes its place, and the
  // hires under it move with it
  const drawn = hire.enginePlan !== undefined && hire.enginePlan !== hire.planId ? hires.find(h => h.planId === hire.enginePlan) : undefined;
  let base = hires;
  if (drawn) {
    base = hires.map(h => (h.parentPlanId === drawn.planId ? { ...h, parentPlanId: hire.planId } : h));
    base = base.some(h => h.planId === hire.planId) ? base.filter(h => h.planId !== drawn.planId)
      : base.map(h => (h.planId === drawn.planId ? { ...h, planId: hire.planId } : h));
  }
  const put = base.some(h => h.planId === hire.planId) ? base.map(h => (h.planId === hire.planId ? kept(h) : h)) : [...base, hire];
  // An engine that names its hires names each when it opens its plan. A working card with no name that was drawn before a named one had
  // no plan opened for it, so no hire of it runs (28h z42). An engine that names none leaves every card as it sent it.
  const lastNamed = put.reduce((at, h, i) => (h.name ? i : at), -1);
  return put.map((h, i) => (i < lastNamed && !h.name && isWorking(h) ? { ...h, state: 'unnamed' } : h));
}

/**
 * The cards with the engine's list of running hires laid over them (Phase 1b H5, his words: "Greta, running at the stop, was on no card"): each
 * running hire gets its card, drawn from the registry when the panel has none, and the engine's facts, calls and answers; a card the panel has
 * for a hire the engine runs no more keeps its card, whose end comes by the hire's own event, and drops the live facts.
 */
function withTeam(hires: HireView[], running: readonly TeamRow[], ended: readonly EndedRow[] = []): HireView[] {
  const cardOf = (enginePlan: string): HireView | undefined => hires.find(h => h.planId === enginePlan || h.enginePlan === enginePlan);
  let shown = hires;
  for (const row of running) {
    const live = { facts: row.facts, calls: row.calls, answers: row.answers };
    const card = cardOf(row.planId);
    if (card) {
      // C1b A7: a card the nameless rule hid while its hire runs is shown again: the engine runs it, so it is no phantom
      // 28hb-216: the engine's list names the lead; a card with no parent, or one naming no card of the list, takes that lead (never the card itself)
      const lead = row.parentPlanId ? cardOf(row.parentPlanId) : undefined;
      const takesLead = !!lead && lead.planId !== card.planId && !(card.parentPlanId && hires.some(h => h.planId === card.parentPlanId));
      shown = shown.map(h => (h.planId === card.planId ? { ...h, ...live, enginePlan: row.planId, ...(h.name ? {} : { name: row.name }),
        ...(h.state === 'unnamed' ? { state: 'running' } : {}), ...(takesLead && lead ? { parentPlanId: lead.planId } : {}) } : h));
    } else {
      const parent = row.parentPlanId ? cardOf(row.parentPlanId)?.planId ?? row.parentPlanId : undefined;
      // C1b U3: a card drawn from the engine's list carries the brief and, from a card of the same role, the command a person types
      const seatCommand = hires.find(h => h.seat === row.seat && h.seatCommand)?.seatCommand ?? '';
      shown = withHire(shown, {
        planId: row.planId, enginePlan: row.planId, seat: row.seat, seatCommand, task: row.brief ?? '', name: row.name, brain: row.brain, model: row.model,
        state: 'running', elapsedMs: row.elapsedMs, tokens: 0, ...(row.task ? { workingOn: row.task } : {}), ...(parent ? { parentPlanId: parent } : {}),
        ...live,
      });
    }
  }
  const runs = new Set(running.map(r => r.planId));
  // C1b R4: a card still working whose hire the engine lists as ended takes that end, so no card stays working after its hire is gone
  const endOf = new Map(ended.map(e => [e.planId, e.state]));
  // C3 (28h-z42): once the engine has answered with a hire, a card still working that is in neither of its lists is a hire it no longer runs:
  // it becomes unnamed (an attempt, not an agent). An empty answer changes nothing.
  const answered = running.length + ended.length > 0;
  return shown.map(h => {
    const gone = endOf.get(h.enginePlan ?? h.planId) ?? endOf.get(h.planId);
    if (gone && isWorking(h) && !runs.has(h.enginePlan ?? h.planId)) { return { ...h, state: gone, facts: undefined, calls: undefined, answers: undefined }; }
    if (answered && isWorking(h) && !runs.has(h.planId) && !(h.enginePlan !== undefined && runs.has(h.enginePlan))) {
      return { ...h, state: 'unnamed', facts: undefined, calls: undefined, answers: undefined };
    }
    return h.facts && !runs.has(h.enginePlan ?? h.planId) ? { ...h, facts: undefined, calls: undefined, answers: undefined } : h;
  });
}

/** A change the agent proposes and waits to have accepted or rejected: what it is, the diffs, the choices it offered. */
export interface ProposalView {
  requestId: string;
  /** The role of the agent that proposes the change (28i-C14-3), from the engine's proposal marker; absent when the engine sends none. */
  seat?: string;
  title: string;
  diffs: { path: string; oldText?: string | null; newText: string }[];
  options: { optionId: string; name: string; kind: string }[];
}

/** A session the agent says it has (`session/list`), as the history shows it. */
export interface PastSession {
  sessionId: string;
  title?: string | null;
  updatedAt?: string | null;
  /** Which client the conversation was had in, as the agent names it in `_meta` (`jawata-agent`, `claude-code`, `cursor`); absent when it does not say. */
  client?: string | null;
  /** The name a person knows that client by, as the agent gives it in `_meta` ("Claude Code", "jawata"); the page shows it as the agent wrote it. */
  clientName?: string | null;
  /** True for a session listed for this window's workspace, false for another workspace's; absent counts as this window's own. */
  own?: boolean;
}

/** The sessions the agent listed, a page at a time. */
interface HistoryView {
  sessions: PastSession[];
  /** The cursor of the next page, if the agent has more. */
  nextCursor: string | null;
}

/** One piece of an answer; an answer is these in the order they came. */
export type PartView =
  | { kind: 'text'; text: string }
  | { kind: 'thought'; text: string }
  | { kind: 'tool'; tool: ToolCallView };

/** One answer of the agent: its parts, and whether the answer is over (what follows begins another). */
interface TurnView {
  parts: PartView[];
  ended: boolean;
}

/** A prompt as the person sent it: the words, and the names of the files that went with them. */
interface PromptView {
  text: string;
  files: string[];
  /** The pictures sent with it, as data URLs; absent when none was (28h D57 (b)). */
  images?: string[];
}

/** A prompt that waits behind the running turn, with the number the core gave it: the page names that number to take it out (28i R1.1 D25). */
interface WaitingPrompt extends PromptView {
  id: number;
}

/** What the conversation holds, in order. */
type EntryView =
  | ({ kind: 'user' } & PromptView)
  | { kind: 'turn'; turn: TurnView }
  | { kind: 'error'; message: string };

/** The side thread (CR3): a few short exchanges with the agent in a session of their own, apart from the conversation. */
interface SideView {
  entries: EntryView[];
  /** A side answer is on its way: the person cannot ask another until it ends. */
  processing: boolean;
}

/** The consult: a side thread of the consultant's own, with the agent that answers it, as the engine says it; empty until it does. */
interface ConsultView extends SideView {
  agent: string;
}

export interface ViewState {
  contractVersion: number;
  /** Set when a message spoke another version of the contract than this one: nothing else is folded, and the view says so. */
  mismatch?: number;
  session: ViewSession | null;
  entries: EntryView[];
  /** The agent's current plan; each update replaces it. It is not part of the conversation. */
  plan: PlanEntry[] | null;
  /** A turn is running: the person cannot send, and can cancel. */
  processing: boolean;
  /** A session is being loaded: its history is replaying. */
  loading: boolean;
  /** Files the person attached for the next prompt. */
  attachments: { path: string; name: string; image?: string }[];
  /** Prompts typed during a turn, to be sent when it ends, oldest first; each can be taken out before then, by its number. */
  queued: WaitingPrompt[];
  /** The agents hired in this conversation, as the agent last said about each. Not part of the conversation. */
  hires: HireView[];
  /** The transcripts the person asked for, by plan. */
  transcripts: Record<string, TranscriptTurn[]>;
  /** The brains the agent offers, once the page asked; null until then. Not part of the conversation. */
  brains: BrainChoice[] | null;
  /** The engine's candidates for the last word the page asked about; null until one is asked. */
  completion: { before: string; prefix?: string; candidates: string[]; phrase?: string } | null;
  /** The two switches of the ABC menu: whether the words from the person's list are asked, and the sentences from the model. Both on when a chat starts. */
  completionSwitches: { list: boolean; model: boolean };
  /** The grey text of the input as it has arrived for the newest request; null until a request starts. */
  phrase: { requestId: number; typed: string; text: string; words: number; done: boolean; correction: { from: string; to: string } | null } | null;
  /** The stored brain and model of each seat, for the next hire. A card shows what its hire was started with, not this. */
  seatChoices: Record<string, { brain: string; model: string }>;
  /** The sentence last said about a stored choice, or empty. */
  choiceNote: string;
  /** Proposals waiting for an answer, oldest first. */
  proposals: ProposalView[];
  /** What the agent last listed as its sessions; null until the page asked. It is the agent's list: the chat keeps none of its own. */
  history: HistoryView | null;
  /** What the person has typed and not sent: kept here so a page that reloads has it back. */
  draft: string;
  /** How many times the chat was cleared or a new conversation begun, which takes the draft: a page that sees this change empties its field. */
  draftResets: number;
  /** What the person typed in the chat and sent, newest first; it belongs to the person, so no clear, load or other conversation takes it. */
  inputHistory: string[];
  /** The side thread, if one is open; null when none is. It belongs to the conversation: a cleared, loaded or other conversation has none. */
  side: SideView | null;
  /** The consult, if one is open (28h-bugfixes 1a M7); it belongs to the conversation as btw does. */
  consult: ConsultView | null;
  /**
   * What keeps an agent from loading, by agent (a seat, or main), as the engine last said it (`jawata/loadError`); an agent that loads again
   * is taken out. Since 28hb-135 it holds each seat of the working chain whose hire cannot start, said when autocontinue goes on or main hires
   * a pm. Agent Control shows it; it belongs to the conversation.
   */
  notLoaded: Record<string, string>;
  /** How many turns are older than the first one held, as the engine said on the last load or page; 0 when there are none. It belongs to the conversation. */
  earlierTurns: number;
  /** An ask for an older page is open. It belongs to the conversation. */
  olderAsking: boolean;
  /** The engine's turn number of each hire, by plan, as the engine's runs say. It belongs to the conversation. */
  runTurns: Record<string, number>;
  /**
   * The rows of the Agent Control panel, derived from `hires`, `entries` and `runTurns` by {@link agentRows} and held here: the reducer derives them
   * again only when one of the three changed, and the view only draws them. Plain data.
   */
  agentRows: AgentRows;
}

/** What the agents added to the state, and the paging of the conversation, as it is when there is no conversation. */
const noAgents = () => ({
  hires: [] as HireView[], transcripts: {} as Record<string, TranscriptTurn[]>, proposals: [] as ProposalView[],
  earlierTurns: 0, olderAsking: false, runTurns: {} as Record<string, number>,
  agentRows: agentRows({ hires: [], entries: [], runTurns: {} }),
});

export function initialViewState(): ViewState {
  return { contractVersion: VIEW_CONTRACT_VERSION, session: null, entries: [], plan: null, processing: false, loading: false, attachments: [], queued: [], ...noAgents(), history: null, draft: '', draftResets: 0, inputHistory: [], side: null, consult: null, brains: null, completion: null, completionSwitches: { list: true, model: true }, phrase: null, seatChoices: {}, choiceNote: '', notLoaded: {} };
}

/**
 * Folding a long history one message at a time copies the list of turns and an answer's parts for every message, which costs the
 * square of the history. Folding a batch ({@link reduceAll}) lets the arrays that the batch itself made be changed in place; they
 * stop being the batch's own when it ends, so no state that is handed on is ever changed afterwards. One implementation of the
 * rules: a single message is a batch of one whose arrays are all copied.
 */
let owned: WeakSet<object> | null = null;
const ownedHere = (items: object): boolean => owned !== null && owned.has(items);
function made<T>(items: T[]): T[] {
  owned?.add(items);
  return items;
}
/** The items with `item` added at the end. */
function appending<T>(items: T[], item: T): T[] {
  if (ownedHere(items)) { items.push(item); return items; }
  return made([...items, item]);
}
/** The items with the last one replaced by `item`. */
function replacingLast<T>(items: T[], item: T): T[] {
  if (ownedHere(items)) { items[items.length - 1] = item; return items; }
  const copy = items.slice();
  copy[copy.length - 1] = item;
  return made(copy);
}
/** The items with the one at `at` replaced by `item`. */
function replacingAt<T>(items: T[], at: number, item: T): T[] {
  if (ownedHere(items)) { items[at] = item; return items; }
  const copy = items.slice();
  copy[at] = item;
  return made(copy);
}

/** The last entry as an answer that is still going, if it is one. */
function openTurn(state: ViewState): TurnView | undefined {
  const last = state.entries[state.entries.length - 1];
  return last && last.kind === 'turn' && !last.turn.ended ? last.turn : undefined;
}

/** The state with the last answer, if there is one, over. */
function withTurnEnded(state: ViewState): ViewState {
  const last = state.entries[state.entries.length - 1];
  if (!last || last.kind !== 'turn' || last.turn.ended) { return state; }
  return { ...state, entries: replacingLast(state.entries, { kind: 'turn', turn: { ...last.turn, ended: true } }) };
}

/** The state with `change` applied to the open answer's parts; a new answer is begun if none is open. */
function withParts(state: ViewState, change: (parts: PartView[]) => PartView[]): ViewState {
  const open = openTurn(state);
  const parts = change(open ? open.parts : []);
  const turn: TurnView = { parts, ended: false };
  return open
    ? { ...state, entries: replacingLast(state.entries, { kind: 'turn', turn }) }
    : { ...state, entries: appending(state.entries, { kind: 'turn', turn }) };
}

/** Add words to the last part if it is of this kind, else begin a part. */
function appended(parts: PartView[], kind: 'text' | 'thought', text: string): PartView[] {
  const last = parts[parts.length - 1];
  return last && last.kind === kind
    ? replacingLast(parts, { kind, text: last.text + text })
    : appending(parts, { kind, text });
}

function withSession(state: ViewState, change: (session: ViewSession) => ViewSession): ViewState {
  return state.session ? { ...state, session: change(state.session) } : state;
}

/** A picture's data URL, from a content block that carries one; undefined for any other block (28h D57 (b)). */
function imageOf(content: unknown): string | undefined {
  const c = content as { type?: unknown; mimeType?: unknown; data?: unknown } | undefined;
  return c && c.type === 'image' && typeof c.mimeType === 'string' && typeof c.data === 'string' && c.data ? `data:${c.mimeType};base64,${c.data}` : undefined;
}

function textOf(content: unknown): string | undefined {
  const c = content as { type?: unknown; text?: unknown } | undefined;
  return c && c.type === 'text' && typeof c.text === 'string' ? c.text : undefined;
}

type ToolUpdate = Extract<Extract<ViewMessage, { type: 'sessionUpdate' }>['update'], { sessionUpdate: 'tool_call_update' }>;

/** An update names only what changed: what it leaves out stays as it was. */
function mergedTool(old: ToolCallView, update: ToolUpdate): ToolCallView {
  return {
    ...old,
    title: update.title || old.title,
    status: update.status ?? old.status,
    kind: update.kind ?? old.kind,
    ...(update.rawInput !== undefined ? { input: update.rawInput } : {}),
    ...(update.rawOutput !== undefined ? { output: update.rawOutput } : {}),
    content: update.content ?? old.content,
  };
}

/** The state with the tool call this update names merged with what it says; unchanged if no answer holds that call. */
function withUpdatedTool(state: ViewState, update: ToolUpdate, planId?: string): ViewState {
  for (let i = state.entries.length - 1; i >= 0; i--) {
    const entry = state.entries[i];
    if (entry.kind !== 'turn') { continue; }
    // the call an update names is almost always one of the latest
    let at = entry.turn.parts.length - 1;
    while (at >= 0) { const p = entry.turn.parts[at]; if (p.kind === 'tool' && p.tool.toolCallId === update.toolCallId) { break; } at--; }
    if (at < 0) { continue; }
    const part = entry.turn.parts[at] as Extract<PartView, { kind: 'tool' }>;
    const merged = mergedTool(part.tool, update);
    const parts = replacingAt(entry.turn.parts, at, { kind: 'tool', tool: planId ? { ...merged, planId } : merged });
    return { ...state, entries: replacingAt(state.entries, i, { kind: 'turn', turn: { ...entry.turn, parts } }) };
  }
  return state;
}

/** The state without the card of the hire the call with this id made, while that hire is still working; unchanged when the call made none. */
function withoutHireOfCall(state: ViewState, toolCallId: string): ViewState {
  for (const entry of state.entries) {
    if (entry.kind !== 'turn') { continue; }
    for (const part of entry.turn.parts) {
      if (part.kind !== 'tool' || part.tool.toolCallId !== toolCallId || part.tool.planId === undefined) { continue; }
      const planId = part.tool.planId;
      return { ...state, hires: state.hires.filter(h => h.planId !== planId || !isWorking(h)) };
    }
  }
  return state;
}

/** The state with the engine's notice of an agent that cannot load (`jawata/loadError`) kept, or taken back when its reason is empty (28hb-135). */
function withNotLoaded(state: ViewState, meta: unknown): ViewState {
  const notice = (meta as { 'jawata/loadError'?: { agent?: unknown; why?: unknown } } | null | undefined)?.['jawata/loadError'];
  if (!notice || typeof notice.agent !== 'string' || typeof notice.why !== 'string') { return state; }
  const { [notice.agent]: _was, ...others } = state.notLoaded;
  return { ...state, notLoaded: notice.why ? { ...others, [notice.agent]: notice.why } : others };
}

/** The state with a hire card kept (`withHire`), and the notices that card releases (ruling 42) taken out of `notLoaded`: a notice leaves with its hire. */
function withHireCard(state: ViewState, hire: HireView): ViewState {
  const released = noticeSeatsReleasedBy(hire, state.hires);
  const notLoaded = Object.fromEntries(Object.entries(state.notLoaded).filter(([agent]) => !released.includes(agent)));
  return { ...state, hires: withHire(state.hires, hire), notLoaded };
}

function reduceUpdate(state: ViewState, update: Extract<ViewMessage, { type: 'sessionUpdate' }>['update']): ViewState {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk': {
      const text = textOf(update.content);
      if (!text) { return state; }
      // leading whitespace alone does not begin an answer
      if (!openTurn(state) && !text.trim()) { return state; }
      return withParts(state, parts => appended(parts, 'text', text));
    }
    case 'agent_thought_chunk': {
      const text = textOf(update.content);
      if (text === undefined) { return state; }
      // a thought of no words, which begins no thought, shows nothing: "nothing when it sends none"
      const goingOn = openTurn(state)?.parts.at(-1)?.kind === 'thought';
      if (!goingOn && !text.trim()) { return state; }
      return withParts(state, parts => appended(parts, 'thought', text));
    }
    case 'user_message_chunk': {
      // only a replayed session carries the person's earlier messages; they end the answer before them
      const image = imageOf(update.content);
      const text = textOf(update.content);
      if (text === undefined && image === undefined) { return state; }
      const ended = withTurnEnded(state);
      const last = ended.entries[ended.entries.length - 1];
      if (image !== undefined) {
        // a picture the agent replays belongs to the message it came with (28h D57 (b)): Claude replays it as a block of its own
        return last && last.kind === 'user'
          ? { ...ended, entries: replacingLast(ended.entries, { ...last, images: [...(last.images ?? []), image] }) }
          : { ...ended, entries: appending(ended.entries, { kind: 'user', text: '', files: [], images: [image] }) };
      }
      if (text === undefined) { return state; }
      if (last && last.kind === 'user') {
        return { ...ended, entries: replacingLast(ended.entries, { ...last, text: last.text + text }) };
      }
      return { ...ended, entries: appending(ended.entries, { kind: 'user', text, files: [] }) };
    }
    case 'tool_call': {
      const hire = hireIn(update._meta);
      const tool: ToolCallView = {
        toolCallId: update.toolCallId,
        title: update.title || 'Tool Call',
        status: update.status ?? 'pending',
        kind: update.kind ?? 'other',
        ...(update.rawInput !== undefined ? { input: update.rawInput } : {}),
        ...(update.rawOutput !== undefined ? { output: update.rawOutput } : {}),
        content: update.content ?? [],
        ...(hire ? { planId: hire.planId } : {}),
      };
      // A card the engine makes for a hire that another hire issued names its parent: it is a hire and no call of the principal, so each call the
      // principal lists names the hire that call started (28h z92).
      const withTool = hire?.parentPlanId ? state : withParts(state, parts => appending(parts, { kind: 'tool', tool }));
      return hire ? withHireCard(withTool, hire) : withTool;
    }
    case 'tool_call_update': {
      const hire = hireIn(update._meta);
      const noted = hire ? withHireCard(state, hire) : state;
      // A hire call that comes back failed with no card in the update was refused or went out empty: no hire exists for it (28h D57 (i)),
      // so the card its earlier updates made goes. A card the agent sends as failed is a hire that ran, and stays.
      const kept = !hire && update.status === 'failed' ? withoutHireOfCall(noted, update.toolCallId) : noted;
      return withUpdatedTool(kept, update, hire?.planId);
    }
    case 'plan':
      return { ...state, plan: update.entries };
    case 'current_mode_update':
      return withSession(state, s => s.modes ? { ...s, modes: { ...s.modes, currentModeId: update.currentModeId } } : s);
    case 'config_option_update':
      return withSession(state, s => ({ ...s, configOptions: update.configOptions }));
    case 'available_commands_update':
      return withSession(state, s => ({ ...s, availableCommands: update.availableCommands }));
    case 'session_info_update': {
      const titled = update.title === undefined ? state : withSession(state, s => ({ ...s, title: update.title }));
      return withNotLoaded(titled, update._meta);
    }
    default:
      return state;
  }
}

/**
 * The state with `change` applied to the side thread's entries by the conversation's own rules (an answer's parts, a tool call, an
 * ended turn), and its running flag set when given. The side thread keeps no plan or hires: what the change puts there is dropped.
 */
function withSide(state: ViewState, thread: 'consult' | undefined, change: (inner: ViewState) => ViewState, processing?: boolean): ViewState {
  if (thread === 'consult') {
    const consult = state.consult ?? { entries: [], processing: false, agent: '' };
    const inner = change({ ...state, entries: consult.entries });
    return { ...state, consult: { ...consult, entries: inner.entries, processing: processing ?? consult.processing } };
  }
  const side = state.side ?? { entries: [], processing: false };
  const inner = change({ ...state, entries: side.entries });
  return { ...state, side: { entries: inner.entries, processing: processing ?? side.processing } };
}

const threadOf = (state: ViewState, thread: 'consult' | undefined): SideView | null => thread === 'consult' ? state.consult : state.side;

/** The first prompt in the queue is the one that was just sent, if it says what was sent. */
function withoutQueuedHead(queued: WaitingPrompt[], sent: PromptView): WaitingPrompt[] {
  const head = queued[0];
  return head && head.text === sent.text && head.files.join('\n') === sent.files.join('\n') ? queued.slice(1) : queued;
}

/**
 * Fold many messages into the state in one pass: the same rules as {@link reduce}, at a cost that grows with the number of
 * messages and not with its square. What comes out is a state like any other; none of it is changed afterwards.
 */
export function reduceAll(state: ViewState, messages: ViewMessage[]): ViewState {
  const outer = owned;
  owned = new WeakSet();
  try {
    let folded = state;
    for (const message of messages) { folded = reduceMessage(folded, message); }
    return withRowsOf(state, folded);
  } finally { owned = outer; }
}

/**
 * The state `after` a fold that began at `before`, carrying the Agent Control rows: when hires, entries and runTurns are the very objects `before`
 * held, `before`'s rows are still right and are carried unchanged; otherwise they are derived again. A state with a version mismatch is as it is.
 */
function withRowsOf(before: ViewState, after: ViewState): ViewState {
  if (after.mismatch !== undefined) { return after; }
  if (after.hires === before.hires && after.entries === before.entries && after.runTurns === before.runTurns) {
    return after.agentRows === before.agentRows ? after : { ...after, agentRows: before.agentRows };
  }
  return { ...after, agentRows: agentRows(after) };
}

/** The sentence a replayed message gets when a picture the chat sent did not come back with it (the cursor agent does not keep pictures). */
const PICTURE_NOT_KEPT = 'Cursor does not keep pictures; this one was not kept';

/**
 * A replayed session whose agent lost a picture: each user message that shows fewer pictures than the chat recorded for it (`sent`, the
 * count of each user message in order, 0 for none) gets the sentence on a line of its own, once however many were lost. Pure: a new state.
 */
export function withPicturesNotKept(state: ViewState, sent: readonly number[]): ViewState {
  let index = -1;
  const entries = state.entries.map((entry): EntryView => {
    if (entry.kind !== 'user') { return entry; }
    index += 1;
    if ((entry.images?.length ?? 0) >= (sent[index] ?? 0)) { return entry; }
    return { ...entry, text: entry.text === '' ? PICTURE_NOT_KEPT : `${entry.text}\n${PICTURE_NOT_KEPT}` };
  });
  return { ...state, entries, agentRows: agentRows({ hires: state.hires, entries, runTurns: state.runTurns }) };
}

/** Fold one message into the state; the Agent Control rows are derived again only when hires, entries or runTurns changed. */
export function reduce(state: ViewState, message: ViewMessage): ViewState {
  return withRowsOf(state, reduceMessage(state, message));
}

/** The rules of {@link reduce}, without the rows of Agent Control: those are put on the result by {@link withRowsOf}. */
function reduceMessage(state: ViewState, message: ViewMessage): ViewState {
  if (state.mismatch !== undefined) { return state; }
  switch (message.type) {
    case 'state': {
      if (message.contractVersion !== VIEW_CONTRACT_VERSION) { return { ...state, mismatch: message.contractVersion }; }
      // the state of the same session changes what is shown about it; another session, or none, begins a conversation afresh
      const same = (message.session?.sessionId ?? null) === (state.session?.sessionId ?? null);
      return { ...(same ? state : { ...initialViewState(), history: state.history, draft: state.draft, draftResets: state.draftResets, inputHistory: state.inputHistory, completionSwitches: state.completionSwitches }), contractVersion: message.contractVersion, session: message.session };
    }
    case 'snapshot':
      return message.state.contractVersion === VIEW_CONTRACT_VERSION ? message.state : { ...state, mismatch: message.state.contractVersion };
    case 'sessionUpdate':
      return reduceUpdate(state, message.update);
    case 'userPrompt': {
      const sent: PromptView = { text: message.text, files: message.files ?? [] };
      const ended = withTurnEnded(state);
      const images = message.images && message.images.length > 0 ? { images: message.images } : {};
      return { ...ended, attachments: [], queued: withoutQueuedHead(state.queued, sent), entries: appending(ended.entries, { kind: 'user', ...sent, ...images }) };
    }
    case 'promptQueued':
      return { ...state, attachments: [], queued: [...state.queued, { id: message.id, text: message.text, files: message.files ?? [] }] };
    case 'promptDropped':
      return state.queued.some(q => q.id === message.id) ? { ...state, queued: state.queued.filter(q => q.id !== message.id) } : state;
    case 'promptStart':
      return { ...withTurnEnded(state), processing: true };
    case 'promptEnd':
      return { ...withTurnEnded(state), processing: false };
    case 'error': {
      const ended = withTurnEnded(state);
      return { ...ended, entries: appending(ended.entries, { kind: 'error', message: message.message }) };
    }
    case 'modesUpdate':
      return withSession(state, s => ({ ...s, modes: message.modes }));
    case 'modelsUpdate':
      return withSession(state, s => ({ ...s, models: message.models }));
    case 'configOptionsUpdate':
      return withSession(state, s => ({ ...s, configOptions: message.configOptions }));
    case 'sessionInfoUpdate':
      return withSession(state, s => ({ ...s, title: message.title }));
    case 'loadSessionStart':
      return { ...state, entries: [], plan: null, loading: true, processing: false, queued: [], side: null, consult: null, ...noAgents() };
    case 'loadSessionEnd':
      return { ...withTurnEnded(state), loading: false };
    case 'clearChat':
      return { ...state, entries: [], plan: null, processing: false, attachments: [], queued: [], side: null, consult: null, ...noAgents(), draft: '', draftResets: state.draftResets + 1, phrase: null };
    case 'draft':
      return { ...state, draft: message.text };
    case 'inputHistory':
      return { ...state, inputHistory: message.entries };
    case 'sessionList': {
      const before = message.append && state.history ? state.history.sessions : [];
      return { ...state, history: { sessions: [...before, ...message.sessions], nextCursor: message.nextCursor } };
    }
    case 'permissionRequest':
      return { ...state, proposals: [...state.proposals, { requestId: message.requestId, ...(message.seat === undefined ? {} : { seat: message.seat }), title: message.title, diffs: message.diffs, options: message.options }] };
    case 'permissionResolved':
      return { ...state, proposals: state.proposals.filter(p => p.requestId !== message.requestId) };
    case 'brainList':
      return { ...state, brains: message.brains };
    case 'completion':
      return { ...state, completion: { before: message.before, ...(message.prefix === undefined ? {} : { prefix: message.prefix }), candidates: message.candidates, ...(message.phrase === undefined ? {} : { phrase: message.phrase }) } };
    case 'phraseStart':
      return { ...state, phrase: { requestId: message.requestId, typed: message.typed, text: '', words: 0, done: false, correction: null } };
    case 'phraseWord': {
      const p = state.phrase;
      if (p === null || p.requestId !== message.requestId || message.index !== p.words) {
        return state;
      }
      return { ...state, phrase: { ...p, text: p.text + message.word, words: p.words + 1, done: message.last } };
    }
    case 'phraseCorrection': {
      const p = state.phrase;
      if (p === null || p.requestId !== message.requestId) {
        return state;
      }
      return { ...state, phrase: { ...p, correction: { from: message.from, to: message.to } } };
    }
    case 'seatChoice':
      return {
        ...state,
        choiceNote: message.applies,
        seatChoices: { ...state.seatChoices, [message.seat]: { brain: message.brain, model: message.model } },
      };
    case 'hireChanged':
      return withHireCard(state, message.hire);
    case 'teamTruth':
      return { ...state, hires: withTeam(state.hires, message.running, message.ended ?? []) };
    case 'hireTranscript':
      return { ...state, transcripts: { ...state.transcripts, [message.planId]: message.turns } };
    case 'earlierTurns':
      return { ...state, earlierTurns: message.count };
    case 'olderAsking':
      return { ...state, olderAsking: true };
    case 'olderPage': {
      // the page's updates are folded as the replay's are, from an empty conversation, and put before the entries held; a hire the page
      // shows that the chat holds keeps the card it holds, the page being older
      const folded = withTurnEnded(reduceAll({ ...state, entries: [], hires: [] }, message.updates.map((update): ViewMessage => ({ type: 'sessionUpdate', update, sessionId: '' }))));
      const pageHires = folded.hires.filter(h => !state.hires.some(held => held.planId === h.planId));
      return { ...state, entries: [...folded.entries, ...state.entries], hires: [...state.hires, ...pageHires], earlierTurns: message.earlierTurns, olderAsking: false };
    }
    case 'sessionRuns': {
      // a hire the chat holds keeps its card; one it does not hold is added the way a hire card of a tool call is
      let next = state;
      const runTurns = { ...state.runTurns };
      for (const row of message.runs) {
        const hire = hireFromEntry(row.card as Record<string, unknown>);
        if (!hire) { continue; }
        runTurns[hire.planId] = row.turn;
        if (!next.hires.some(h => h.planId === hire.planId)) { next = withHireCard(next, hire); }
      }
      return { ...next, runTurns };
    }
    case 'sideAsked':
      return withSide(state, message.thread, inner => {
        const ended = withTurnEnded(inner);
        return { ...ended, entries: appending(ended.entries, { kind: 'user', text: message.text, files: [] }) };
      }, true);
    case 'sideUpdate':
      return threadOf(state, message.thread) ? withSide(state, message.thread, inner => reduceUpdate(inner, message.update)) : state;
    case 'sideEnd':
      return threadOf(state, message.thread) ? withSide(state, message.thread, withTurnEnded, false) : state;
    case 'sideError':
      return threadOf(state, message.thread) ? withSide(state, message.thread, inner => {
        const ended = withTurnEnded(inner);
        return { ...ended, entries: appending(ended.entries, { kind: 'error', message: message.message }) };
      }, false) : state;
    case 'sideClosed':
      return message.thread === 'consult' ? { ...state, consult: null } : { ...state, side: null };
    case 'consultAgent':
      return state.consult ? { ...state, consult: { ...state.consult, agent: [message.brain, message.model].filter(Boolean).join(' · ') } } : state;
    case 'file-attached':
      return { ...state, attachments: [...state.attachments, { path: message.path, name: message.name, ...(message.image ? { image: message.image } : {}) }] };
    case 'file-detached':
      return { ...state, attachments: state.attachments.filter(a => a.path !== message.path) };
  }
}

/** What goes on now, as the working line says it beside its dots and seconds. */
export interface Activity {
  kind: 'thinking' | 'tool' | 'delegating' | 'waiting';
  /** The words on the line: "Thinking", the tool's title, "Delegating to Rafael · pm", "Waiting on Rafael · pm". */
  label: string;
  /** What opening the line shows: the thought so far, what went into the tool, the prompt the hire was sent. Absent when there is no more. */
  detail?: string;
}

/** A hire as the line names it: its name and its seat, or its seat alone. */
const hireName = (hire: HireView): string => (hire.name ? `${hire.name} · ${hire.seat}` : hire.seat);

/**
 * What the agent does now, from the send until answer text starts: the tool in use (a hire call says whom it delegates to and the prompt
 * it sent), else the hire it waits on while one works, else that it thinks. Nothing while answer text is the latest part, and nothing
 * between turns: the answer replaces the line.
 */
export function activityLine(state: ViewState): Activity | null {
  if (!state.processing) { return null; }
  const parts = openTurn(state)?.parts ?? [];
  const last = parts[parts.length - 1];
  if (last && last.kind === 'text') { return null; }
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i];
    if (part.kind === 'text') { break; }
    if (part.kind !== 'tool' || (part.tool.status !== 'pending' && part.tool.status !== 'in_progress')) { continue; }
    const hire = part.tool.planId ? state.hires.find(h => h.planId === part.tool.planId) : undefined;
    if (hire) { return { kind: 'delegating', label: `Delegating to ${hireName(hire)}`, ...(hire.task ? { detail: hire.task } : {}) }; }
    const input = part.tool.input === undefined ? '' : typeof part.tool.input === 'string' ? part.tool.input : JSON.stringify(part.tool.input, null, 2);
    return { kind: 'tool', label: part.tool.title, ...(input && input !== '{}' ? { detail: input } : {}) };
  }
  const working = state.hires.filter(isWorking);
  if (working.length > 0) {
    const latest = working[working.length - 1];
    const others = working.length > 1 ? ` and ${working.length - 1} more` : '';
    return { kind: 'waiting', label: `Waiting on ${hireName(latest)}${others}`, ...(latest.task ? { detail: latest.task } : {}) };
  }
  return { kind: 'thinking', label: 'Thinking', ...(last && last.kind === 'thought' && last.text.trim() ? { detail: last.text } : {}) };
}
