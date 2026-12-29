import type {
  ContentBlock,
  NewSessionResponse,
  PromptResponse,
  SessionConfigOption,
  SessionInfo as ListedSession,
  SessionNotification,
} from '@agentclientprotocol/sdk';

import { NoAnswer, OPEN_LIMIT_MS, withinLimit } from './open-limit.js';
import { AgentSupply, type LiveAgent } from './agent-supply.js';
import type { AgentUpdates } from './agent-updates.js';
import { Emitter } from './emitter.js';
import { logIn, needsLogin } from './login.js';
import type { HostPorts } from './ports.js';
import type { Disposable } from './view.js';
import type { EndedRow, TeamRow, TranscriptTurn } from './view-state.js';
import { SessionRegistry } from './session-registry.js';
import type { ChatSessions, OlderPage, ReplayMeta, SessionEvents, SessionInfo, SessionLifecycle } from './session-types.js';

export type { SessionEvents, SessionInfo } from './session-types.js';

type Needs = Pick<HostPorts, 'agents' | 'settings' | 'chooser' | 'log'>;

/** The engine's request that carries the two completion switches (the literal of acp-contract's COMPLETE_FLAGS_METHOD; no import). */
const COMPLETE_FLAGS_METHOD = '_jawata/complete/flags';

/** The shape of a `session/new`, `session/load` or `session/resume` answer, as far as the chat reads it. */
interface SessionAnswer {
  _meta?: Record<string, unknown> | null;
  modes?: SessionInfo['modes'];
  models?: SessionInfo['models'];
  configOptions?: SessionConfigOption[] | null;
}

/**
 * The chat's sessions with its agent: opening, loading, resuming and ending them, the verbs of a
 * conversation, and the one place that records what the agent says about a session (its commands,
 * options and title), so a fact has a single writer. The pieces it is made of: a {@link SessionRegistry}
 * for the table, an {@link AgentSupply} for the running agent, and {@link logIn} for signing in.
 */
/** A picture that goes with a prompt: its type and its bytes in base64. */
export interface PromptImage {
  mimeType: string;
  data: string;
}

export class SessionManager extends Emitter<SessionEvents> implements ChatSessions, SessionLifecycle {
  private readonly table = new SessionRegistry();
  private readonly hearing: Disposable[];
  /** The side session (CR3): a second session with the active session's agent, opened by the first side question. It is never in the table, so it is never the active session. */
  private side: { agentId: string; sessionId: string } | null = null;
  /** The consult's session (28h-bugfixes 1a M7): a side session of the consultant's own, beside btw's. */
  private consult: { agentId: string; sessionId: string } | null = null;
  /** The connects under way, by agent: a second ask for the same agent shares the first. */
  private readonly connecting = new Map<string, { since: number; session: Promise<SessionInfo>; ticket: { n: number } }>();

  /**
   * @param supply where the agents come from; built and disposed by the root, not here
   * @param updates what the agents say, heard from the root that owns it, not through the supply's links (ledger 28i-C20-4)
   */
  /** How long the agent may send nothing while a past conversation is being opened before it is given up: a long replay keeps arriving. */
  openLimitMs = OPEN_LIMIT_MS;
  /** The openings of past conversations still waited for, by session: whatever arrives for one starts its limit again. */
  private readonly stillArriving = new Map<string, () => void>();

  constructor(private readonly host: Needs, private readonly supply: AgentSupply, updates: Pick<AgentUpdates, 'onUpdate'>) {
    supply.limitMs = () => this.openLimitMs;
    super();
    this.hearing = [
      updates.onUpdate(this.hear),
      this.supply.onEnded(this.processEnded),
      this.supply.onFailed(this.processFailed),
    ];
  }

  // --- opening and ending ---

  /** Connect to the agent and open a session with it; the session that is open already is reused, and so is a connect that is under way. */
  connectToAgent(agentName: string): Promise<SessionInfo> {
    const under = this.connecting.get(agentName);
    // one older than a shared start may be waiting on a program that does not answer: a new one is made
    if (under && Date.now() - under.since < this.supply.shareStartMs) {
      // asked again: the connect under way is once more what the person asked for last, over anything opened since
      under.ticket.n = ++this.openings;
      this.emit('agent-opening', agentName);
      return under.session;
    }
    const ticket = { n: 0 };
    const since = Date.now();
    const session: Promise<SessionInfo> = this.connectOnce(agentName, ticket).finally(() => {
      // only its own entry: a newer connect may have taken its place
      if (this.connecting.get(agentName)?.ticket === ticket) { this.connecting.delete(agentName); }
    });
    this.connecting.set(agentName, { since, session, ticket });
    return session;
  }

  /** The session of a connect that something newer overtook, kept until that newer opening has arrived: if it fails, this one is shown. */
  private spare: SessionInfo | null = null;

  private takeSpare(): void {
    const spare = this.spare;
    this.spare = null;
    if (!spare || this.table.active || !this.supply.linkOf(spare.agentId)) { return; }
    this.table.add(spare);
    this.table.activate(spare.sessionId);
    this.emit('agent-connected', spare.agentName);
    this.emit('active-session-changed', spare.sessionId);
  }

  /** How long a start of the agent's program under way is shared with the next ask (see {@link AgentSupply}). */
  set startShareMs(ms: number) { this.supply.shareStartMs = ms; }

  private async connectOnce(agentName: string, ticket: { n: number }): Promise<SessionInfo> {
    const held = this.table.ofAgent(agentName);
    if (held) {
      this.table.activate(held.sessionId);
      this.emit('active-session-changed', held.sessionId);
      return held;
    }
    return this.whileOpening(agentName, async () => {
      const current = this.table.active;
      if (current) { await this.disconnectAgent(current.agentName); }

      this.host.log.log(`SessionManager: connecting to agent "${agentName}"`);
      const live = await this.supply.obtain(agentName);
      const cwd = this.host.settings.workspaceCwd();

      const meta = this.windowMeta();
      let answer: NewSessionResponse;
      try {
        answer = await this.signedInFor(live, () => withinLimit(live.connection.connection.newSession({ cwd, mcpServers: [], ...(meta ? { _meta: meta } : {}) }), this.openLimitMs));
      } catch (e) {
        this.host.log.logError('Failed to create session', e);
        // what the person opened since may be on this agent: only the latest opening ends it
        if (ticket.n === this.openings) { this.supply.stop(live.agentId); }
        throw e;
      }
      this.stillRunning(live);
      // registered at once, so an update the agent sends while its answer is still being read finds the session
      const session = this.describe(live, answer.sessionId, cwd, answer as SessionAnswer);
      // something the person opened since is shown: this one is not put over it. If that failed or has not arrived, this one is shown
      const shown = this.table.active;
      if (ticket.n !== this.openings && shown) {
        // kept only while that newer opening has not arrived yet: after it has, this one is never wanted
        if (this.arrived < ticket.n) { this.spare = session; }
        return session;
      }
      if (shown) { this.table.drop(shown.sessionId); }
      this.table.add(session);
      this.table.activate(session.sessionId);

      this.emit('agent-connected', agentName);
      this.emit('active-session-changed', session.sessionId);
      this.host.log.log(`Connected to agent ${agentName}, session ${session.sessionId}`);
      return session;
    }, ticket);
  }

  /** How many openings have been started: only the latest one tells the page it ended. */
  private openings = 0;
  /** The number of the newest opening that has arrived. */
  private arrived = 0;

  /** Run a step that starts the agent and opens a session, telling the page it is under way from the first moment to the last, however it ends. */
  private async whileOpening<T>(agentName: string, job: (mine: number) => Promise<T>, ticket = { n: 0 }): Promise<T> {
    // a connect's ticket is stamped again when it is asked for again, so it is read at the end, not remembered
    ticket.n = ++this.openings;
    this.emit('agent-opening', agentName);
    let ok = false;
    try {
      const result = await job(ticket.n);
      ok = true;
      this.arrived = Math.max(this.arrived, ticket.n);
      return result;
    } catch (e) {
      // the status line says so (M6's line)
      if (e instanceof NoAnswer) { this.emit('open-timeout', e.message); }
      throw e;
    } finally {
      // one the person has moved on from would end the loading, and the running turn, of what they opened since
      if (ticket.n === this.openings) { this.emit('agent-opened', agentName, ok); }
    }
  }

  /** End the session and open a fresh one with the same agent; the page is told to clear. */
  async newConversation(): Promise<SessionInfo | null> {
    const current = this.table.active;
    if (!current) { return null; }
    await this.disconnectAgent(current.agentName);
    this.emit('clear-chat');
    return this.connectToAgent(current.agentName);
  }

  /** End the agent's process and forget the session held with it. */
  async disconnectAgent(agentName: string): Promise<void> {
    const session = this.table.ofAgent(agentName);
    if (!session) { return; }
    this.host.log.log(`Disconnecting agent ${agentName}`);
    // a connect still waiting on this program is not one to join any more
    this.connecting.delete(agentName);
    this.spare = null;
    this.table.drop(session.sessionId);
    this.side = null;
    this.consult = null;
    this.supply.stop(session.agentId);
    this.emit('agent-disconnected', agentName);
    this.emit('active-session-changed', null);
  }

  // --- sessions the agent already has ---

  /** The sessions the agent lists (`session/list`), a page at a time. */
  async listSessions(agentName: string, page: { cwd?: string; cursor?: string } = {}): Promise<{ sessions: ListedSession[]; nextCursor?: string }> {
    const live = await this.supply.obtain(agentName);
    if (!this.supply.capabilitiesOf(agentName)?.list) {
      throw new Error(`Agent "${agentName}" does not support session/list.`);
    }
    const request = { ...(page.cwd ? { cwd: page.cwd } : {}), ...(page.cursor ? { cursor: page.cursor } : {}) };
    const answer = await this.signedInFor(live, () => live.connection.connection.listSessions(request));
    return { sessions: answer?.sessions ?? [], nextCursor: answer?.nextCursor ?? undefined };
  }

  /** The replay each loaded conversation's agent said it carries, by session; a session whose agent sent none has none. */
  private readonly replays = new Map<string, ReplayMeta>();

  /**
   * Open a session the agent has by loading it (`session/load`): the agent replays the conversation as
   * updates, which reach the page between a load start and a load end.
   */
  async loadSession(agentName: string, sessionId: string, mine = this.openings): Promise<SessionInfo> {
    const live = await this.makeRoomFor(agentName, sessionId, 'load');
    const session = this.describe(live, sessionId, this.host.settings.workspaceCwd());
    const meta = this.windowMeta();
    // active before the replay begins: the replayed updates are for the active session, and are not dropped
    this.table.add(session);
    this.table.activate(sessionId);
    this.emit('agent-connected', agentName);
    this.emit('active-session-changed', sessionId);
    this.emit('session-load-start', sessionId, agentName);

    try {
      const answer = (await this.answeredInTime(live.agentId, sessionId, live.connection.connection.loadSession({ sessionId, cwd: session.cwd, mcpServers: [], ...(meta ? { _meta: meta } : {}) }))) as SessionAnswer;
      // the answer is the latest snapshot of the session's modes, models and options
      this.table.noteAnswer(sessionId, answer);
      this.keepReplay(sessionId, answer);
    } catch (e) {
      // an opening the person has moved on from changes nothing of the conversation they are in now
      if (mine === this.openings && (!this.table.active || this.table.active === session)) {
        this.table.drop(sessionId);
        this.emit('session-load-end', sessionId, agentName, false);
        this.emit('active-session-changed', null);
      }
      throw e;
    }
    // one a newer opening has overtaken ends no loading: the newer one's is still going
    if (mine === this.openings) { this.emit('session-load-end', sessionId, agentName, true); }
    return session;
  }

  /**
   * Open a session the agent has, the way the agent can: loaded where it can, resumed where it can only
   * do that. The decision is made here, once, from what the agent said it can do.
   */
  async open(agentName: string, sessionId: string): Promise<'loaded' | 'resumed' | 'left'> {
    return this.whileOpening(agentName, async (mine) => {
      await this.supply.obtain(agentName);
      // the person opened something else while the agent was starting: this one would be opened over it
      if (mine !== this.openings) { return 'left' as const; }
      const can = this.supply.capabilitiesOf(agentName);
      try {
        if (!can?.load && !can?.resume) { throw new Error('the agent can neither load nor resume sessions'); }
        if (can.load) { await this.loadSession(agentName, sessionId, mine); } else { await this.resumeSession(agentName, sessionId, mine); }
      } catch (e) {
        // only the newest opening's failure brings the kept session back: an older one failing leaves it for the newer one still under way
        if (mine === this.openings) { this.takeSpare(); }
        throw e;
      }
      if (mine !== this.openings) { return 'left' as const; }
      this.spare = null;
      return can.load ? 'loaded' as const : 'resumed' as const;
    });
  }

  /** The window's keys for `_meta` on a session the chat opens: the folders and id the host declares, or undefined when it declares neither. */
  private windowMeta(): Record<string, unknown> | undefined {
    const folders = this.host.settings.windowFolders?.() ?? [];
    const id = this.host.settings.windowId?.();
    const meta: Record<string, unknown> = {};
    if (folders.length > 0) { meta['jawata/folders'] = [...folders]; }
    if (id) { meta['jawata/window'] = id; }
    return Object.keys(meta).length > 0 ? meta : undefined;
  }

  /** Open a session the agent has without replaying it (`session/resume`). */
  private async resumeSession(agentName: string, sessionId: string, mine: number): Promise<SessionInfo> {
    const live = await this.makeRoomFor(agentName, sessionId, 'resume');
    const cwd = this.host.settings.workspaceCwd();
    const meta = this.windowMeta();
    let answer: SessionAnswer;
    try {
      answer = (await this.answeredInTime(live.agentId, sessionId, live.connection.connection.resumeSession({ sessionId, cwd, mcpServers: [], ...(meta ? { _meta: meta } : {}) }))) as SessionAnswer;
    } catch (e) {
      // the session shown before was let go of to make room: the page is told, or it goes on showing it, unless a newer opening is under way
      if (mine === this.openings && !this.table.active) { this.emit('active-session-changed', null); }
      throw e;
    }

    const session = this.describe(live, sessionId, cwd, answer);
    if (mine !== this.openings) { return session; }
    this.stillRunning(live);
    const shown = this.table.active;
    if (shown && shown.sessionId !== sessionId) { this.table.drop(shown.sessionId); }
    this.table.add(session);
    this.table.activate(sessionId);
    this.emit('agent-connected', agentName);
    this.emit('active-session-changed', sessionId);
    return session;
  }

  /**
   * The agent's answer to the opening of a past conversation, unless nothing arrives for it for {@link openLimitMs}. Then the caller is told why, and,
   * unless the agent is serving another conversation by then, the session is let go of and the agent ended, so that nothing it sends later
   * can reach this window.
   */
  private answeredInTime<T>(agentId: string, sessionId: string, asked: Promise<T>): Promise<T> {
    // one step between the agent's answer and the caller, so that what the agent sends after its answer still arrives after it
    const opening = this.table.get(sessionId);
    const latest = this.openings;
    return new Promise<T>((resolve, reject) => {
      const giveUp = () => {
        this.stillArriving.delete(sessionId);
        reject(new NoAnswer(this.openLimitMs, 'for'));
        const serving = this.table.ofProcess(agentId);
        // a newer opening, finished or still under way, is on this agent: neither it nor what it shows is touched
        if (latest !== this.openings || (serving && serving !== opening)) { return; }
        this.table.drop(sessionId);
        this.supply.stop(agentId);
      };
      let timer = setTimeout(giveUp, this.openLimitMs);
      this.stillArriving.set(sessionId, () => {
        clearTimeout(timer);
        timer = setTimeout(giveUp, this.openLimitMs);
      });
      const settled = () => { clearTimeout(timer); this.stillArriving.delete(sessionId); };
      asked.then(
        answer => { settled(); resolve(answer); },
        e => { settled(); reject(e); },
      );
    });
  }

  // --- a conversation ---

  async sendPrompt(sessionId: string, text: string, files: string[] = [], images: PromptImage[] = []): Promise<PromptResponse> {
    const session = this.table.get(sessionId);
    if (!session) { throw new Error(`Session not found: ${sessionId}`); }
    const link = this.supply.linkOf(session.agentId);
    if (!link) { throw new Error(`No connection for agent: ${session.agentId}`); }

    this.host.log.log(`sendPrompt: session=${sessionId}, ${text.length} characters, ${files.length} file(s)`);
    const prompt: ContentBlock[] = [{ type: 'text', text }, ...files.map(fileLink), ...images.map(image => ({ type: 'image' as const, ...image }))];
    this.emit('prompted');
    const answer = await link.prompt({ sessionId, prompt });
    this.host.log.log(`Prompt response: stopReason=${answer.stopReason}`);
    return answer;
  }

  async askSide(text: string, thread?: 'consult'): Promise<PromptResponse> {
    const main = this.table.active;
    if (!main) { throw new Error('The chat is not connected yet. Connect it in the jawata chat view, then ask again: a side question goes to the same agent.'); }
    const link = this.supply.linkOf(main.agentId);
    if (!link) { throw new Error(`No connection for agent: ${main.agentId}`); }
    let open = thread ? this.consult : this.side;
    if (!open || open.agentId !== main.agentId) {
      // the keys that tell the agent this is a side thread and not a second chat window (agreed with 28h, 2026-10-30), and a consult
      const answer = await link.newSession({ cwd: main.cwd, mcpServers: [], _meta: { 'jawata/side': true, ...(thread ? { 'jawata/consult': true } : {}), ...this.windowMeta() } });
      open = { agentId: main.agentId, sessionId: answer.sessionId };
      if (thread) { this.consult = open; } else { this.side = open; }
      this.host.log.log(`${thread ?? 'Side'} session ${answer.sessionId} opened beside ${main.sessionId}`);
    }
    return link.prompt({ sessionId: open.sessionId, prompt: [{ type: 'text', text }] });
  }

  /** Have the conversation's own agent write the consultant's prompt for a topic (`_jawata/consult/brief`). */
  async consultBrief(topic: string): Promise<string> {
    const main = this.table.active;
    const link = main ? this.supply.linkOf(main.agentId) : undefined;
    if (!main || !link) { throw new Error('The chat is not connected yet. Connect it in the jawata chat view, then ask again.'); }
    this.host.log.log('Asking for the consultant\'s prompt');
    const answer = await link.request<{ prompt?: unknown }>('_jawata/consult/brief', { sessionId: main.sessionId, topic });
    const prompt = String(answer?.prompt ?? '').trim();
    if (!prompt) { throw new Error('No prompt was written for the consultant.'); }
    return prompt;
  }

  getSideSessionId(thread?: 'consult'): string | null {
    return (thread ? this.consult : this.side)?.sessionId ?? null;
  }

  closeSide(thread?: 'consult'): void {
    if (thread) { this.consult = null; } else { this.side = null; }
  }

  async cancelTurn(sessionId: string): Promise<void> {
    const link = this.linkOf(sessionId);
    if (!link) { return; }
    this.host.log.log(`Cancelling turn for session ${sessionId}`);
    await link.cancel({ sessionId });
  }

  async setMode(sessionId: string, modeId: string): Promise<void> {
    await this.choose(sessionId, 'mode', modeId);
  }

  async setModel(sessionId: string, modelId: string): Promise<void> {
    await this.choose(sessionId, 'model', modelId);
  }

  /**
   * Choose the session's mode or model. An agent that has an option for it (`configOptions`) is asked
   * through the option; one that has the older mode or model list is asked through its own request, and
   * the choice is then recorded in the session and announced.
   */
  private async choose(sessionId: string, what: 'mode' | 'model', value: string): Promise<void> {
    const session = this.table.get(sessionId);
    const option = session?.configOptions?.find(o => o.category === what);
    if (option) { await this.setConfigOption(sessionId, option.id, value); return; }
    const link = this.linkOf(sessionId);
    if (!session || !link) { return; }

    if (what === 'mode') {
      await link.setSessionMode({ sessionId, modeId: value });
      this.table.noteChosen(sessionId, 'mode', value);
      this.emit('mode-changed', sessionId, value);
    } else {
      await link.setSessionModel({ sessionId, modelId: value });
      this.table.noteChosen(sessionId, 'model', value);
      this.emit('model-changed', sessionId, value);
    }
  }

  /** Change one of the session's options; the agent answers with all of them, which replace ours. */
  async setConfigOption(sessionId: string, configId: string, value: string, restoring?: boolean): Promise<SessionConfigOption[] | null> {
    const link = this.linkOf(sessionId);
    const session = this.table.get(sessionId);
    if (!link || !session) { return null; }
    const asked = link.setSessionConfigOption({ sessionId, configId, value, ...(restoring ? { _meta: { 'jawata/restore': true } } : {}) });
    // the pick that puts a reopened conversation back on its agent is part of reopening it, and is held to the same limit
    let answer: unknown;
    try {
      answer = restoring ? await this.answeredInTime(session.agentId, sessionId, asked) : await asked;
    } catch (e) {
      // given up and let go of: the page is told here, because a new conversation to fall back on may not come
      if (restoring && !this.table.active) { this.emit('active-session-changed', null); }
      throw e;
    }
    const options = (answer as { configOptions?: SessionConfigOption[] } | undefined)?.configOptions ?? null;
    this.noteOptions(sessionId, options);
    return options;
  }

  /** End one hired agent: the agent is asked, by the extension request the contract names (E4). */
  async stopHire(sessionId: string, planId: string): Promise<void> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    this.host.log.log(`Stopping hire ${planId}`);
    await link.request('_jawata/hire/stop', { planId });
  }

  async stopAll(sessionId: string): Promise<string[]> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    this.host.log.log('Stopping every agent');
    const answer = await link.request<{ stoppedNames?: unknown[]; principal?: unknown }>('_jawata/hire/stopAll', { sessionId });
    // 28hb-139: the engine ends the principal's running turn too, and says so
    return [...(answer?.principal === true ? ['the principal'] : []), ...(answer?.stoppedNames ?? []).map(String)];
  }

  async listBrains(sessionId: string): Promise<{ brain: string; model: string }[]> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    const answer = await link.request<{ brains?: { brain?: unknown; model?: unknown }[] }>('_jawata/brains');
    return (answer?.brains ?? []).map(b => ({ brain: String(b.brain ?? ''), model: String(b.model ?? '') }));
  }

  /** The two switches of the ABC menu as the engine reads them: a flag the caller left out is not sent, and the engine reads it as on. */
  private flagParams(flags?: { useList?: boolean; useModel?: boolean }): { useList?: boolean; useModel?: boolean } {
    if (flags === undefined) { return {}; }
    return {
      ...(flags.useList === undefined ? {} : { useList: flags.useList }),
      ...(flags.useModel === undefined ? {} : { useModel: flags.useModel }),
    };
  }

  /**
   * Asks the engine for the word candidates of the text before the caret, with the prefix of the word typed so far when
   * there is one. The word request carries the conversation's context when there is one, as the phrase request does, so
   * the engine's model reads both requests with one text sequence.
   */
  async completeWords(
    sessionId: string,
    before: string,
    prefix?: string,
    context?: { user?: string; agent?: string },
    flags?: { useList?: boolean; useModel?: boolean },
  ): Promise<{ candidates: string[]; phrase?: string }> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    const base = prefix === undefined ? { before } : { before, prefix };
    const params = { ...(context === undefined ? base : { ...base, context }), ...this.flagParams(flags) };
    const answer = await link.request<{ candidates?: unknown[]; phrase?: unknown }>('_jawata/complete', params);
    const candidates = (answer?.candidates ?? []).filter((c): c is string => typeof c === 'string');
    const phrase = typeof answer?.phrase === 'string' && answer.phrase !== '' ? answer.phrase : undefined;
    return phrase === undefined ? { candidates } : { candidates, phrase };
  }

  /**
   * Tells the engine which completions are on for this session: the two switch values go on the session's link as
   * `useList` and `useModel`, with no other param. The engine answers with an empty result, which is not read.
   */
  async sendCompleteFlags(sessionId: string, flags: { useList: boolean; useModel: boolean }): Promise<void> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    await link.request(COMPLETE_FLAGS_METHOD, { useList: flags.useList, useModel: flags.useModel });
  }

  /**
   * Asks the engine for the grey text of what the person is typing. Sends the typed text as `before` and as `typed`, the
   * request number, and the conversation's context when there is one. Keeps only the right types of the answer.
   * The `done` rule: an engine that streams the words answers with `done: true` and the chat then ignores `phrase`; a reply
   * without `done` is an engine that does not stream, and its `phrase` is the whole grey text.
   * `stream: false` is for the comment fields, which cannot draw words as they come; the engine then answers the whole phrase in the reply and sends no word notifications.
   */
  async completePhrase(
    sessionId: string,
    request: { typed: string; requestId: number; context?: { user?: string; agent?: string }; stream?: boolean },
    flags?: { useList?: boolean; useModel?: boolean },
  ): Promise<{ requestId?: number; done?: boolean; phrase?: string }> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    const base = request.context === undefined
      ? { before: request.typed, typed: request.typed, requestId: request.requestId }
      : { before: request.typed, typed: request.typed, requestId: request.requestId, context: request.context };
    const params = { ...(request.stream === false ? { ...base, stream: false } : base), ...this.flagParams(flags) };
    const answer = await link.request<{ requestId?: unknown; done?: unknown; phrase?: unknown }>('_jawata/complete', params);
    const requestId = typeof answer?.requestId === 'number' ? answer.requestId : undefined;
    const done = typeof answer?.done === 'boolean' ? answer.done : undefined;
    const phrase = typeof answer?.phrase === 'string' && answer.phrase !== '' ? answer.phrase : undefined;
    return { ...(requestId === undefined ? {} : { requestId }), ...(done === undefined ? {} : { done }), ...(phrase === undefined ? {} : { phrase }) };
  }

  async chooseBrain(sessionId: string, planId: string, brain: string, model: string): Promise<Record<string, unknown>> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    this.host.log.log(`Hire ${planId}: brain ${brain} ${model}`);
    return (await link.request<Record<string, unknown>>('_jawata/hire/brain', { planId, brain, model })) ?? {};
  }

  async chooseConsultBrain(sessionId: string, brain: string, model: string): Promise<Record<string, unknown>> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    this.host.log.log(`Consult: brain ${brain} ${model}`);
    return (await link.request<Record<string, unknown>>('_jawata/hire/brain', { seat: 'consultant', brain, model })) ?? {};
  }

  /** The hires the engine holds as running under the session (Phase 1b H5): the rows of its registry, for the panel to draw a card for each. */
  async hireTeam(sessionId: string): Promise<{ running: TeamRow[]; ended: EndedRow[] }> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    const answer = await link.request<{ running?: unknown[]; ended?: unknown[] }>('_jawata/hire/team', { sessionId });
    return {
      running: (answer?.running ?? []).flatMap(row => teamRowOf(row)),
      ended: (answer?.ended ?? []).flatMap(row => {
        const e = (row ?? {}) as Record<string, unknown>;
        return typeof e.planId === 'string' && typeof e.state === 'string' ? [{ planId: e.planId, state: e.state }] : [];
      }),
    };
  }

  /** A hired agent's transcript, from the agent (E5): turns of a role and words. */
  async hireTranscript(sessionId: string, planId: string): Promise<TranscriptTurn[]> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    const answer = await link.request<{ turns?: { role?: unknown; text?: unknown; status?: unknown; diff?: unknown; output?: unknown }[] }>('_jawata/hire/transcript', { planId });
    return (answer?.turns ?? []).map(t => {
      const turn: TranscriptTurn = { role: String(t.role ?? ''), text: String(t.text ?? '') };
      if (t.status === 'completed' || t.status === 'failed' || t.status === 'in_progress') { turn.status = t.status; }
      const d = t.diff as { path?: unknown; oldText?: unknown; newText?: unknown } | undefined;
      if (d && typeof d.path === 'string' && typeof d.newText === 'string') {
        turn.diff = { path: d.path, newText: d.newText, ...(typeof d.oldText === 'string' || d.oldText === null ? { oldText: d.oldText } : {}) };
      }
      if (typeof t.output === 'string') { turn.output = t.output; }
      return turn;
    });
  }

  /** The replay the agent sent with a loaded conversation; undefined when it sent none. */
  replayOf(sessionId: string): ReplayMeta | undefined {
    return this.replays.get(sessionId);
  }

  /** Keep the replay a load's answer carries for its session; a session whose answer carries none has none kept. */
  private keepReplay(sessionId: string, answer: SessionAnswer): void {
    const r = answer._meta?.['jawata/replay'] as { first?: unknown; last?: unknown; total?: unknown; page?: unknown; earlier?: unknown; cursor?: unknown } | undefined;
    if (!r || typeof r !== 'object') { this.replays.delete(sessionId); return; }
    const num = (x: unknown) => (typeof x === 'number' ? x : 0);
    const earlier = r.earlier === true;
    this.replays.set(sessionId, {
      total: num(r.total), first: num(r.first), last: num(r.last), page: num(r.page), earlier,
      ...(earlier && typeof r.cursor === 'string' ? { cursor: r.cursor } : {}),
    });
  }

  /** One older page of a loaded conversation, from the cursor the replay gave (`_jawata/session/older`). */
  async olderTurns(sessionId: string, before: string, size?: number): Promise<OlderPage> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    const answer = await link.request<{ turns?: { entries?: unknown }[]; first?: unknown; earlier?: unknown; cursor?: unknown }>(
      '_jawata/session/older', { sessionId, before, ...(size === undefined ? {} : { size }) });
    const turns = Array.isArray(answer?.turns) ? answer.turns : [];
    const earlier = answer?.earlier === true;
    return {
      entries: turns.flatMap(t => (Array.isArray(t.entries) ? t.entries : [])) as OlderPage['entries'],
      first: typeof answer?.first === 'number' ? answer.first : 0,
      earlier,
      ...(earlier && typeof answer.cursor === 'string' ? { cursor: answer.cursor } : {}),
    };
  }

  /** One row per hire of a conversation over its whole recording: the turn it ran in and its last card (`_jawata/session/runs`). */
  async sessionRuns(sessionId: string): Promise<{ turn: number; card: object }[]> {
    const link = this.linkOf(sessionId);
    if (!link) { throw new Error(`No connection for session: ${sessionId}`); }
    const answer = await link.request<{ runs?: { turn?: unknown; card?: unknown }[] }>('_jawata/session/runs', { sessionId });
    const rows = Array.isArray(answer?.runs) ? answer.runs : [];
    return rows.flatMap(r => (typeof r.turn === 'number' && typeof r.card === 'object' && r.card !== null ? [{ turn: r.turn, card: r.card }] : []));
  }

  // --- reading ---

  /**
   * Send a request on the window's one connection, through the link of the active session's agent. Used by the project plug of
   * packages/vscode (its production caller arrives in D2a). Rejects, sending nothing, when no session is active or no link is up.
   */
  async request<Response = unknown>(method: string, params?: unknown): Promise<Response> {
    const active = this.table.active;
    if (!active) { throw new Error('The chat is not connected yet: no session is active.'); }
    const link = this.supply.linkOf(active.agentId);
    if (!link) { throw new Error(`No connection for agent: ${active.agentId}`); }
    return link.request<Response>(method, params);
  }

  /** True when there is an active session whose agent link is up. Used by the project plug of packages/vscode (production caller in D2a). */
  isConnected(): boolean {
    const active = this.table.active;
    return !!active && !!this.supply.linkOf(active.agentId);
  }

  getSession(sessionId: string): SessionInfo | undefined { return snapshotOf(this.table.get(sessionId)); }
  getActiveSession(): SessionInfo | undefined { return snapshotOf(this.table.active); }
  getActiveSessionId(): string | null { return this.table.activeSessionId; }
  getActiveAgentName(): string | null { return this.table.active?.agentName ?? null; }

  dispose(): void {
    this.hearing.forEach(h => h.dispose());
    this.table.clear();
  }

  // --- what the agent says about a session: the only place it is written down ---

  private readonly hear = (notification: SessionNotification): void => {
    const id = notification.sessionId;
    // jawata's own news travels in `_meta` of an update the protocol knows: a kind of its own is refused by the protocol library
    const failed = (notification.update as { _meta?: { 'jawata/loadError'?: { agent?: unknown; why?: unknown } } })._meta?.['jawata/loadError'];
    if (failed && typeof failed.agent === 'string' && typeof failed.why === 'string') {
      this.emit('load-error', id, failed.agent, failed.why);
      return;
    }
    const hire = (notification.update as { _meta?: { 'jawata/hire'?: Record<string, unknown> } })._meta?.['jawata/hire'];
    if (hire && typeof hire.planId === 'string') {
      const card = {
        planId: hire.planId,
        seat: typeof hire.seat === 'string' ? hire.seat : '',
        state: typeof hire.state === 'string' && hire.state !== '' ? hire.state : 'running',
        ...(typeof hire.parentPlanId === 'string' && hire.parentPlanId !== '' ? { parentPlanId: hire.parentPlanId } : {}),
      };
      this.emit('hire-card', id, card);
    }
    this.stillArriving.get(id)?.();
    const noted = this.table.note(notification);
    switch (noted?.kind) {
      case 'commands': this.emit('available-commands-changed', id, noted.commands); break;
      case 'options': this.emit('config-options-changed', id, noted.options); break;
      case 'title': this.emit('session-info-changed', id, { title: noted.title, updatedAt: noted.updatedAt }); break;
      case 'mode': this.emit('mode-changed', id, noted.modeId); break;
    }
  };

  private noteOptions(sessionId: string, options: SessionConfigOption[] | null): void {
    const session = this.table.noteOptions(sessionId, options);
    if (session) { this.emit('config-options-changed', sessionId, session.configOptions); }
  }

  // --- the agent's process ---

  private readonly processEnded = (event: { agentId: string; code: number | null }): void => {
    const session = this.table.ofProcess(event.agentId);
    if (session) {
      this.table.drop(session.sessionId);
      this.emit('agent-disconnected', session.agentName);
      this.emit('active-session-changed', null);
    }
    this.emit('agent-closed', event.agentId, event.code);
  };

  private readonly processFailed = (event: { agentId: string; error: Error }): void => {
    this.emit('agent-error', event.agentId, event.error);
  };

  // --- shared steps ---

  private linkOf(sessionId: string) {
    const session = this.table.get(sessionId);
    return session ? this.supply.linkOf(session.agentId) : undefined;
  }

  private describe(live: LiveAgent, sessionId: string, cwd: string, answer: SessionAnswer = {}): SessionInfo {
    const who = live.connection.initResponse.agentInfo;
    return {
      sessionId,
      agentId: live.agentId,
      agentName: live.name,
      agentDisplayName: who?.title || who?.name || live.name,
      cwd,
      createdAt: new Date().toISOString(),
      initResponse: live.connection.initResponse,
      modes: answer.modes ?? null,
      models: answer.models ?? null,
      configOptions: answer.configOptions ?? null,
      availableCommands: [],
    };
  }

  /**
   * Run a request; if the agent answers that the person must sign in, sign in and run it once more.
   * A sign-in that fails or is declined ends the agent.
   */
  private async signedInFor<T>(live: LiveAgent, request: () => Promise<T>): Promise<T> {
    try {
      return await request();
    } catch (e) {
      if (!needsLogin(e)) { throw e; }
    }
    await (this.signingIn.get(live.agentId) ?? this.signIn(live));
    return request();
  }

  /** The sign-ins under way, by program: whoever else is told to sign in meanwhile waits for this one, so the person is asked once. */
  private readonly signingIn = new Map<string, Promise<void>>();

  /** Sign the person in to this program; one that cannot be signed in to is ended. */
  private signIn(live: LiveAgent): Promise<void> {
    const asking = logIn(live.connection.connection, { name: live.name, init: live.connection.initResponse }, this.host.chooser, this.host.log)
      .catch((e: unknown) => {
        this.supply.stop(live.agentId);
        throw e;
      })
      .finally(() => { this.signingIn.delete(live.agentId); });
    this.signingIn.set(live.agentId, asking);
    return asking;
  }

  /** An answer can arrive after its program ended: a session with nothing behind it is not shown. */
  private stillRunning(live: LiveAgent): void {
    if (!this.supply.linkOf(live.agentId)) { throw new Error('the agent ended'); }
  }

  /**
   * Get ready to open an existing session with an agent: end an active session with another agent,
   * start the agent, check it can do what is asked, and let go of this agent's previous session.
   */
  private async makeRoomFor(agentName: string, sessionId: string, how: 'load' | 'resume'): Promise<LiveAgent> {
    const active = this.table.active;
    if (active && active.agentName !== agentName) { await this.disconnectAgent(active.agentName); }

    const live = await this.supply.obtain(agentName);
    if (!this.supply.capabilitiesOf(agentName)?.[how]) {
      throw new Error(`Agent "${agentName}" does not support session/${how}.`);
    }
    const previous = this.table.active;
    if (previous && previous.sessionId !== sessionId) { this.table.drop(previous.sessionId); }
    return live;
  }
}

/**
 * A copy of a session that is the reader's own: changing it, at any depth, changes nothing here. The
 * facts a session holds are plain data, so a round trip through JSON copies them whole.
 */
function snapshotOf(session: SessionInfo | undefined): SessionInfo | undefined {
  return session && (JSON.parse(JSON.stringify(session)) as SessionInfo);
}

/** A file as the prompt carries it: a link the agent can read, which every agent accepts. */
function fileLink(path: string): ContentBlock {
  const slashed = path.replace(/\\/g, '/');
  // each segment is escaped on its own, so '#', '?' and '%' in a name stay part of the name; a drive letter keeps its colon
  const uri = 'file://' + (slashed.startsWith('/') ? slashed : '/' + slashed)
    .split('/')
    .map(segment => (/^[A-Za-z]:$/.test(segment) ? segment : encodeURIComponent(segment)))
    .join('/');
  return { type: 'resource_link', uri, name: slashed.split('/').pop() || path };
}

/**
 * One row of the engine's team answer as the panel takes it; none when it names no plan.
 * @internal read by the test support only
 */
export function teamRowOf(x: unknown): TeamRow[] {
  const r = (x ?? {}) as Record<string, unknown>;
  if (typeof r.planId !== 'string' || r.planId === '') { return []; }
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const f = (r.facts ?? {}) as Record<string, unknown>;
  const facts = {
    state: str(f.state), sinceSeconds: typeof f.sinceSeconds === 'number' ? f.sinceSeconds : 0,
    ...(Array.isArray(f.waitingFor) ? { waitingFor: f.waitingFor.map(String) } : {}),
    ...(typeof f.waitingForLead === 'string' && f.waitingForLead !== '' ? { waitingForLead: f.waitingForLead } : {}),
    ...(typeof f.currentCall === 'string' ? { currentCall: f.currentCall } : {}),
    ...(typeof f.currentCallSeconds === 'number' ? { currentCallSeconds: f.currentCallSeconds } : {}),
    ...(typeof f.lastTests === 'string' ? { lastTests: f.lastTests } : {}),
    ...(typeof f.lastSaid === 'string' ? { lastSaid: f.lastSaid } : {}),
    ...(typeof f.lastSaidSeconds === 'number' ? { lastSaidSeconds: f.lastSaidSeconds } : {}),
    ...(typeof f.kickOff === 'string' ? { kickOff: f.kickOff } : {}),
    ...(typeof f.steps === 'string' ? { steps: f.steps } : {}),
    ...(typeof f.session === 'string' && f.session !== '' ? { session: f.session } : {}),
  };
  return [{
    planId: r.planId, name: str(r.name), seat: str(r.seat), task: str(r.task), ...(typeof r.brief === 'string' ? { brief: r.brief } : {}), brain: str(r.brain), model: str(r.model),
    parentPlanId: str(r.parentPlanId), elapsedMs: typeof r.elapsedMs === 'number' ? r.elapsedMs : 0, facts,
    calls: Array.isArray(r.calls) ? r.calls.map(String) : [],
    answers: (Array.isArray(r.answers) ? r.answers : []).map(a => {
      const kept = (a ?? {}) as Record<string, unknown>;
      return {
        tool: str(kept.tool), ...(typeof kept.input === 'string' && kept.input !== '' ? { input: kept.input } : {}), answer: str(kept.answer),
        ...(typeof kept.callIndex === 'number' ? { callIndex: kept.callIndex } : {}),
      };
    }),
  }];
}
