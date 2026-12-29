import type {
  AvailableCommand,
  InitializeResponse,
  PromptResponse,
  SessionConfigOption,
  SessionModeState,
  SessionNotification,
} from '@agentclientprotocol/sdk';
import type { SessionModelState } from './view.js';
import type { EndedRow, TeamRow, TranscriptTurn } from './view-state.js';

/** What an agent can do with sessions, read from its `initialize` answer. */
export interface AgentCapabilitySummary {
  list: boolean;
  load: boolean;
  resume: boolean;
}

/** A session the chat holds with an agent, and what the agent has told it about the session so far. */
export interface SessionInfo {
  sessionId: string;
  /** What the agent said about the session, and may say again: the commands it offers, what the person can choose, its title. */
  availableCommands: AvailableCommand[];
  /** What the agent lets the person choose for this session (ACP session config options). `null`: it sent none. Where it sent these and also `modes` or `models`, these win. */
  configOptions: SessionConfigOption[] | null;
  models: SessionModelState | null;
  modes: SessionModeState | null;
  /** The latest title a `session_info_update` brought, if any. */
  title?: string;
  /** Which agent holds the session: the name the chat knows it by, the process, and the name to show. */
  agentName: string;
  agentId: string;
  agentDisplayName: string;
  initResponse: InitializeResponse;
  /** The folder the session works in, and when the chat opened it. */
  cwd: string;
  createdAt: string;
}

/** The replay an agent says a loaded conversation carries, in `_meta["jawata/replay"]`: how many of its turns there are and where the older ones begin. */
export interface ReplayMeta {
  /** How many turns the conversation has. */
  total: number;
  /** The absolute number of the first turn the replay holds (1 is the first turn of the conversation). */
  first: number;
  last: number;
  page: number;
  /** True when turns older than `first` exist. */
  earlier: boolean;
  /** The cursor of the older page; present only when `earlier` is true. */
  cursor?: string;
}

/** One page of older turns, as `_jawata/session/older` answers: its updates, oldest turn first, and what is still older. */
export interface OlderPage {
  entries: SessionNotification['update'][];
  /** The absolute number of the first turn of the page. */
  first: number;
  earlier: boolean;
  cursor?: string;
}

/** What `session_info_update` may change. */
interface SessionInfoUpdate {
  title?: string | null;
  updatedAt?: string | null;
}

/** What the session manager announces, by event name, with the arguments each event carries. */
export type SessionEvents = {
  'agent-connected': [agentName: string];
  'agent-disconnected': [agentName: string];
  'agent-error': [agentId: string, error: Error];
  /** An open was given up because the agent did not answer in time; why. */
  'open-timeout': [why: string];
  /** The person wrote to a conversation: what was said about an earlier open has been read. */
  'prompted': [];
  /** An agent of the session could not be loaded, and why; an empty why says it loads again. */
  'load-error': [sessionId: string, agent: string, why: string];
  /** A hire card the agent sent in an update (`_meta['jawata/hire']`), as it arrives; the notices it releases are the view's to decide (hire-notices). */
  'hire-card': [sessionId: string, card: import('./hire-notices.js').HireCard];
  'agent-closed': [agentId: string, code: number | null];
  'active-session-changed': [sessionId: string | null];
  'clear-chat': [];
  'mode-changed': [sessionId: string, modeId: string];
  'model-changed': [sessionId: string, modelId: string];
  'config-options-changed': [sessionId: string, options: SessionConfigOption[] | null];
  'available-commands-changed': [sessionId: string, commands: AvailableCommand[]];
  'session-info-changed': [sessionId: string, update: SessionInfoUpdate];
  /** The agent is starting and its session opening, from the first step to the last: the page shows loading and not "No agent is connected". */
  'agent-opening': [agentName: string];
  'agent-opened': [agentName: string, ok: boolean];
  'session-load-start': [sessionId: string, agentName: string];
  'session-load-end': [sessionId: string, agentName: string, ok: boolean];
};

/**
 * What the chat controller needs of the sessions, and nothing more: the active session to read, the
 * verbs of a conversation, and the events to listen for. A session it is given is a snapshot (and
 * typed read-only at the top), so it cannot write a fact about a session: a write at any depth
 * reaches only the copy.
 */
export interface ChatSessions {
  on<K extends keyof SessionEvents>(event: K, listener: (...args: SessionEvents[K]) => void): unknown;
  off<K extends keyof SessionEvents>(event: K, listener: (...args: SessionEvents[K]) => void): unknown;
  getActiveSessionId(): string | null;
  getActiveSession(): Readonly<SessionInfo> | undefined;
  getSession(sessionId: string): Readonly<SessionInfo> | undefined;
  sendPrompt(sessionId: string, text: string, files?: string[], images?: { mimeType: string; data: string }[]): Promise<PromptResponse>;
  cancelTurn(sessionId: string): Promise<void>;
  setMode(sessionId: string, modeId: string): Promise<void>;
  setModel(sessionId: string, modelId: string): Promise<void>;
  setConfigOption(sessionId: string, configId: string, value: string): Promise<SessionConfigOption[] | null>;
  /** The sessions the agent lists (`session/list`), a page at a time. */
  listSessions(agentName: string, page?: { cwd?: string; cursor?: string }): Promise<{ sessions: { sessionId: string; title?: string | null; updatedAt?: string | null; _meta?: { [key: string]: unknown } | null }[]; nextCursor?: string }>;
  /** Ask a side question: a prompt of a second session with the active session's agent, opened by the first one (CR3). */
  askSide(text: string, thread?: 'consult'): Promise<PromptResponse>;
  /** Have the active session's agent write the consultant's prompt for a topic. */
  consultBrief(topic: string): Promise<string>;
  /** The side session's id; null when none is open. What it says is not the active session's. */
  getSideSessionId(thread?: 'consult'): string | null;
  /** Forget the side session; the next side question opens a new one. */
  closeSide(thread?: 'consult'): void;
  /** The brains and models the agent offers (`_jawata/brains`). */
  listBrains(sessionId: string): Promise<{ brain: string; model: string }[]>;
  /** The engine's word candidates for the text before the caret (`_jawata/complete`); only texts are kept, and the phrase only when it is a non-empty text. */
  completeWords(sessionId: string, before: string, prefix?: string, context?: { user?: string; agent?: string }, flags?: { useList?: boolean; useModel?: boolean }): Promise<{ candidates: string[]; phrase?: string }>;
  /** Tells the engine which completions are on for this session: sends the two switch values on its link, with no other param. */
  sendCompleteFlags(sessionId: string, flags: { useList: boolean; useModel: boolean }): Promise<void>;
  /** The grey text of what the person is typing (`_jawata/complete` with `typed`, `requestId` and an optional `context`); only the right types are kept of the answer. */
  completePhrase(sessionId: string, request: { typed: string; requestId: number; context?: { user?: string; agent?: string }; stream?: boolean }, flags?: { useList?: boolean; useModel?: boolean }): Promise<{ requestId?: number; done?: boolean; phrase?: string }>;
  /** Replace one hire's brain and model (`_jawata/hire/brain`); the answer is the hire as the agent now describes it. */
  chooseBrain(sessionId: string, planId: string, brain: string, model: string): Promise<Record<string, unknown>>;
  /** Pick the agent and model of the consultant seat, which answers the consult from its next question (`_jawata/hire/brain` with `seat`). */
  chooseConsultBrain(sessionId: string, brain: string, model: string): Promise<Record<string, unknown>>;
  /** End one hired agent (`_jawata/hire/stop`). */
  stopHire(sessionId: string, planId: string): Promise<void>;
  /** Stop every agent of the session, what they started and the principal's running turn (`_jawata/hire/stopAll`); answers who was stopped, "the principal" first when it was. */
  stopAll(sessionId: string): Promise<string[]>;
  /** The hires the engine holds as running under the session (`_jawata/hire/team`, Phase 1b H5); an engine that has no such request answers none. */
  hireTeam(sessionId: string): Promise<{ running: TeamRow[]; ended: EndedRow[] }>;
  /** A hired agent's transcript (`_jawata/hire/transcript`). */
  hireTranscript(sessionId: string, planId: string): Promise<TranscriptTurn[]>;
  /** The replay the agent sent with a loaded conversation (`_meta["jawata/replay"]`); undefined when the agent sent none. */
  replayOf(sessionId: string): ReplayMeta | undefined;
  /** One older page of a loaded conversation (`_jawata/session/older`), from the cursor the replay gave; `size` is how many turns, when given. */
  olderTurns(sessionId: string, before: string, size?: number): Promise<OlderPage>;
  /** One row per hire of the conversation over its whole recording: the turn it ran in and its card as it ended (`_jawata/session/runs`). */
  sessionRuns(sessionId: string): Promise<{ turn: number; card: object }[]>;
}

/** What the conversation flow needs of the sessions: how one begins, ends and is opened, and the agent it is put on when reopened. */
export interface SessionLifecycle {
  /** Connect to the agent and open a session with it; the session open already is reused. */
  connectToAgent(agentName: string): Promise<SessionInfo>;
  /** End the session and open a fresh one with the same agent; the page is told to clear. */
  newConversation(): Promise<SessionInfo | null>;
  disconnectAgent(agentName: string): Promise<void>;
  /** Open a session the agent has: loaded, so its conversation is replayed, where the agent can; resumed, without it, where it can only do that. Refused when it can do neither. 'left': the person had opened something else by the time it was done, so it changed nothing they see. */
  open(agentName: string, sessionId: string): Promise<'loaded' | 'resumed' | 'left'>;
  getActiveSession(): Readonly<SessionInfo> | undefined;
  getActiveSessionId(): string | null;
  getActiveAgentName(): string | null;
  /**
   * Change one of the session's options; the answer is all of them as they now stand. `restoring` marks a set made to bring a reopened
   * conversation back onto its agent, so the agent does not store it as the person's default.
   */
  setConfigOption(sessionId: string, configId: string, value: string, restoring?: boolean): Promise<SessionConfigOption[] | null>;
}
