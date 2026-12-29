import type { RequestPermissionRequest, RequestPermissionResponse, SessionConfigOption, SessionNotification } from '@agentclientprotocol/sdk';

import type { ConversationFlow } from './conversation-flow.js';
import { agentOf, PRINCIPAL_BRAIN_OPTION } from './last-conversation.js';
import { MODE_OPTION } from './mode.js';
import { permissionTitle } from './permission-title.js';
import { AGENT_KEY, type HostPorts } from './ports.js';
import type { ChatSessions, SessionEvents, SessionInfo } from './session-types.js';
import type { AgentUpdates, UpdateListener } from './agent-updates.js';
import { VIEW_CONTRACT_VERSION, isViewIntent, type Disposable, type ViewIntent, type ViewMessage, type ViewPort } from './view.js';
import type { PromptImage } from './session-manager.js';
import { hireFromEntry, initialViewState, reduce, reduceAll, withPicturesNotKept, type ViewState } from './view-state.js';

/** One session as the agent lists it. */
type ListedSession = Awaited<ReturnType<ChatSessions['listSessions']>>['sessions'][number];

/**
 * Where a History list stands. `own`: the agent's list filtered to this window's workspace; `rest`: the agent's whole list. Each
 * phase has its own agent cursor, and `shown` holds the sessions already told to the page, so a session is never told twice.
 */
interface ListPosition { phase: 'own' | 'rest'; agentCursor?: string; shown: string[] }

/** A prompt that waits behind the running turn: its number, its words, and the paths of its files. */
interface WaitingPrompt { id: number; text: string; paths: string[] }

/** The cursor the page holds, read back; a cursor that is not one of ours starts the list again. */
function readPosition(cursor?: string): ListPosition {
  if (cursor) {
    try {
      const p = JSON.parse(cursor) as Partial<ListPosition>;
      if (p.phase === 'own' || p.phase === 'rest') { return { phase: p.phase, agentCursor: p.agentCursor, shown: Array.isArray(p.shown) ? p.shown : [] }; }
    } catch { /* not ours: the list starts again */ }
  }
  return { phase: 'own', shown: [] };
}

/** The role pick the engine sends as a session_info_update in `_meta` (the literal of acp-contract's META_SEAT_CHOICE; chat-core's sources keep no import of it). */
const SEAT_CHOICE_META = 'jawata/seatChoice';
/** The proposal marker the engine sends in a permission request's `_meta` (the literal of acp-contract's META_PROPOSAL; no import). */
const PROPOSAL_META = 'jawata/proposal';
/** What the person does to the conversation shown: it waits while that conversation is being reopened. */
const ACTS_ON_THE_CONVERSATION: ReadonlySet<ViewIntent['type']> = new Set(['sendPrompt', 'sendNow', 'setMode', 'setModel', 'setConfigOption', 'chooseBrain']);

/**
 * The chat as the core runs it (architecture S4: a reducer from ACP updates and the page's intents to
 * the stream of messages the page is told). It owns the conversation (the transcript), the turn, the
 * permission round trip through the session manager; it reaches a page only through a {@link ViewPort}
 * and the host only through its ports. The operations the person starts on the conversation are the
 * {@link ConversationFlow} it is given.
 */
export class ChatController {
  private port?: ViewPort;
  /** The pages beside the chat (Agent Control, the side discussion). */
  private readonly panels = new Set<ViewPort>();
  /** What each panel beside the chat draws: 'all' is told every message, 'agents' is not told the streamed words. */
  private readonly panelDrawing = new Map<ViewPort, 'all' | 'agents'>();
  /** The bytes of attached pictures, by the path shown for them, until the prompt that carries them is sent. */
  private readonly images = new Map<string, PromptImage>();
  private pastedCount = 0;
  /** Whether the port in use is a page a person opened (see {@link attachPage}). */
  private portIsPage = false;
  /** Whether the page in use has said ready, so that what is told it now will be heard. */
  private portReady = false;
  /** A command asked for the sessions before the page was ready to show them. */
  private historyWanted = false;
  private portSubscriptions: Disposable[] = [];
  /** The page in use said ready for another contract number: it is told the core's state, so it can say so, and nothing it asks is done. */
  private portRefused = false;
  /** The pages refused for their contract number: one seated again stays refused, since a page that is shown again does not reload. */
  private readonly refusedPages = new WeakSet<ViewPort>();
  /** What the host was last told about the turn (see {@link onTurnChanged}): the chat's, whatever page is seated or none. */
  private reportedTurn = false;
  private readonly turnListeners = new Set<(inProgress: boolean) => void>();
  /** What the page shows, folded as the core posts: a page that comes later is given it. */
  private view: ViewState = initialViewState();
  /** The consultant's words while it writes the summary that goes back; null at any other time. */
  private summary: string | null = null;
  /**
   * Prompts typed during a turn, with the paths of their files, in the order they were typed; the page is shown them as `queued`. Each has
   * a number of its own, by which the page takes it out again before it is sent (28i R1.1 D25).
   */
  private pending: WaitingPrompt[] = [];
  /** The number the last waiting prompt was given: the next one gets the one above it, so no number is given twice. */
  private waitingNumbers = 0;
  /** The waiting prompt that is being sent: it stays first in `pending` until its turn ends, and is past taking out. */
  private sending: WaitingPrompt | null = null;
  /** While a session is loaded, the updates of its replay wait here and are folded in one pass when the load ends. */
  private replay: ViewMessage[] | null = null;
  /** The session the waiting prompts were typed in: they are not sent to another. */
  private pendingIn: string | null = null;
  private readonly updateListener: UpdateListener;
  private readonly hearing: Disposable;
  private readonly asking: Disposable;
  /** Hears the engine's extension notifications: the grey words and corrections of a phrase. */
  private readonly phraseHearing: Disposable;
  /** The number of the newest grey-text request sent; a notification of any other request is dropped. */
  private phraseRequest = 0;
  /** The newest request for which a word was heard, so the reply's whole phrase is not told as well. */
  private phraseWordsHeardFor?: number;
  /** Proposals shown to the person and not yet answered, by request. */
  private readonly unanswered = new Map<string, { resolve: (answer: RequestPermissionResponse) => void; optionIds: string[] }>();
  private proposals = 0;
  private readonly unsubscribe: (() => void)[] = [];
  /** Settles when the stored input history has been read (or could not be): nothing is saved over it before. */
  private readonly historyRead: Promise<void>;

  /** The cursor of the older page the chat may ask for next; null when the replay says there are no older turns. */
  private olderCursor: string | null = null;
  /** An ask for an older page is on its way: a second ask waits for its answer. */
  private olderOpen = false;
  /** The count of older turns the page was last told; a failed ask tells it again. */
  private earlierCount = 0;

  /**
   * @param flow connect, new conversation, restart, disconnect and open: the one route for the page's intents
   *   and the host's commands. It asks the controller whether messages would be lost, so it is built with a
   *   closure over the controller (`() => chat.hasChatContent`) and given here.
   */
  constructor(
    private readonly sessions: ChatSessions,
    private readonly updates: AgentUpdates,
    private readonly host: Pick<HostPorts, 'log' | 'actions' | 'inputHistory' | 'notifier' | 'settings' | 'sentPictures' | 'completionSwitches'>,
    readonly flow: ConversationFlow,
  ) {
    this.historyRead = this.readInputHistory();
    // the two switches of the ABC menu: the ones kept for this window, or both on when none were kept
    const kept = this.host.completionSwitches?.load();
    this.view = { ...this.view, completionSwitches: kept ?? { list: true, model: true } };
    this.updateListener = (update) => this.handleSessionUpdate(update);
    this.hearing = this.updates.onUpdate(this.updateListener);
    this.phraseHearing = this.updates.onExtension((method, params) => this.handleExtension(method, params));
    this.asking = this.updates.onPermissionRequest(request => this.askPermission(request));

    this.listen('active-session-changed', (sessionId) => {
      if (sessionId !== this.pendingIn) { this.pending = []; this.pendingIn = sessionId; this.withdrawProposals(); this.dropSides(); }
      this.sendCurrentState();
      // a conversation being loaded is told the switches at its load end, so it is not told twice
      if (sessionId !== null && !this.loadingSession) { this.sendFlags(sessionId); }
    });
    this.listen('clear-chat', () => this.clearChat());
    this.listen('config-options-changed', (sessionId) => this.flow.optionsChanged(sessionId));
    this.listen('mode-changed', () => {
      const modes = this.sessions.getActiveSession()?.modes;
      if (modes) { this.post({ type: 'modesUpdate', modes }); }
    });
    this.listen('model-changed', () => {
      const models = this.sessions.getActiveSession()?.models;
      if (models) { this.post({ type: 'modelsUpdate', models }); }
    });
    // the agent is starting and its session opening: the page shows loading, not "No agent is connected" with a Connect button
    // a newer opening leaves behind what an older load had replayed so far; its own load, if it is one, starts the buffer again
    this.listen('agent-opening', () => { this.replay = null; this.post({ type: 'loadSessionStart' }); });
    this.listen('agent-opened', (_agentName, ok) => this.post({ type: 'loadSessionEnd', ok }));
    this.listen('session-load-start', () => { this.loadingSession = true; this.forgetOlder(); this.pending = []; this.dropSides(); this.post({ type: 'loadSessionStart' }); this.replay = []; });
    this.listen('session-load-end', (sessionId, _agentName, ok) => {
      this.loadingSession = false;
      this.endReplay(this.picturesToNote(sessionId));
      if (ok) { this.sendFlags(sessionId); }
      this.post({ type: 'loadSessionEnd', ok });
      // the answer to a load carries modes, models and options of the restored session: tell the page
      // again, because the `active-session-changed` before it came while those were still unknown
      if (ok) { this.sendCurrentState(); }
      if (ok) { void this.afterLoad(sessionId); }
    });
    this.listen('session-info-changed', (sessionId, update) => {
      if (sessionId !== this.sessions.getActiveSessionId()) { return; }
      this.post({ type: 'sessionInfoUpdate', title: update.title ?? null });
    });
  }

  /** Whether a conversation is being loaded (between its session-load-start and session-load-end), so it is not told the switches yet. */
  private loadingSession = false;

  /**
   * Tells the engine the two switch values of the window as they are now. A rejection is logged and changes nothing the person sees.
   */
  private sendFlags(sessionId: string): void {
    const s = this.view.completionSwitches;
    this.sessions.sendCompleteFlags(sessionId, { useList: s.list, useModel: s.model })
      .catch((e: unknown) => this.host.log.logError('Failed to send the completion flags', e));
  }

  /** Listen to one of the sessions' events; {@link dispose} lets go of it. */
  private listen<K extends keyof SessionEvents>(event: K, listener: (...args: SessionEvents[K]) => void): void {
    this.sessions.on(event, listener);
    this.unsubscribe.push(() => this.sessions.off(event, listener));
  }

  /** What the page shows now: the folded state a late page is given. */
  snapshot(): ViewState {
    return this.view;
  }

  /**
   * Use this port to reach the page, in place of any port attached before. Dispose the result to let
   * go of it. A host with a page, or a test, attaches its own. The core serves ONE page at a time: a
   * port that is replaced is no longer told anything and does not hear it was replaced (the log says
   * so); a host that shows more than one page needs a fan-out of its own (28k, 32).
   */
  attach(port: ViewPort): Disposable {
    return this.seat(port, false);
  }

  /**
   * The seat policy for pages, one place for every host: a page a person has opened takes over from the page that is in use (the chat
   * moves where it was last shown), and never from a port that is not a page (a test's, a relay's), which a page that resolves late
   * must not take. Undefined when it did not take the seat.
   */
  attachPage(port: ViewPort): Disposable | undefined {
    if (this.port && !this.portIsPage) { return undefined; }
    return this.seat(port, true);
  }

  /**
   * Another page beside the chat (the Agent Control panel, the side discussion). A panel attached as 'all' (the default) is told
   * every message the chat is told. A panel attached as 'agents' is told every message except the streamed words (agent message and
   * thought chunks and side-thread updates); it still gets the team, hire, prompt and turn-boundary messages. What it asks is handled
   * like the chat's own. It does not take the chat's seat.
   */
  attachPanel(port: ViewPort, drawing: 'all' | 'agents' = 'all'): Disposable {
    this.panels.add(port);
    this.panelDrawing.set(port, drawing);
    const subscriptions = [
      port.onMessage(message => this.hearPanel(port, message)),
      port.onDispose(() => { this.forgetPanel(port); }),
    ];
    return { dispose: () => { subscriptions.forEach(s => s.dispose()); this.forgetPanel(port); } };
  }

  private forgetPanel(port: ViewPort): void {
    this.panels.delete(port);
    this.panelDrawing.delete(port);
  }

  private async hearPanel(port: ViewPort, message: unknown): Promise<void> {
    if (!isViewIntent(message)) { return; }
    if (message.type === 'ready') { port.post({ type: 'snapshot', state: this.snapshot() }); return; }
    await this.handle(message);
  }

  /**
   * Tell the panels beside the chat. A panel attached as 'agents' is not told the streamed words (an agent message or thought chunk,
   * or a side-thread update); every other message reaches it. One that cannot be reached must not fail the others or the conversation.
   */
  private tellPanels(message: ViewMessage): void {
    const streamed = message.type === 'sideUpdate'
      || (message.type === 'sessionUpdate' && (message.update.sessionUpdate === 'agent_message_chunk' || message.update.sessionUpdate === 'agent_thought_chunk'));
    for (const panel of this.panels) {
      if (streamed && this.panelDrawing.get(panel) === 'agents') { continue; }
      try {
        panel.post(message);
      } catch (e) {
        this.host.log.logError(`ChatController: a panel could not be told ${message.type}`, e);
      }
    }
  }

  private seat(port: ViewPort, page: boolean): Disposable {
    if (this.port && this.port !== port) {
      this.host.log.log('ChatController: a port was replaced by another; the earlier page is no longer told anything');
    }
    this.portSubscriptions.forEach(s => s.dispose());
    this.port = port;
    this.portIsPage = page;
    this.portReady = false;
    this.portRefused = this.refusedPages.has(port);
    const subscriptions = [
      port.onMessage((message) => this.hear(message)),
      port.onDispose(() => { if (this.port === port) { this.letGo(); } }),
    ];
    this.portSubscriptions = subscriptions;
    return {
      dispose: () => {
        subscriptions.forEach(s => s.dispose());
        if (this.port === port) { this.letGo(); this.portSubscriptions = []; }
      },
    };
  }


  /**
   * The port in use is gone: nothing is told until another is seated. A request to show the sessions that was waiting for this page goes
   * with it, so that a page coming later is not shown the list unasked (ledger 28i-C21-7).
   */
  private letGo(): void {
    this.port = undefined;
    this.portIsPage = false;
    this.portReady = false;
    this.portRefused = false;
    this.historyWanted = false;
  }

  /** What the page asked of the core. One entry for every route a prompt or a request can take. */
  async handle(intent: ViewIntent): Promise<void> {
    // sent or chosen while the window's conversation is still being reopened: it comes after the reopen, on that conversation and its agent
    const waiting = ACTS_ON_THE_CONVERSATION.has(intent.type) ? this.flow.waiting : undefined;
    // that reopen was given up: what was meant for its conversation is not done to another one, and the person is told outside the
    // conversation, whose messages the next one replaces
    if (waiting && !await waiting) {
      const what = intent.type === 'sendPrompt' ? `Not sent, because the conversation it was typed in did not open: ${intent.text}`
        : 'Not done, because the conversation it was chosen in did not open.';
      this.host.notifier.error(what);
      return;
    }
    switch (intent.type) {
      case 'ready':
        if (intent.contractVersion !== VIEW_CONTRACT_VERSION) {
          // the page refuses a core of another number from the state it is told; the core refuses the page the same way (ledger 28i-C13-8)
          this.host.log.log(`ChatController: refused a page of contract ${intent.contractVersion ?? 'none'}; this core is ${VIEW_CONTRACT_VERSION}`);
          this.portRefused = true;
          if (this.port) { this.refusedPages.add(this.port); }
          this.portReady = false;
          this.sendCurrentState();
          break;
        }
        this.portRefused = false;
        if (this.port) { this.refusedPages.delete(this.port); } // a page that reloaded and names this number is served again
        this.sendCurrentState();
        this.port?.post({ type: 'snapshot', state: this.snapshot() });
        this.portReady = true;
        // Phase 1b H5: a page that (re)connects is drawn the engine's running hires at once, and again while it stays
        this.lastTeam = '';
        this.watchTeam();
        if (this.historyWanted) { this.historyWanted = false; await this.listSessions(undefined, true); }
        break;
      case 'sendPrompt':
        await this.sendOrQueue(intent.text, intent.files ?? []);
        break;
      case 'sendNow':
        if (this.view.processing) { await this.cancelTurn(); } else { await this.sendQueued(); }
        break;
      case 'dropQueued':
        this.dropWaiting(intent.id);
        break;
      case 'cancelTurn':
        await this.cancelTurn();
        break;
      case 'setMode':
        await this.setMode(intent.modeId);
        break;
      case 'setModel':
        await this.setModel(intent.modelId);
        break;
      case 'setConfigOption':
        await this.setConfigOption(intent.configId, intent.value);
        break;
      case 'connectAgent':
        await this.flow.connect();
        break;
      case 'disconnectAgent':
        await this.flow.disconnect();
        break;
      case 'configureAgent':
        await this.host.actions.configureAgent();
        break;
      case 'detachFile':
        this.post({ type: 'file-detached', path: intent.path });
        break;
      case 'answerPermission':
        this.answerPermission(intent.requestId, intent.optionId);
        break;
      case 'keepDraft':
        this.post({ type: 'draft', text: intent.text });
        break;
      case 'listSessions':
        await this.listSessions(intent.cursor);
        break;
      case 'openSession':
        await this.flow.open(intent.sessionId, this.view.history?.sessions.find(s => s.sessionId === intent.sessionId));
        break;
      case 'newConversation':
        await this.flow.newConversation();
        break;
      case 'listBrains':
        await this.changeActive('list the brains', async id => { this.post({ type: 'brainList', brains: await this.sessions.listBrains(id) }); });
        return;
      case 'setCompletionSwitch': {
        // one of the two switches of the ABC menu: kept for this window, and the page is told the state again
        const current = this.view.completionSwitches;
        const next = intent.which === 'list' ? { list: intent.on, model: current.model } : { list: current.list, model: intent.on };
        this.view = { ...this.view, completionSwitches: next };
        this.host.completionSwitches?.save(next);
        this.post({ type: 'snapshot', state: this.snapshot() });
        // the engine is told the new pair when the switch changed and a conversation is active; the same value sends nothing
        const changed = intent.which === 'list' ? current.list !== intent.on : current.model !== intent.on;
        const active = this.sessions.getActiveSessionId();
        if (changed && active) { this.sendFlags(active); }
        return;
      }
      case 'completeWords': {
        const id = this.sessions.getActiveSessionId();
        if (!id) { return; }
        // a switch that is off sends no request for its part: with the words off, no words are asked at all
        const switches = this.view.completionSwitches;
        if (!switches.list) { return; }
        const { before, prefix } = intent;
        let answer: { candidates: string[]; phrase?: string };
        try {
          answer = await this.sessions.completeWords(id, before, prefix, this.conversationContext(), { useList: switches.list, useModel: switches.model });
        } catch (e) {
          this.host.log.logError('Failed to complete the words', e);
          answer = { candidates: [] };
        }
        const { candidates, phrase } = answer;
        this.post({
          type: 'completion', before, ...(prefix === undefined ? {} : { prefix }),
          candidates, ...(phrase === undefined ? {} : { phrase }),
        });
        return;
      }
      // The grey text: phraseStart first, then the engine's words. The reply's phrase is posted as one phraseWord only when the
      // reply has no `done: true` (an engine that does not stream), the request is still the newest, and no word was heard for it.
      case 'completePhrase': {
        const id = this.sessions.getActiveSessionId();
        if (!id) { return; }
        // the grey text is asked whenever either switch is on: the list alone still gets the typo correction (useModel false),
        // and with both off nothing is asked, so nothing is started for it
        const switches = this.view.completionSwitches;
        if (!switches.list && !switches.model) { return; }
        const requestId = ++this.phraseRequest;
        this.post({ type: 'phraseStart', requestId, typed: intent.typed });
        const context = this.conversationContext();
        let answer: { phrase?: string; done?: boolean };
        try {
          answer = await this.sessions.completePhrase(id, { typed: intent.typed, requestId, ...(context === undefined ? {} : { context }) }, { useList: switches.list, useModel: switches.model });
        } catch (e) {
          this.host.log.logError('Failed to complete the phrase', e);
          return;
        }
        if (answer.done !== true && answer.phrase !== undefined && this.phraseRequest === requestId && this.phraseWordsHeardFor !== requestId) {
          this.post({ type: 'phraseWord', requestId, index: 0, word: answer.phrase, last: true });
        }
        return;
      }
      case 'chooseBrain':
        await this.changeActive('change the brain', async id => {
          const answer = await this.sessions.chooseBrain(id, intent.planId, intent.brain, intent.model);
          if (typeof answer.applies === 'string' && typeof answer.seat === 'string') {
            this.post({
              type: 'seatChoice',
              seat: answer.seat,
              brain: typeof answer.brain === 'string' ? answer.brain : intent.brain,
              model: typeof answer.model === 'string' ? answer.model : intent.model,
              applies: answer.applies,
            });
            return;
          }
          const hire = hireFromEntry(answer);
          if (hire) { this.post({ type: 'hireChanged', hire }); } else { this.post({ type: 'error', message: 'The agent did not say how the agent stands after the change of brain.' }); }
        });
        return;
      case 'chooseConsultBrain':
        // 28h-bugfixes H11 (B): the consult's agent is picked in its panel and stored for the consultant seat
        await this.changeActive('change the consult\'s agent', async id => {
          const answer = await this.sessions.chooseConsultBrain(id, intent.brain, intent.model);
          this.post({
            type: 'seatChoice',
            seat: 'consultant',
            brain: typeof answer.brain === 'string' ? answer.brain : intent.brain,
            model: typeof answer.model === 'string' ? answer.model : intent.model,
            applies: typeof answer.applies === 'string' ? answer.applies : 'applies from the consult\'s next question',
          });
        });
        return;
      case 'stopHire':
        await this.changeActive('stop the hire', id => this.sessions.stopHire(id, intent.planId));
        break;
      case 'stopAll':
        await this.changeActive('stop every agent', async id => {
          const stopped = await this.sessions.stopAll(id);
          this.host.notifier.info(stopped.length > 0 ? `Stopped ${stopped.join(', ')}.` : 'No agent was running; programs they had left running were ended.');
        });
        break;
      case 'openTranscript':
        await this.openTranscript(intent.planId);
        break;
      case 'askOlder':
        await this.askOlder();
        break;
      case 'askSide':
        return intent.thread ? this.askConsult(intent.text) : this.askSide(intent.text);
      case 'closeSide':
        this.dropSide(intent.thread);
        this.host.actions.hideSide(intent.thread);
        return;
      case 'openSide':
        this.host.actions.showSide(intent.thread);
        if (!intent.text?.trim()) { return; }
        if (!intent.thread) { return this.askSide(intent.text); }
        // a topic typed after /consult is a new consult
        this.dropSide('consult');
        return this.askConsult(intent.text);
      case 'sendBack':
        return this.sendBack();
      case 'chooseFiles': {
        const chosen = await this.host.actions.chooseFiles();
        for (const file of chosen) { this.hold(file.path, file.image); }
        return;
      }
      case 'attachPasted':
        this.hold(`pasted:${++this.pastedCount}:${intent.name}`, { mimeType: intent.mimeType, data: intent.data }, intent.name);
        return;
      case 'pageFailed':
        this.host.log.logError('ChatController: the page stopped drawing the chat and shows the person a notice', intent.message);
        break;
    }
  }

  /** Send a prompt as if it were typed into the chat: the same intent the page's own send is. Resolves when the turn, and any prompt queued behind it, ends. */
  sendPrompt(text: string): Promise<void> {
    return this.handle({ type: 'sendPrompt', text });
  }

  /** Whether the chat holds any messages: what the person would lose by clearing it. */
  get hasChatContent(): boolean {
    return this.view.entries.length > 0;
  }

  /** Say one line in the chat about something that did not go as the person would expect. */
  say(line: string): void {
    this.post({ type: 'error', message: line });
  }

  /** Show the session's options as they now stand, after the core changed one itself. */
  showOptions(options: SessionConfigOption[]): void {
    this.post({ type: 'configOptionsUpdate', configOptions: options });
  }

  /** Clear the chat history and return the page to its welcome state. */
  clearChat(): void {
    this.forgetOlder();
    this.pending = [];
    this.withdrawProposals();
    this.post({ type: 'clearChat' });
  }

  /** Hold a picture's bytes beside its path until the prompt it goes with is sent. */
  private hold(path: string, image?: PromptImage, name?: string): void {
    if (image) { this.images.set(path, image); }
    // a picture's chip shows it before it is sent (28h D57 (b))
    this.post({ type: 'file-attached', path, name: name ?? (path.split(/[\\/]/).pop() || path), ...(image ? { image: dataUrl(image) } : {}) });
  }

  /** Tell the page to include this file in the next prompt, and bring the page into view. */
  attachFile(path: string): void {
    if (!this.port) { return; }
    this.post({ type: 'file-attached', path, name: path.split(/[\\/]/).pop() || path });
    this.port.reveal?.();
  }

  /** How often the panel asks the engine which hires run under the chat (Phase 1b H5). */
  static readonly TEAM_POLL_MS = 3_000;
  private teamTimer?: unknown;
  /** What the engine last said, so the page is told only a change. */
  private lastTeam = '';
  /** The sessions whose engine has no team request: asked once, not again. */
  private readonly teamUnasked = new Set<string>();
  /** The sessions whose engine failed to answer once for another reason, which is logged once. */
  private readonly teamFailedOnce = new Set<string>();

  /** Asks the engine at once and then every few seconds which hires run under the active chat, and tells the page when that changed. */
  private watchTeam(): void {
    void this.askTeam();
    if (this.teamTimer) { return; }
    this.teamTimer = setInterval(() => { void this.askTeam(); }, ChatController.TEAM_POLL_MS);
    (this.teamTimer as { unref?: () => void }).unref?.();
  }

  private async askTeam(): Promise<void> {
    const sessionId = this.sessions.getActiveSessionId();
    if (!sessionId || !this.portReady || this.teamUnasked.has(sessionId)) { return; }
    try {
      const { running, ended } = await this.sessions.hireTeam(sessionId);
      // C1b R4: the seconds change on every ask, so a change is judged without them; the page counts on from the last figures it was told
      const said = JSON.stringify({ running, ended }, (key, value) => (key === 'sinceSeconds' || key === 'currentCallSeconds' || key === 'elapsedMs' ? undefined : value));
      if (said === this.lastTeam || sessionId !== this.sessions.getActiveSessionId()) { return; }
      this.lastTeam = said;
      this.post({ type: 'teamTruth', running, ended });
    } catch (e) {
      // C1b A10: only an engine without the request (older than 1b) is not asked again; any other failure is asked again at the next tick
      const failed = e as { code?: unknown; message?: unknown };
      if (failed.code === -32601 || /method not found/i.test(String(failed.message ?? ''))) {
        this.teamUnasked.add(sessionId);
        this.host.log.log(`The engine has no request for the running hires (${String(failed.message)}); the panel shows the hires its events draw`);
      } else if (!this.teamFailedOnce.has(sessionId)) {
        // the first other failure of a chat is logged once; the asking goes on
        this.teamFailedOnce.add(sessionId);
        this.host.log.log(`The engine did not answer which hires run (${String(failed.message)}); asked again every ${ChatController.TEAM_POLL_MS / 1000} s`);
      }
    }
  }

  /**
   * Passes on a grey word or a correction of the newest request as the page's message. A notification of any other request,
   * or one whose fields are not of the agreed types, is dropped. The method may come with or without its leading underscore.
   */
  private handleExtension(method: string, params: unknown): void {
    const name = method.replace(/^_/, '');
    const p = params as Record<string, unknown> | null | undefined;
    if (!p || p.requestId !== this.phraseRequest) { return; }
    if (name === 'jawata/complete/word') {
      if (typeof p.index !== 'number' || typeof p.word !== 'string' || typeof p.last !== 'boolean') { return; }
      this.phraseWordsHeardFor = this.phraseRequest;
      this.post({ type: 'phraseWord', requestId: this.phraseRequest, index: p.index, word: p.word, last: p.last });
    } else if (name === 'jawata/complete/correction') {
      if (typeof p.from !== 'string' || typeof p.to !== 'string') { return; }
      this.post({ type: 'phraseCorrection', requestId: this.phraseRequest, from: p.from, to: p.to });
    }
  }

  /**
   * The conversation's context for a grey-text request: the text of his last message and of the agent's last answer.
   * A field is left out when there is none; undefined when neither is there.
   */
  private conversationContext(): { user?: string; agent?: string } | undefined {
    let user: string | undefined;
    let agent: string | undefined;
    for (let i = this.view.entries.length - 1; i >= 0 && (user === undefined || agent === undefined); i--) {
      const entry = this.view.entries[i];
      if (entry.kind === 'turn' && agent === undefined) {
        agent = entry.turn.parts.map(part => (part.kind === 'text' ? part.text : '')).join('') || undefined;
      } else if (entry.kind === 'user' && user === undefined) {
        user = entry.text || undefined;
      }
    }
    if (user === undefined && agent === undefined) { return undefined; }
    return { ...(user === undefined ? {} : { user }), ...(agent === undefined ? {} : { agent }) };
  }

  dispose(): void {
    if (this.teamTimer) { clearInterval(this.teamTimer); this.teamTimer = undefined; }
    this.turnListeners.clear();
    this.hearing.dispose();
    this.phraseHearing.dispose();
    this.asking.dispose();
    this.withdrawProposals();
    this.unsubscribe.splice(0).forEach(stop => stop());
    this.portSubscriptions.forEach(s => s.dispose());
    this.portSubscriptions = [];
    this.port = undefined;
  }

  private async hear(message: unknown): Promise<void> {
    if (!isViewIntent(message)) {
      this.host.log.log(`ChatController: ignoring a message that is not an intent: ${JSON.stringify(message)?.slice(0, 200)}`);
      return;
    }
    if (this.portRefused && message.type !== 'ready') {
      this.host.log.log(`ChatController: ignoring ${message.type} from a page of another contract number`);
      return;
    }
    // what the person typed in the chat's own page is theirs to bring back; a prompt a host command sends is not typed, and is not kept
    if (message.type === 'sendPrompt') { this.rememberInput(message.text); }
    await this.handle(message);
  }

  /** Read what the person typed in earlier runs, and put what was typed meanwhile in front of it. */
  private async readInputHistory(): Promise<void> {
    const store = this.host.inputHistory;
    if (!store) { return; }
    let stored: string[] = [];
    try {
      const loaded = await store.load();
      stored = Array.isArray(loaded) ? loaded.filter((e): e is string => typeof e === 'string') : [];
    } catch (e) {
      this.host.log.logError('ChatController: the stored input history could not be read; it begins empty', e);
      return;
    }
    const now = this.view.inputHistory;
    const merged = [...now, ...stored.filter(e => !now.includes(e))].slice(0, INPUT_HISTORY_LIMIT);
    // what was typed meanwhile is saved, with this, by the sends that wait for this read
    if (merged.length !== now.length) { this.post({ type: 'inputHistory', entries: merged }); }
  }

  /** Put what the person sent at the front of their history (once: sent again, it moves there), and keep it once the stored part is read. */
  private rememberInput(text: string): void {
    const entry = text.trim();
    if (!entry) { return; }
    const entries = [entry, ...this.view.inputHistory.filter(e => e !== entry)].slice(0, INPUT_HISTORY_LIMIT);
    this.post({ type: 'inputHistory', entries });
    const store = this.host.inputHistory;
    if (store) { void this.historyRead.then(() => { store.save(this.view.inputHistory); }); }
  }

  /** Fold the message into what the page shows, and tell the page. */
  private post(message: ViewMessage): void {
    this.view = reduce(this.view, message);
    try {
      this.port?.post(message);
    } catch (e) {
      // a page that cannot be reached must not fail the conversation it is only watching
      this.host.log.logError(`ChatController: the page could not be told ${message.type}`, e);
    }
    this.tellPanels(message);
    this.reportTurn();
  }

  /**
   * Hear when a turn starts (true) and ends (false), as the chat's own state says (ledger 28i-C13-6): a host that keys its editor on it
   * (Escape, the cancel button) subscribes once at its root, whatever page is seated or none, and never folds the messages to find out.
   */
  onTurnChanged(listener: (inProgress: boolean) => void): Disposable {
    this.turnListeners.add(listener);
    return { dispose: () => { this.turnListeners.delete(listener); } };
  }

  /** Tell the host when the turn has started or ended since it was last told. */
  private reportTurn(): void {
    if (this.view.processing === this.reportedTurn) { return; }
    this.reportedTurn = this.view.processing;
    for (const listener of [...this.turnListeners]) {
      try {
        listener(this.reportedTurn);
      } catch (e) {
        this.host.log.logError('ChatController: the host could not be told the turn changed', e);
      }
    }
  }

  private handleSessionUpdate(update: SessionNotification): void {
    // The engine's role pick arrives as a session_info_update whose _meta carries the news; the page is told it, and it is not passed on.
    const choice = (update.update as { _meta?: Record<string, unknown> })._meta?.[SEAT_CHOICE_META] as { seat?: unknown; brain?: unknown; model?: unknown; applies?: unknown } | undefined;
    if (update.update.sessionUpdate === 'session_info_update' && typeof choice?.seat === 'string' && typeof choice.brain === 'string' && typeof choice.model === 'string') {
      if (update.sessionId !== this.sessions.getActiveSessionId()) { return; }
      this.post({ type: 'seatChoice', seat: choice.seat, brain: choice.brain, model: choice.model, applies: typeof choice.applies === 'string' ? choice.applies : 'applies from the next hire of this seat' });
      return;
    }
    // What the agent says about a session (commands, options, title) is written down by the sessions
    // themselves; this only passes the update on, and only for the one session the page shows.
    if (update.sessionId === this.sessions.getSideSessionId()) { this.post({ type: 'sideUpdate', update: update.update }); return; }
    if (update.sessionId === this.sessions.getSideSessionId('consult')) { this.hearConsultant(update.update); return; }
    if (update.sessionId !== this.sessions.getActiveSessionId()) { return; }
    const message: ViewMessage = { type: 'sessionUpdate', update: update.update, sessionId: update.sessionId };
    if (this.replay) { this.replay.push(message); } else { this.post(message); }
  }

  /**
   * The replay of a loaded session is folded in one pass, and the page is given the result as one snapshot:
   * a long history costs what its length costs, not its square, and the page does not fold it again.
   */
  private endReplay(sent?: readonly number[]): void {
    const replay = this.replay;
    this.replay = null;
    if (!replay) { return; }
    this.view = reduceAll(this.view, replay);
    if (sent) { this.view = withPicturesNotKept(this.view, sent); }
    try {
      this.port?.post({ type: 'snapshot', state: this.view });
      this.tellPanels({ type: 'snapshot', state: this.view });
    } catch (e) {
      this.host.log.logError('ChatController: the page could not be told the replayed session', e);
    }
    this.reportTurn();
  }

  /** A prompt typed while a turn runs waits behind it; otherwise it is sent, and then whatever waited is. */
  private async sendOrQueue(text: string, paths: string[]): Promise<void> {
    if (this.view.processing) {
      const id = ++this.waitingNumbers;
      this.pending.push({ id, text, paths });
      this.post({ type: 'promptQueued', id, text, files: paths.map(baseName) });
      return;
    }
    await this.runPrompt(text, paths);
    await this.sendQueued();
  }

  /** Send the prompts that waited, one turn after another, until none is left or a turn is running. */
  private async sendQueued(): Promise<void> {
    while (this.pending.length > 0 && !this.view.processing) {
      const next = this.pending[0];
      this.sending = next;
      try { await this.runPrompt(next.text, next.paths); } finally { this.sending = null; }
      // it leaves the list by what it is, not by its place: the list may have been emptied, or a prompt taken out, while it ran
      this.pending = this.pending.filter(waiting => waiting !== next);
    }
  }

  /**
   * Take one waiting prompt out before it is sent (28i R1.1 D25): it leaves the list, the page is told, and the agent never gets it. A
   * number that names no waiting prompt changes nothing, and neither does the number of the prompt that is being sent, which the page
   * no longer shows as waiting: taking that one out of the list would not stop it and would lose its place to the next.
   */
  private dropWaiting(id: number): void {
    const waiting = this.pending.find(prompt => prompt.id === id);
    if (!waiting || waiting === this.sending) { return; }
    this.pending = this.pending.filter(prompt => prompt !== waiting);
    this.post({ type: 'promptDropped', id });
  }

  private async runPrompt(text: string, paths: string[] = []): Promise<void> {
    const sessionId = this.sessions.getActiveSessionId();
    if (!sessionId) {
      this.post({ type: 'error', message: 'No active session. Create a session first.' });
      return;
    }
    // the sent message shows the pictures it carries (28h D57 (b)); they are let go of below, once the prompt has them
    const images = paths.flatMap(path => { const image = this.images.get(path); return image ? [dataUrl(image)] : []; });
    this.rememberPictures(sessionId, this.view.entries.filter(e => e.kind === 'user').length, paths.filter(p => this.images.has(p)).length);
    this.post({ type: 'userPrompt', text, files: paths.map(baseName), ...(images.length > 0 ? { images } : {}) });
    this.post({ type: 'promptStart' });
    this.flow.typedIn();
    try {
      const answer = await this.sessions.sendPrompt(sessionId, text, paths.filter(p => !this.images.has(p)), this.takeImages(paths));
      this.post({ type: 'promptEnd', stopReason: answer.stopReason, usage: (answer as { usage?: unknown }).usage as never });
    } catch (e) {
      const reason = (e as Error).message || 'Prompt failed';
      this.host.log.logError('Prompt failed', e);
      this.post({ type: 'error', message: reason });
      this.post({ type: 'promptEnd', stopReason: 'error' });
    }
  }

  private dropSides(): void {
    this.dropSide();
    this.dropSide('consult');
  }

  /** Forget a side session, and tell the page when it shows its thread, so the page never keeps a thread the core has let go of. */
  private dropSide(thread?: 'consult'): void {
    this.sessions.closeSide(thread);
    if ((thread ? this.view.consult : this.view.side) !== null) { this.post({ type: 'sideClosed', ...(thread ? { thread } : {}) }); }
  }

  /**
   * Keep how many pictures this message carries, at its place among the session's user messages (`messagesBefore` of them are held
   * already; earlier places keep what was kept). A prompt with no picture keeps nothing.
   */
  private rememberPictures(sessionId: string, messagesBefore: number, pictures: number): void {
    const store = this.host.sentPictures;
    if (!store || pictures === 0) { return; }
    const held = store.load(sessionId);
    store.save(sessionId, Array.from({ length: messagesBefore + 1 }, (_, i) => (i === messagesBefore ? pictures : (held[i] ?? 0))));
  }

  /**
   * The counts a loaded session's replay is checked against: kept only on the cursor brain, which does not keep pictures; for any
   * other agent, or a session the store knows nothing about, nothing is checked (undefined).
   */
  private picturesToNote(sessionId: string): readonly number[] | undefined {
    const store = this.host.sentPictures;
    if (!store) { return undefined; }
    const session = this.sessions.getActiveSession();
    if (session?.sessionId !== sessionId || !agentOf(session)?.startsWith('cursor')) { return undefined; }
    const sent = store.load(sessionId);
    return sent.length > 0 ? sent : undefined;
  }

  /** The pictures of these attachments, which are let go of here because the prompt carries them from now on. */
  private takeImages(paths: string[]): PromptImage[] {
    const taken: PromptImage[] = [];
    for (const path of paths) {
      const image = this.images.get(path);
      if (image) { taken.push(image); this.images.delete(path); }
    }
    return taken;
  }

  /** What the consult's session says: who answers, and its words, which are also kept while a summary for the conversation is written. */
  private hearConsultant(update: SessionNotification['update']): void {
    const said = update as { sessionUpdate?: string; content?: { type?: string; text?: string }; _meta?: { 'jawata/consultAgent'?: { brain?: unknown; model?: unknown } } };
    const who = said._meta?.['jawata/consultAgent'];
    if (who) {
      this.post({ type: 'consultAgent', brain: String(who.brain ?? ''), model: String(who.model ?? '') });
      return;
    }
    if (this.summary !== null && said.sessionUpdate === 'agent_message_chunk' && said.content?.type === 'text') { this.summary += said.content.text ?? ''; }
    this.post({ type: 'sideUpdate', thread: 'consult', update });
  }

  /**
   * A consult (28h-bugfixes 1a M7): the first message has the conversation's agent write the consultant's prompt, which the consultant is
   * then sent; a later one goes to the consultant as it is. Nothing of it enters the conversation.
   */
  private async askConsult(text: string): Promise<void> {
    const body = text.trim();
    if (!body || this.view.consult?.processing) { return; }
    const first = !this.sessions.getSideSessionId('consult');
    this.post({ type: 'sideAsked', thread: 'consult', text: first ? `/consult ${body}` : body });
    try {
      let asked = body;
      if (first) {
        asked = await this.sessions.consultBrief(body);
        // closed while the prompt was being written: nothing is opened for it
        if (!this.view.consult) { return; }
        this.post({ type: 'sideAsked', thread: 'consult', text: `The prompt written for the consultant:\n${asked}` });
      }
      const answer = await this.sessions.askSide(asked, 'consult');
      this.post({ type: 'sideEnd', thread: 'consult', stopReason: answer.stopReason });
    } catch (e) {
      this.host.log.logError('Consult failed', e);
      this.post({ type: 'sideError', thread: 'consult', message: (e as Error).message || 'The consult failed' });
    }
  }

  /** The consultant sums up its findings and the discussion, and that summary is sent to the conversation, once. */
  private async sendBack(): Promise<void> {
    if (!this.sessions.getSideSessionId('consult') || this.view.consult?.processing) { return; }
    this.post({ type: 'sideAsked', thread: 'consult', text: 'Send back: a summary for the conversation' });
    this.summary = '';
    let summary = '';
    try {
      const answer = await this.sessions.askSide('Summarize for main: your findings, and what our discussion settled and left open. Answer with the summary alone.', 'consult');
      this.post({ type: 'sideEnd', thread: 'consult', stopReason: answer.stopReason });
      summary = answer.stopReason === 'end_turn' ? (this.summary ?? '').trim() : '';
      if (!summary) { this.post({ type: 'sideError', thread: 'consult', message: 'No summary was written, so nothing was sent back.' }); }
    } catch (e) {
      this.host.log.logError('Send back failed', e);
      this.post({ type: 'sideError', thread: 'consult', message: `Nothing was sent back: ${(e as Error).message}` });
    } finally {
      this.summary = null;
    }
    if (summary) { await this.sendOrQueue(`The consultant's findings and what we discussed, sent back from the consult panel:\n\n${summary}`, []); }
  }

  /** A side question goes to the side session and is answered in the side thread; the main thread, its turn and its queue are not touched. */
  private async askSide(text: string): Promise<void> {
    const body = text.trim();
    if (!body || this.view.side?.processing) { return; }
    this.post({ type: 'sideAsked', text: body });
    try {
      const answer = await this.sessions.askSide(body);
      this.post({ type: 'sideEnd', stopReason: answer.stopReason });
    } catch (e) {
      this.host.log.logError('Side question failed', e);
      this.post({ type: 'sideError', message: (e as Error).message || 'The side question failed' });
    }
  }

  /**
   * Cancel the turn of the active session. Declared deviation (4; pinned by test/deviations.test.mjs): it acts on the
   * active session only, never on a session a request names, and with no active session it sends nothing to the agent.
   */
  private async cancelTurn(): Promise<void> {
    const sessionId = this.sessions.getActiveSessionId();
    if (!sessionId) { return; }
    this.withdrawProposals(); // the agent is owed the answer "cancelled" to what it still waits on
    await this.sessions.cancelTurn(sessionId).catch(e => this.host.log.logError('Cancel failed', e));
  }

  /** Run a change to the active session; if the agent refuses it, the person is told and the log has it. */
  private async changeActive(what: string, change: (sessionId: string) => Promise<void>): Promise<void> {
    const sessionId = this.sessions.getActiveSessionId();
    if (!sessionId) { return; }
    try {
      await change(sessionId);
    } catch (e) {
      this.host.log.logError(`Failed to ${what}`, e);
      this.post({ type: 'error', message: `Failed to ${what}: ${(e as Error).message}` });
    }
  }

  /**
   * The agent asks for a decision. A proposal (a request that carries a diff) is put to the person in the chat, with the choices the
   * agent offered, and waits for the answer. A request with no diff is put to the person too, with only its allow-once and reject-once
   * choices; the chat decides nothing from a setting (the engine owns the ask-before-tool setting, FX-C4). It never answers with an
   * allow-always choice.
   *
   * Declared deviations (28i-C14-9; pinned by test/deviations.test.mjs):
   * (1) A proposal is put to the active chat whichever session the request names: request.sessionId is not read.
   * (2) With no page attached, a proposal waits unanswered until a page is seated and is shown it, or until the turn
   *     is cancelled or the chat cleared, which answers it 'cancelled'.
   */
  private askPermission(request: RequestPermissionRequest): Promise<RequestPermissionResponse> {
    const diffs = (request.toolCall?.content ?? []).flatMap(c => (c.type === 'diff' ? [{ path: c.path, oldText: c.oldText, newText: c.newText }] : []));
    const title = permissionTitle(request);
    if (diffs.length === 0) {
      const allowing = request.options.find(o => o.kind === 'allow_once');
      if (!allowing) {
        this.host.log.log(`permission: ${title} is not a proposal; it offers no choice that allows once, so it is cancelled`);
        return Promise.resolve({ outcome: { outcome: 'cancelled' } });
      }
      this.host.log.log(`permission: ${title} is not a proposal; it is put to the person in the chat`);
      const choices = request.options.filter(o => o.kind === 'allow_once' || o.kind === 'reject_once');
      return this.putToPerson(request, title, [], choices);
    }
    return this.putToPerson(request, request.toolCall?.title ?? 'A proposed change', diffs, request.options);
  }

  /** Post a request to the page with the choices given and wait for the person's answer, which {@link answerPermission} or the cancel delivers. */
  private putToPerson(
    request: RequestPermissionRequest, title: string, diffs: { path: string; oldText?: string | null; newText: string }[],
    choices: RequestPermissionRequest['options'],
  ): Promise<RequestPermissionResponse> {
    const requestId = `proposal-${++this.proposals}`;
    const marker = ((request as { _meta?: Record<string, unknown> | null })._meta?.[PROPOSAL_META]) as { planId?: unknown; seat?: unknown } | undefined;
    const seat = typeof marker?.planId === 'string' && typeof marker?.seat === 'string' ? marker.seat : undefined;
    return new Promise(resolve => {
      this.unanswered.set(requestId, { resolve, optionIds: choices.map(o => o.optionId) });
      this.post({
        type: 'permissionRequest', requestId, ...(seat === undefined ? {} : { seat }), title, diffs,
        options: choices.map(o => ({ optionId: o.optionId, name: o.name, kind: o.kind })),
      });
      this.port?.reveal?.();
    });
  }

  /** The person's answer to a proposal; one that names no proposal waiting, or a choice the agent did not offer, is ignored and logged. */
  private answerPermission(requestId: string, optionId: string): void {
    const waiting = this.unanswered.get(requestId);
    if (!waiting || !waiting.optionIds.includes(optionId)) {
      this.host.log.log(`ChatController: an answer to ${requestId} (${optionId}) names nothing that waits`);
      return;
    }
    this.unanswered.delete(requestId);
    waiting.resolve({ outcome: { outcome: 'selected', optionId } });
    this.post({ type: 'permissionResolved', requestId });
  }

  /** Answer every proposal still waiting as cancelled and take it off the page: the turn, the chat or the session it belonged to is over. */
  private withdrawProposals(): void {
    for (const [requestId, waiting] of [...this.unanswered]) {
      this.unanswered.delete(requestId);
      waiting.resolve({ outcome: { outcome: 'cancelled' } });
      this.post({ type: 'permissionResolved', requestId });
    }
  }

  /**
   * Give the page in use the state again, as on its ready: for a page that said ready when it loaded and is seated again when the host
   * shows it (a hidden view keeps its page). The host asks for this instead of sending a ready of its own, so it never speaks for a
   * page and its contract number (ledger 28i-C13-8, folded at C12).
   */
  async catchUp(): Promise<void> {
    if (!this.port || this.portRefused) { return; }
    this.sendCurrentState();
    this.port.post({ type: 'snapshot', state: this.snapshot() });
    this.portReady = true;
    // a request to show the sessions that waited for a page is answered, as a ready answers it
    if (this.historyWanted) { this.historyWanted = false; await this.listSessions(undefined, true); }
  }

  /** For a command that opens the sessions without the button: the list is asked for and the page is told to show it. */
  showHistory(): Promise<void> {
    if (this.portReady) { return this.listSessions(undefined, true); }
    this.historyWanted = true; // the page is not there yet, or has not said ready: it is shown when it does
    return Promise.resolve();
  }

  /** Whether a page a person opened has the chat now (a port that is not a page, a test's, does not count). */
  get hasPage(): boolean {
    return this.port !== undefined && this.portIsPage;
  }

  /**
   * Ask the agent which sessions it has and tell the page; the chat keeps no list of its own. This window's workspace comes first: the
   * agent's list is asked with the workspace as its filter until that is exhausted, then without a filter, leaving out what was shown.
   */
  private async listSessions(cursor?: string, show = false): Promise<void> {
    try {
      const page = await this.orderedPage(readPosition(cursor));
      this.post({
        type: 'sessionList', append: cursor !== undefined, nextCursor: page.next ? JSON.stringify(page.next) : null,
        sessions: page.sessions.map(s => ({ sessionId: s.sessionId, title: s.title, updatedAt: s.updatedAt, client: metaOf(s, 'jawata/client'), clientName: metaOf(s, 'jawata/clientName'), own: page.own })),
        ...(show ? { show: true } : {}),
      });
    } catch (e) {
      this.host.log.logError('Failed to list the sessions', e);
      this.post({ type: 'error', message: `Could not list the sessions: ${(e as Error).message}` });
    }
  }

  /**
   * The next sessions in order: the agent's pages in the phase the position is in, leaving out sessions already shown. A phase that
   * gives nothing new moves on within the same call, so a page is never empty while more is to come.
   */
  private async orderedPage(start: ListPosition): Promise<{ sessions: ListedSession[]; next: ListPosition | null; own: boolean }> {
    const workspace = this.host.settings.workspaceCwd();
    let at = start;
    for (;;) {
      const current = at;
      const own = current.phase === 'own';
      const answer = await this.sessions.listSessions(AGENT_KEY, {
        ...(own ? { cwd: workspace } : {}),
        ...(current.agentCursor ? { cursor: current.agentCursor } : {}),
      });
      const fresh = answer.sessions.filter(s => !current.shown.includes(s.sessionId));
      const shown = [...current.shown, ...fresh.map(s => s.sessionId)];
      const next: ListPosition | null = answer.nextCursor ? { phase: current.phase, agentCursor: answer.nextCursor, shown }
        : own ? { phase: 'rest', shown }
        : null;
      if (fresh.length > 0 || next === null) { return { sessions: fresh, next, own }; }
      at = next;
    }
  }

  /**
   * Ask the agent for a hired agent's transcript and tell the page; if it cannot be had, that agent's row is told (a turn of role 'missing'), not the person in the chat.
   * Declared deviation (4; pinned by test/deviations.test.mjs): it reads the active session's transcript only, and with no active session it sends nothing to the agent.
   * Deviation (3), addressed: a transcript that cannot be had is told on the agent's row, so the pane does not stay at Loading.
   */
  private async openTranscript(planId: string): Promise<void> {
    const sessionId = this.sessions.getActiveSessionId();
    if (!sessionId) { return; }
    try {
      this.post({ type: 'hireTranscript', planId, turns: await this.sessions.hireTranscript(sessionId, planId) });
    } catch (e) {
      this.host.log.logError('Failed to read a transcript', e);
      this.post({ type: 'hireTranscript', planId, turns: [{ role: 'missing', text: (e as Error).message }] });
    }
  }

  /** Forget the older page the chat could ask for: a load or a clear begins a conversation that has none yet. */
  private forgetOlder(): void {
    this.olderCursor = null;
    this.olderOpen = false;
    this.earlierCount = 0;
  }

  /**
   * After a load that ended ok: tell the page how many turns are older (0 when the agent sent no replay meta), keep the cursor of the older
   * page, and, when there is a replay meta, read the runs of the hires and tell the page them.
   */
  private async afterLoad(sessionId: string): Promise<void> {
    const replay = this.sessions.replayOf(sessionId);
    this.olderCursor = replay?.earlier && replay.cursor !== undefined ? replay.cursor : null;
    this.earlierCount = replay?.earlier ? replay.first - 1 : 0;
    this.post({ type: 'earlierTurns', count: this.earlierCount });
    if (!replay) { return; }
    try {
      this.post({ type: 'sessionRuns', runs: await this.sessions.sessionRuns(sessionId) });
    } catch (e) {
      this.host.log.logError('Failed to read the runs of a conversation', e);
    }
  }

  /**
   * Ask the agent for the older page from the cursor the chat keeps. Nothing happens when there is no cursor or an ask is open. The page is
   * told the ask is on its way, then its updates and the count still older; a failed ask tells an empty page, so the ask is closed.
   */
  private async askOlder(): Promise<void> {
    const sessionId = this.sessions.getActiveSessionId();
    const cursor = this.olderCursor;
    if (!sessionId || cursor === null || this.olderOpen) { return; }
    this.olderOpen = true;
    this.post({ type: 'olderAsking' });
    try {
      const page = await this.sessions.olderTurns(sessionId, cursor);
      this.olderCursor = page.earlier && page.cursor !== undefined ? page.cursor : null;
      this.earlierCount = page.earlier ? page.first - 1 : 0;
      this.post({ type: 'olderPage', updates: page.entries, earlierTurns: this.earlierCount });
    } catch (e) {
      this.host.log.logError('Failed to read an older page of a conversation', e);
      this.post({ type: 'olderPage', updates: [], earlierTurns: this.earlierCount });
    } finally {
      this.olderOpen = false;
    }
  }

  private async setMode(modeId: string): Promise<void> {
    if (modeId) { await this.changeActive('set the mode', id => this.sessions.setMode(id, modeId)); }
  }

  private async setModel(modelId: string): Promise<void> {
    if (modelId) { await this.changeActive('set the model', id => this.sessions.setModel(id, modelId)); }
  }

  /**
   * A change to one of the session's options (ACP "session config options"). The agent answers with all
   * of them, which are passed on so that a cascade shows (a model change may change the thought levels).
   * If it refuses, the person is told and the options as they are are passed on, so the page takes back
   * its optimistic change.
   */
  private async setConfigOption(configId: string, value: string): Promise<void> {
    const sessionId = this.sessions.getActiveSessionId();
    if (!sessionId || !configId) { return; }
    try {
      this.post({ type: 'configOptionsUpdate', configOptions: await this.sessions.setConfigOption(sessionId, configId, value) });
      if (configId === PRINCIPAL_BRAIN_OPTION) { this.flow.agentPicked(sessionId, value); }
      if (configId === MODE_OPTION) { this.flow.modePicked(value); }
    } catch (e) {
      this.host.log.logError('Failed to set config option', e);
      this.post({ type: 'error', message: `Failed to set ${configId}: ${(e as Error).message}` });
      this.post({ type: 'configOptionsUpdate', configOptions: this.sessions.getSession(sessionId)?.configOptions ?? null });
    }
  }

  private sendCurrentState(): void {
    const activeId = this.sessions.getActiveSessionId();
    const held = activeId ? this.sessions.getSession(activeId) : undefined;
    const session = held && pickShown(held);
    this.post({ type: 'state', contractVersion: VIEW_CONTRACT_VERSION, activeSessionId: activeId, session: session ?? null });
  }
}

/** How many of the person's sent messages are kept for the input's arrows. */
const INPUT_HISTORY_LIMIT = 100;

/** The facts about a session that the page is shown. */
function pickShown({ sessionId, agentDisplayName, title, cwd, modes, models, configOptions, availableCommands }: SessionInfo) {
  return { sessionId, agentName: agentDisplayName, title, cwd, modes, models, configOptions, availableCommands };
}

/** The last part of a path, whichever separator it uses. */
/** A picture as the page draws it: a data URL of its type and bytes. */
const dataUrl = (image: PromptImage): string => `data:${image.mimeType};base64,${image.data}`;

/** The name a file goes by in the thread; a pasted picture's path is only a key, so its own name is what is shown. */
const baseName = (path: string): string => path.replace(/^pasted:\d+:/, '').split(/[\\/]/).pop() || path;

/** A text the agent puts in a listed session's `_meta` (the client it was had in, and that client's name); undefined when it names none. */
function metaOf(session: { _meta?: { [key: string]: unknown } | null }, key: string): string | undefined {
  const named = session._meta?.[key];
  return typeof named === 'string' && named !== '' ? named : undefined;
}
