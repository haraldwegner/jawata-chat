import type { RecordedLine } from './recording.js';

/**
 * Level 1 of the contract: jawata's extensions. They sit only in ACP's own extension points (`_meta`
 * on an object, or a method whose name starts with `_`), so a plain client never needs them
 * (ARCHITECTURE-acp-host-contract.md, E1 to E6; the architecture's table is their one source).
 */

/** E1: the group of an advertised command, in `_meta["jawata/group"]`. */
export const META_GROUP = 'jawata/group';
export const COMMAND_GROUPS = ['command', 'seat', 'skill'] as const;
export type CommandGroup = (typeof COMMAND_GROUPS)[number];

/** E3: a hire as a tool call, in `_meta["jawata/hire"]` of `tool_call` and `tool_call_update`. */
export const META_HIRE = 'jawata/hire';
/** The role pick the engine sends as a `session_info_update` in `_meta`: seat, brain, model and `applies` (all strings, no other member). */
export const META_SEAT_CHOICE = 'jawata/seatChoice';
/** The proposal marker on a `session/request_permission` request, in `_meta`: planId and seat (both strings, no other member). */
export const META_PROPOSAL = 'jawata/proposal';
const PROPOSAL_FIELDS = ['planId', 'seat'] as const;
const SEAT_CHOICE_FIELDS = ['seat', 'brain', 'model', 'applies'] as const;
export const HIRE_STATES = ['running', 'compacting', 'stalled', 'done', 'failed', 'refused'] as const;
export type HireState = (typeof HIRE_STATES)[number];
export interface HireMeta {
  planId: string;
  seat: string;
  /** 28h S24 (D55): the name the engine gave this hire for its conversation, from a list (Claudia, James, ...), shown beside the role as `Claudia · pm`; absent from an older engine's cards. */
  name?: string;
  brain: string;
  /** Required: which model ran this hire is what the person reads the cost against, and what a later choice of model is learned from. */
  model: string;
  state: HireState;
  elapsedMs: number;
  tokens: number;
  /** What the agent reports the hire cost, in US dollars at API prices; absent when it reports none (a brain that sends no figure, not zero). */
  costUsd?: number;
  /** The command the person types for this seat, for example `/refactor` (S23: the name a person uses is shown with the seat's). */
  seatCommand: string;
  /** What the hire was asked to do, in words. */
  task: string;
  /** 28h-bugfixes D4: what the hire works on, in the few words of the agent that hired it; absent from an older engine's cards and for a hire nobody named a task for. */
  workingOn?: string;
  /** 28h-bugfixes D4: the program's name as a person reads it (Claude Code), from the engine's description of the program; absent for a program the engine does not describe. */
  brainTitle?: string;
  /** 28h z64: why the engine refused this hire, in its own words; present only in the state `refused`, a hire that never ran. */
  refusal?: string;
  /** The hire that hired this one; absent for a root (a PM, one per sprint). The panel is a tree built from it (S23). */
  parentPlanId?: string;
  brainSessionId?: string;
  /** 28h item c: the engine's own plan id for this hire, which the hire's journal row is written under (`planId` above is the brain's tool call); absent until the hire has answered, so a recorded outcome can be joined to the journal. */
  enginePlan?: string;
  /** 28h S9: how many hires sit above this one (0 for a root), counted by the agent from the hires it saw. */
  level?: number;
  /** 28h S9: the tool calls the hire's brain has made so far; the agent's count while it runs, the hire's own once it has answered. */
  toolSteps?: number;
  /** 28h S9: the size of the hire's context in tokens while it runs, so a fall in it is visible; absent when the brain reports none and once the hire has ended. */
  contextTokens?: number;
  /** 28h S9 (R7): the person's answer to the hire's proposal, `accepted` or `rejected`; absent until the person has answered. */
  verdict?: string;
}

/** E4 and E5: client-to-agent requests about one hire. */
export const HIRE_METHODS = ['_jawata/hire/stop', '_jawata/hire/stopAll', '_jawata/hire/transcript', '_jawata/hire/brain'] as const;

/** The hires the engine holds as running under the chat (28h-bugfixes 1b H5): asked with the `sessionId`, answered with `running`, a list of rows. */
export const HIRE_TEAM_METHOD = '_jawata/hire/team';

/** The brains and models the agent offers (S23); asked with no params. The reply shape is confirmed by the engine's contract test (28i-C9-2). */
export const BRAIN_LIST_METHOD = '_jawata/brains';

/**
 * The person's input is completed by the engine; asked with `before`, optionally `prefix`, `requestId` (number), `typed`
 * (text) and `context` (an object whose optional `user` and `agent` are text), answered with `candidates`, and with the
 * echoed `requestId` (number) and `done` (boolean).
 */
export const COMPLETE_METHOD = '_jawata/complete';

/**
 * The chat tells the engine which completions are on, on the conversation's own link: asked with `useList` (boolean) and
 * `useModel` (boolean), answered with an empty result.
 */
export const COMPLETE_FLAGS_METHOD = '_jawata/complete/flags';

/**
 * Sent by the engine to the chat, one per grey word of the person's phrase, while a completion is open: `requestId`
 * (number), `index` (number), `word` (text) and `last` (boolean).
 */
export const COMPLETE_WORD_NOTIFICATION = '_jawata/complete/word';

/**
 * Sent by the engine to the chat at most once per request, before its first word: `requestId` (number), `from` (text, the
 * last word the person typed in `typed`, before its closing blank) and `to` (text, the word the engine corrected it to).
 */
export const COMPLETE_CORRECTION_NOTIFICATION = '_jawata/complete/correction';

/** The fields of the engine-to-chat notifications, each with the type it must have. */
const WORD_NOTIFICATION_FIELDS: readonly [string, string][] = [['requestId', 'number'], ['index', 'number'], ['word', 'string'], ['last', 'boolean']];
const CORRECTION_NOTIFICATION_FIELDS: readonly [string, string][] = [['requestId', 'number'], ['from', 'string'], ['to', 'string']];

/** D53: the brain of the principal is one option, category `model`; a seat's default is set in the studio and a running hire's on its row. */
export const PRINCIPAL_BRAIN_OPTION_ID = 'principal-brain';

/**
 * The engine's `mode` option (28i step 1.5, no longer provisional): whether the person has main lead and hire (`team`) or main
 * works alone with its own shell and editors (`single`). A plain ACP select, so a host that knows nothing of jawata shows it as it
 * shows any selector. The values are in the engine's order.
 */
export const MODE_OPTION_ID = 'mode';
export const MODE_VALUES = ['team', 'single'] as const;

/**
 * Whether an option is the engine's Team/Single `mode` option, told apart by its values: a select with id `mode`
 * whose values are exactly team then single. Claude's permission `mode` (default, acceptEdits, plan, auto,
 * bypassPermissions) carries the same id and is not this option.
 */
export function isEngineModeOption(option: unknown): boolean {
  const o = option as { id?: unknown; type?: unknown; options?: unknown } | null | undefined;
  if (!o || o.id !== MODE_OPTION_ID || o.type !== 'select' || !Array.isArray(o.options)) { return false; }
  return o.options.map((c: { value?: unknown }) => c?.value).join(',') === MODE_VALUES.join(',');
}

const HIRE_FIELDS: Record<keyof HireMeta, 'string' | 'number'> = {
  planId: 'string', seat: 'string', name: 'string', brain: 'string', model: 'string', state: 'string',
  elapsedMs: 'number', tokens: 'number', costUsd: 'number', seatCommand: 'string', task: 'string', parentPlanId: 'string', brainSessionId: 'string',
  level: 'number', toolSteps: 'number', contextTokens: 'number', verdict: 'string', enginePlan: 'string', refusal: 'string',
  workingOn: 'string', brainTitle: 'string',
};
/** The fields a hire may leave out. */
const OPTIONAL_HIRE_FIELDS: readonly string[] = ['name', 'brainSessionId', 'parentPlanId', 'costUsd', 'level', 'toolSteps', 'contextTokens', 'verdict', 'enginePlan', 'refusal',
  'workingOn', 'brainTitle'];

/** E4's reply: the stop was taken. */
export interface HireStopReply { ok: boolean }
/** E5's reply: a hire's transcript, read-only. */
export interface HireTranscriptReply {
  planId: string;
  turns: {
    role: 'user' | 'assistant' | 'tool';
    text: string;
    from?: string;
    status?: 'completed' | 'failed' | 'in_progress';
    diff?: { path: string; oldText?: string | null; newText: string };
    output?: string;
  }[];
}
/**
 * The reply shapes of the stop, the transcript, the brains and the brain pick are confirmed (28i-C9-2): the engine's
 * AgentContractLevel1Test pins each of them over a real connection.
 */

/** What is wrong with one hire's meta, or an empty list. */
export function hireViolations(meta: any): string[] {
  const out: string[] = [];
  for (const [field, type] of Object.entries(HIRE_FIELDS)) {
    const v = meta?.[field];
    if (v === undefined) {
      if (!OPTIONAL_HIRE_FIELDS.includes(field)) { out.push(`hire: ${field} is missing`); }
    } else if (typeof v !== type) {
      out.push(`hire: ${field} is not a ${type}`);
    }
  }
  for (const field of Object.keys(meta ?? {})) {
    if (!(field in HIRE_FIELDS)) { out.push(`hire: ${field} is not a field of the contract`); }
  }
  if (meta?.state !== undefined && !(HIRE_STATES as readonly string[]).includes(meta.state)) {
    out.push(`hire: state ${JSON.stringify(meta.state)} is not one of ${HIRE_STATES.join(', ')}`);
  }
  return out;
}

function replyViolations(method: string, result: any): string[] {
  if (method === HIRE_TEAM_METHOD) {
    return Array.isArray(result?.running) ? [] : ['team reply: running is not an array'];
  }
  if (method === '_jawata/hire/stop' || method === '_jawata/hire/stopAll') {
    return typeof result?.ok === 'boolean' ? [] : ['stop reply: ok is not a boolean'];
  }
  // A stored choice answers with the seat, brain, model and that it applies from the next hire.
  // A recording made when the reply was the hire itself still passes the hire shape.
  if (method === '_jawata/hire/brain') {
    if (typeof result?.applies === 'string') {
      const out: string[] = [];
      for (const field of ['seat', 'brain', 'model', 'applies', 'planId']) {
        if (typeof result?.[field] !== 'string') { out.push(`brain reply: ${field} is not a string`); }
      }
      return out;
    }
    return hireViolations(result).map(v => `brain reply: ${v}`);
  }
  if (method === COMPLETE_FLAGS_METHOD) { return []; }
  if (method === COMPLETE_METHOD) {
    const candidates = result?.candidates;
    if (!Array.isArray(candidates)) { return ['complete reply: candidates is not an array']; }
    if (candidates.some((c: unknown) => typeof c !== 'string')) { return ['complete reply: a candidate is not text']; }
    if (result?.phrase !== undefined && typeof result.phrase !== 'string') { return ['complete reply: phrase is not text']; }
    if (result?.requestId !== undefined && typeof result.requestId !== 'number') { return ['complete reply: requestId is not a number']; }
    if (result?.done !== undefined && typeof result.done !== 'boolean') { return ['complete reply: done is not a boolean']; }
    return [];
  }
  if (method === BRAIN_LIST_METHOD) {
    const choices = Array.isArray(result?.brains) ? result.brains : null;
    if (!choices) { return ['brains reply: brains is not an array']; }
    return choices.flatMap((c: { brain?: unknown; model?: unknown }) => (typeof c?.brain === 'string' && typeof c?.model === 'string' ? [] : ['brains reply: a choice needs a brain and a model']));
  }
  const out: string[] = [];
  if (typeof result?.planId !== 'string') { out.push('transcript reply: planId is not a string'); }
  if (!Array.isArray(result?.turns)) { out.push('transcript reply: turns is not an array'); }
  for (const t of result?.turns ?? []) {
    if (!['user', 'assistant', 'tool'].includes(t?.role)) { out.push(`transcript reply: role ${JSON.stringify(t?.role)} is not user, assistant or tool`); }
    if (typeof t?.text !== 'string') { out.push('transcript reply: a turn has no text'); }
    if (t?.from !== undefined && typeof t.from !== 'string') { out.push('transcript reply: from is not a string'); }
    if (t?.status !== undefined && !['completed', 'failed', 'in_progress'].includes(t.status)) {
      out.push(`transcript reply: status ${JSON.stringify(t.status)} is not one of completed, failed, in_progress`);
    }
    if (t?.diff !== undefined) {
      const d = t.diff;
      if (typeof d?.path !== 'string') { out.push('transcript reply: diff has no path'); }
      if (typeof d?.newText !== 'string') { out.push('transcript reply: diff has no newText'); }
      if (d?.oldText !== undefined && d?.oldText !== null && typeof d.oldText !== 'string') { out.push('transcript reply: diff oldText is not a string or null'); }
    }
    if (t?.output !== undefined && typeof t.output !== 'string') { out.push('transcript reply: output is not a string'); }
  }
  return out;
}

/**
 * Check every Level-1 field in a session against the types above. Real recordings carry none and
 * pass. A derived session is refused by `deriveSession` when this returns anything. This checks
 * what is PRESENT; that a jawata agent sends the fields at all is the checker's `require` side (28h).
 */
export function checkLevel1(lines: RecordedLine[]): string[] {
  const out: string[] = [];
  const asked = new Map<unknown, string>();
  lines.forEach(({ dir, msg }, i) => {
    const at = `line ${i + 1}`;
    const u = msg.params?.update;
    const isPermission = msg.method === 'session/request_permission';
    const meta = (isPermission ? msg.params?._meta : u?._meta) ?? {};
    const allowedKeys: readonly string[] = isPermission ? [META_HIRE, META_PROPOSAL] : [META_HIRE, META_SEAT_CHOICE];
    for (const key of Object.keys(meta)) {
      if (key.startsWith('jawata/') && !allowedKeys.includes(key)) { out.push(`${at}: _meta key ${key} is not part of the contract`); }
    }
    const proposal = meta[META_PROPOSAL];
    if (proposal !== undefined) {
      for (const field of PROPOSAL_FIELDS) {
        if (typeof proposal?.[field] !== 'string') { out.push(`${at}: proposal ${field} is missing or not a string`); }
      }
      for (const field of Object.keys(proposal ?? {})) {
        if (!(PROPOSAL_FIELDS as readonly string[]).includes(field)) { out.push(`${at}: proposal ${field} is not a field of the contract`); }
      }
    }
    const choice = meta[META_SEAT_CHOICE];
    if (choice !== undefined) {
      for (const field of SEAT_CHOICE_FIELDS) {
        if (typeof choice?.[field] !== 'string') { out.push(`${at}: seatChoice ${field} is missing or not a string`); }
      }
      for (const field of Object.keys(choice ?? {})) {
        if (!(SEAT_CHOICE_FIELDS as readonly string[]).includes(field)) { out.push(`${at}: seatChoice ${field} is not a field of the contract`); }
      }
    }
    const hire = meta[META_HIRE];
    if (hire !== undefined) {
      hireViolations(hire).forEach(v => out.push(`${at}: ${v}`));
      if (u?.sessionUpdate === 'tool_call' && u?.kind !== 'execute') {
        out.push(`${at}: a hire's tool call has kind ${JSON.stringify(u.kind)}, not "execute"`);
      }
    }
    for (const c of u?.availableCommands ?? []) {
      const g = c?._meta?.[META_GROUP];
      if (g !== undefined && !(COMMAND_GROUPS as readonly string[]).includes(g)) {
        out.push(`${at}: command ${c.name}: group ${JSON.stringify(g)} is not one of ${COMMAND_GROUPS.join(', ')}`);
      }
    }
    const options = msg.result?.configOptions ?? u?.configOptions ?? [];
    for (const o of options) {
      if (o?.id === PRINCIPAL_BRAIN_OPTION_ID) {
        if (o.category !== 'model') { out.push(`${at}: option ${o.id}: category is ${JSON.stringify(o.category)}, not "model"`); }
        if (o.type !== 'select') { out.push(`${at}: option ${o.id}: type is ${JSON.stringify(o.type)}, not "select"`); }
      }
      // Claude's permission `mode` carries the same id but none of team or single: it is not checked here.
      const isEngine = Array.isArray(o?.options) && o.options.some((c: { value?: unknown }) => c?.value === 'team' || c?.value === 'single');
      if (o?.id === MODE_OPTION_ID && isEngine) {
        if (o.type !== 'select') { out.push(`${at}: option ${MODE_OPTION_ID}: type is ${JSON.stringify(o.type)}, not "select"`); }
        const values = (Array.isArray(o.options) ? o.options : []).map((c: { value?: unknown }) => c?.value);
        if (values.join(',') !== MODE_VALUES.join(',')) {
          out.push(`${at}: option ${MODE_OPTION_ID}: values are ${JSON.stringify(values)}, not ${JSON.stringify(MODE_VALUES)}`);
        }
        if (!(MODE_VALUES as readonly unknown[]).includes(o.currentValue)) {
          out.push(`${at}: option ${MODE_OPTION_ID}: currentValue ${JSON.stringify(o.currentValue)} is not one of ${MODE_VALUES.join(', ')}`);
        }
      }
    }
    if (typeof msg.method === 'string' && msg.method.startsWith('_jawata/')) {
      if (msg.method === BRAIN_LIST_METHOD) {
        if (dir === 'send') { asked.set(msg.id, msg.method); }
      } else if (msg.method === COMPLETE_METHOD) {
        if (dir === 'send') {
          if (typeof msg.params?.before !== 'string') { out.push(`${at}: ${msg.method} needs before as text`); }
          if (msg.params?.prefix !== undefined && typeof msg.params.prefix !== 'string') { out.push(`${at}: ${msg.method} needs prefix as text`); }
          if (msg.params?.requestId !== undefined && typeof msg.params.requestId !== 'number') { out.push(`${at}: ${msg.method} needs requestId as number`); }
          if (msg.params?.typed !== undefined && typeof msg.params.typed !== 'string') { out.push(`${at}: ${msg.method} needs typed as text`); }
          const ctx = msg.params?.context;
          if (ctx !== undefined && (ctx === null || typeof ctx !== 'object')) { out.push(`${at}: ${msg.method} needs context as an object`); }
          else if (ctx?.user !== undefined && typeof ctx.user !== 'string') { out.push(`${at}: ${msg.method} needs context.user as text`); }
          else if (ctx?.agent !== undefined && typeof ctx.agent !== 'string') { out.push(`${at}: ${msg.method} needs context.agent as text`); }
          asked.set(msg.id, msg.method);
        }
      } else if (dir === 'recv' && (msg.method === COMPLETE_WORD_NOTIFICATION || msg.method === COMPLETE_CORRECTION_NOTIFICATION)) {
        const fields = msg.method === COMPLETE_WORD_NOTIFICATION ? WORD_NOTIFICATION_FIELDS : CORRECTION_NOTIFICATION_FIELDS;
        for (const [field, type] of fields) {
          if (typeof msg.params?.[field] !== type) { out.push(`${at}: ${msg.method} needs ${field} as ${type === 'string' ? 'text' : type}`); }
        }
      } else if (msg.method === COMPLETE_FLAGS_METHOD) {
        if (dir === 'send') {
          if (typeof msg.params?.useList !== 'boolean') { out.push(`${at}: ${msg.method} needs useList as boolean`); }
          if (typeof msg.params?.useModel !== 'boolean') { out.push(`${at}: ${msg.method} needs useModel as boolean`); }
          asked.set(msg.id, msg.method);
        }
      } else if (msg.method === HIRE_TEAM_METHOD) {
        if (dir === 'send') {
          if (typeof msg.params?.sessionId !== 'string') { out.push(`${at}: ${msg.method} needs a sessionId`); }
          asked.set(msg.id, msg.method);
        }
      } else if (!(HIRE_METHODS as readonly string[]).includes(msg.method) && msg.method !== '_jawata/consult/brief') {
        out.push(`${at}: method ${msg.method} is not a jawata extension method`);
      } else if (dir === 'send') {
        if (typeof msg.params?.planId !== 'string') { out.push(`${at}: ${msg.method} needs a planId`); }
        if (msg.method === '_jawata/hire/brain' && (typeof msg.params?.brain !== 'string' || typeof msg.params?.model !== 'string')) {
          out.push(`${at}: ${msg.method} needs a brain and a model`);
        }
        asked.set(msg.id, msg.method);
      }
    } else if (dir === 'recv' && msg.method === undefined && asked.has(msg.id) && msg.result !== undefined) {
      replyViolations(asked.get(msg.id)!, msg.result).forEach(v => out.push(`${at}: ${v}`));
    }
  });
  return out;
}
