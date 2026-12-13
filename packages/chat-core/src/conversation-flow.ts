import type { SessionConfigOption } from '@agentclientprotocol/sdk';

import { agentOf, isOn, LastConversationMemory, PRINCIPAL_BRAIN_OPTION } from './last-conversation.js';
import { reasonOf } from './open-reason.js';
import { MODE_OPTION, modeOf } from './mode.js';
import { AGENT_KEY, type HostPorts, type LastConversation } from './ports.js';
import type { SessionLifecycle } from './session-types.js';

/** The client name the engine's own conversations carry in a session list; the person is told nothing of other clients about these. */
const OWN_CLIENT = 'jawata-agent';


type Needs = Pick<HostPorts, 'settings' | 'chooser' | 'notifier' | 'log' | 'actions' | 'lastConversation' | 'chosenMode'>;

/** What the flow tells the chat itself. */
interface ChatPage {
  /** Say one line in the chat. */
  say(line: string): void;
  /** Show the session's options as they now stand. */
  showOptions(options: SessionConfigOption[]): void;
}

/**
 * The operations the person starts on the conversation: connect, a new conversation, restart,
 * disconnect, open a session the agent has. This is the protocol policy and the asking that go with
 * them: one principal session (a second connect opens none), a question before messages are replaced,
 * a session loaded where the agent can and resumed where it can only do that, and what went wrong
 * told to the person. A host supplies only the means (`chooser`, `notifier`, `actions`).
 *
 * It also decides what the window comes back to after a restart (his ruling, 2026-11-25): the conversation it was showing, on the agent
 * it was held with. A conversation is remembered when the person types into it or opens it from History; New chat forgets; a new session
 * the chat opened by itself replaces nothing until the person types into it.
 */
export class ConversationFlow {
  private readonly memory: LastConversationMemory;
  /** Whether this run has had a conversation in the window: only before that is the remembered one reopened. */
  private shown = false;
  /** The reopen under way: another connect is the same one, and what the person chooses meanwhile comes after it. */
  private reopening?: Promise<void>;
  /** The person disconnected while the reopen was under way: nothing is started in its place. */
  private abandoned = false;
  /** How long a reopen may go without any session before what the person asks next stops waiting for it: its agent's start is taken to hang. */
  reopenPatienceMs = 35_000;
  private reopeningSince = 0;
  /** Counts the reopens, so that one let go of does nothing should it ever answer. */
  private reopenings = 0;
  /** Settles when the reopen under way is let go, so that nothing waits on one that was given up. */
  private givenUp: Promise<void> = Promise.resolve();
  private giveUp: () => void = () => {};

  /** Wait for the reopen under way, if one is. False when a later request let it go meanwhile: that one is what the person wants now. */
  private async afterTheReopen(): Promise<boolean> {
    this.letGoOfAStuckReopen();
    const waitedOn = this.reopenings;
    await this.waiting;
    return waitedOn === this.reopenings;
  }

  /** Let go of a reopen whose agent has not even started in time, so that Connect and New session are not left waiting on it for ever. */
  private letGoOfAStuckReopen(): void {
    if (this.reopening && !this.sessions.getActiveSessionId() && Date.now() - this.reopeningSince >= this.reopenPatienceMs) {
      this.reopenings++;
      this.reopening = undefined;
      this.giveUp();
    }
  }

  /**
   * @param hasContent whether the chat holds messages that opening or starting a conversation would replace
   * @param page what the flow tells the chat itself
   */
  constructor(
    private readonly sessions: SessionLifecycle,
    private readonly host: Needs,
    private readonly hasContent: () => boolean,
    private readonly page: ChatPage,
  ) {
    this.memory = new LastConversationMemory(host);
  }

  /**
   * Connect to the agent and open the principal session. The one open already is kept: no second `session/new` is sent. The first time
   * in a run, a window that remembers a conversation reopens that one instead of starting a new one.
   */
  async connect(): Promise<void> {
    if (!this.host.settings.agents()[AGENT_KEY]) {
      if (await this.host.chooser.confirm(`No agent is set. Name its program in ${this.host.settings.agentSetup}.`, 'Configure Agent')) {
        await this.host.actions.configureAgent();
      }
      return;
    }
    this.letGoOfAStuckReopen();
    if (this.reopening) { return this.reopening; }
    const last = this.shown || this.sessions.getActiveSessionId() ? undefined : this.memory.recall();
    if (!last) {
      await this.connectWith(() => this.sessions.connectToAgent(AGENT_KEY));
      return;
    }
    this.abandoned = false;
    const mine = ++this.reopenings;
    this.reopeningSince = Date.now();
    this.givenUp = new Promise(resolve => { this.giveUp = resolve; });
    this.reopening = this.reopen(last, mine).finally(() => { if (mine === this.reopenings) { this.reopening = undefined; } });
    return this.reopening;
  }

  /**
   * The reopen under way, if one is: what acts on the conversation waits for it, so it reaches that conversation on its own agent. It
   * settles with true when that reopen has ended, and with false when it was given up first.
   */
  get waiting(): Promise<boolean> | undefined {
    return this.reopening && Promise.race([this.reopening.then(() => true), this.givenUp.then(() => false)]);
  }

  /** The person typed into the active conversation: it is the one the window comes back to. */
  typedIn(): void {
    const session = this.sessions.getActiveSession();
    // while it is being reopened it is remembered already, with its own agent, which the session may not be on yet
    if (session && !this.reopening) { this.memory.keep(session); }
  }

  /** The person chose the agent of the active conversation. */
  agentPicked(sessionId: string, agent: string): void {
    const session = this.sessions.getActiveSession();
    if (session?.sessionId === sessionId && this.memory.holds(sessionId)) { this.memory.keep(session, agent); }
  }

  /** The person picked a mode: a Team or Single pick is kept for the next chat; any other value keeps nothing. */
  modePicked(value: string): void {
    if (value !== 'team' && value !== 'single') { return; }
    this.host.chosenMode?.save(value);
  }

  /** The options of a session changed: if it is the remembered one, so may its agent have. */
  optionsChanged(sessionId: string): void {
    const session = this.sessions.getActiveSession();
    if (!this.reopening && session?.sessionId === sessionId && this.memory.holds(sessionId)) { this.memory.keep(session); }
  }

  /** End the session and open a fresh one with the same agent, after asking if messages would be lost. Without a session it connects. */
  async newConversation(): Promise<void> {
    await this.restartWith('Starting a new conversation with', 'start a new conversation', 'Start a new conversation? The messages now shown are cleared.', 'New Conversation');
  }

  /** Restart the agent: the same as a new conversation, since a restarted agent has no session of the one before. */
  async restart(): Promise<void> {
    const name = this.sessions.getActiveSession()?.agentDisplayName;
    if (await this.restartWith('Restarting', 'restart the agent', 'Restart the agent? The messages now shown are cleared.', 'Restart')) {
      this.host.notifier.info(`Restarted ${name}.`);
    }
  }

  /** End the agent and the session held with it. */
  async disconnect(): Promise<void> {
    const name = this.sessions.getActiveAgentName();
    if (!name) {
      this.host.notifier.info('No agent is connected.');
      return;
    }
    if (this.reopening) { this.abandoned = true; }
    if (await this.attempt('disconnect', () => this.sessions.disconnectAgent(name))) { this.host.notifier.info('Disconnected from the agent.'); }
  }

  /** Open a session the agent has. The sessions decide how (loaded, so the earlier conversation shows, or resumed, so it does not); the person is told which. */
  async open(sessionId: string, listed?: { client?: string | null; clientName?: string | null }): Promise<void> {
    if (!await this.afterTheReopen()) { return; }
    if (this.sessions.getActiveSessionId() === sessionId) { return; }
    // no question when another session is shown: sessions are stored, so opening one loses nothing (his words, 2026-11-17)
    let how: 'loaded' | 'resumed' | 'left' | undefined;
    const opened = await this.attempt('open the session', async () => { how = await this.load(sessionId); });
    // overtaken by what the person opened since: that one is shown and kept, and nothing is said of this one
    if (how === 'left') { return; }
    const session = this.sessions.getActiveSession();
    if (opened && session) {
      this.shown = true;
      this.memory.keep(session);
    }
    // a session another client recorded is shown from what was recorded: that client's own memory of it is not resumed (his ruling 2026-11-18)
    const other = listed?.client === undefined || listed.client === null || listed.client === OWN_CLIENT ? undefined : listed.clientName ?? listed.client;
    if (opened && other !== undefined) {
      this.host.notifier.info(`This is a ${other} session. Its recorded messages are shown; a new message here starts with fresh context, because ${other} does not resume it.`);
    }
  }

  /** Open a session the agent has, behind a progress: the one way a past conversation is opened, from History and at the start. */
  private async load(sessionId: string): Promise<'loaded' | 'resumed' | 'left'> {
    const how = await this.host.notifier.progress('Opening the session…', () => this.sessions.open(AGENT_KEY, sessionId));
    if (how === 'resumed') { this.host.notifier.info('Resumed the session; its earlier messages are not shown.'); }
    return how;
  }

  /** Reopen the remembered conversation; if that cannot be done, start a new one and say in the chat why. What is remembered stays. */
  private async reopen(last: LastConversation, mine: number): Promise<void> {
    let why: string;
    try {
      await this.load(last.sessionId);
      if (this.abandoned || mine !== this.reopenings) { return; }
      if (last.agent) { await this.putOn(last.agent); }
      await this.putModeOn();
      this.shown = true;
      return;
    } catch (e) {
      if (this.abandoned || mine !== this.reopenings) { return; }
      this.host.log.logError('Failed to reopen the last conversation', e);
      why = oneLine(reasonOf(e));
    }
    // a conversation that was loaded but cannot be put on its agent is ended; one that was not loaded left no session
    // the new session has its own start to wait for: the time the reopen took to fail does not count against it
    this.reopeningSince = Date.now();
    const started = await this.connectWith(() => (this.sessions.getActiveSessionId() ? this.sessions.newConversation() : this.sessions.connectToAgent(AGENT_KEY)),
      () => mine === this.reopenings);
    if (mine !== this.reopenings) { return; }
    this.page.say(`The last conversation could not be reopened: ${why}.${started ? ' This is a new one.' : ''}`);
  }

  /** Put the active session on the mode the person last picked, if one was kept and the session is not on it. Nothing is sent otherwise. */
  private async putModeOn(): Promise<void> {
    const session = this.sessions.getActiveSession();
    const kept = this.host.chosenMode?.load();
    const mode = modeOf(session);
    if (!session || !kept || !mode || mode.team === (kept === 'team')) { return; }
    try {
      const options = await this.sessions.setConfigOption(session.sessionId, MODE_OPTION, kept, true);
      if (options) { this.page.showOptions(options); }
    } catch (e) {
      this.host.log.logError('Failed to put the chat on its kept mode', e);
    }
  }

  /** Put the active session on the agent its conversation was held with, if it is not on it. */
  private async putOn(agent: string): Promise<void> {
    const session = this.sessions.getActiveSession();
    if (!session) { throw new Error('the agent ended'); }
    if (isOn(agentOf(session), agent)) { return; }
    let options: SessionConfigOption[] | null;
    try {
      options = await this.sessions.setConfigOption(session.sessionId, PRINCIPAL_BRAIN_OPTION, agent, true);
    } catch (e) {
      throw new Error(`its agent ${agent} is not available (${reasonOf(e)})`);
    }
    if (options) { this.page.showOptions(options); }
  }

  /** Open a session with the agent, behind a progress; a failure is told to the person while it is still wanted. True when it was done. */
  private async connectWith(open: () => Promise<unknown>, wanted?: () => boolean): Promise<boolean> {
    const done = await this.attempt('connect', () => this.host.notifier.progress('Connecting to the agent…', open), wanted);
    if (done) {
      this.shown = true;
      await this.putModeOn();
    }
    return done;
  }

  /** Run a job; if it throws, log it and, unless the job was given up meanwhile, tell the person what could not be done. */
  private async attempt(what: string, job: () => PromiseLike<unknown>, wanted: () => boolean = () => true): Promise<boolean> {
    try {
      await job();
      return true;
    } catch (e) {
      this.host.log.logError(`Failed to ${what}`, e);
      if (wanted()) { this.host.notifier.error(`Failed to ${what}: ${reasonOf(e)}`); }
      return false;
    }
  }

  /** Ask, if messages would be lost, then end the session and open a new one; true when it was done. */
  private async restartWith(doing: string, what: string, question: string, yes: string): Promise<boolean> {
    if (!await this.afterTheReopen()) { return false; }
    const session = this.sessions.getActiveSession();
    // a new conversation is the person's choice: from here nothing older comes back
    if (!session) { this.memory.forget(); await this.connect(); return false; }
    if (this.hasContent() && !await this.host.chooser.confirm(question, yes)) { return false; }
    this.memory.forget();
    const done = await this.attempt(what, () => this.host.notifier.progress(`${doing} ${session.agentDisplayName}…`, () => this.sessions.newConversation()));
    if (done) { await this.putModeOn(); }
    return done;
  }
}

/** A reason as part of one line of the chat: no line breaks, no full stop of its own at the end. */
const oneLine = (reason: string): string => reason.replace(/\s+/g, ' ').trim().replace(/\.+$/, '');
