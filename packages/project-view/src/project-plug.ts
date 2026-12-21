// The project plug: the project page's port (ProjectSource) answered over the window's one connection to the engine.
// Host-free: no vscode import; only type imports from the project page's package, erased at run time.
import type { ProjectSource } from './ProjectSource.js';
import type { CommandResult, PersonCommand, PlansFolderAnswer, ProjectSnapshot } from './types.js';

const SNAPSHOT_METHOD = '_jawata/project/snapshot';
const COMMAND_METHOD = '_jawata/project/command';
const NEWS_KEY = 'jawata/project';
const DEFAULT_WAIT_MS = 30000;
const DEFAULT_POLL_MS = 200;
const NOT_CONNECTED = 'The chat is not connected to the engine yet.';
const NO_SESSION = 'No chat session is open.';

/** The part of an SDK session notification the plug reads. */
interface SessionNotificationLike {
  update: { sessionUpdate: string; _meta?: Record<string, unknown> | null; [key: string]: unknown };
}

/** What the plug needs from its host: the connection, the session it runs in, the news, and the host's own two calls. */
export interface ProjectPlugDeps {
  request<R = unknown>(method: string, params?: unknown): Promise<R>;
  isConnected(): boolean;
  activeSessionId(): string | null;
  onSessionUpdate(listener: (notification: SessionNotificationLike) => void): { dispose(): void };
  open(path: string): void;
  waitMs?: number;
  pollMs?: number;
  /** The host's folder chooser, when it has one; without it the source offers no choosePlansFolder. */
  choosePlansFolder?(): Promise<PlansFolderAnswer | null>;
  /** The host's file chooser, when it has one; without it the source offers no chooseFile. */
  chooseFile?(title: string): Promise<string | null>;
}

/** The run command: the one command the plug adds the active session's id to. */
type PlugCommand = PersonCommand | { name: 'run' };

interface EngineAnswer { ok: boolean; refused?: string; said?: string; sprintsLeftBehind?: number }

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/** True for the engine's news: a session info update whose own _meta says the project record changed. */
function isNews(n: SessionNotificationLike): boolean {
  if (n.update?.sessionUpdate !== 'session_info_update') { return false; }
  const project = n.update._meta?.[NEWS_KEY] as { changed?: unknown } | undefined;
  return project?.changed === true;
}

/** Builds the project page's port over the host's deps. */
export function createProjectSource(deps: ProjectPlugDeps): ProjectSource {
  const waitMs = deps.waitMs ?? DEFAULT_WAIT_MS;
  const pollMs = deps.pollMs ?? DEFAULT_POLL_MS;
  const listeners = new Set<() => void>();
  const answerListeners = new Set<(answer: PlansFolderAnswer) => void>();
  let subscription: { dispose(): void } | null = null;

  /** Waits, checking every pollMs, until the chat is connected; rejects when waitMs has passed. */
  async function untilConnected(): Promise<void> {
    const deadline = Date.now() + waitMs;
    while (!deps.isConnected()) {
      if (Date.now() >= deadline) { throw new Error(NOT_CONNECTED); }
      await sleep(pollMs);
    }
  }

  function commandParams(command: PlugCommand): { name: string; sessionId?: string; arguments?: unknown } | null {
    if (command.name === 'run') {
      const sessionId = deps.activeSessionId();
      return sessionId === null ? null : { name: 'run', sessionId };
    }
    if (command.name === 'retry_push') { return { name: 'retry_push' }; }
    return { name: command.name, arguments: command.arguments };
  }

  const source: ProjectSource = {
    async snapshot(): Promise<ProjectSnapshot> {
      await untilConnected();
      return deps.request<ProjectSnapshot>(SNAPSHOT_METHOD);
    },

    onChanged(listener: () => void): () => void {
      listeners.add(listener);
      if (!subscription) {
        subscription = deps.onSessionUpdate(notification => {
          if (!isNews(notification)) { return; }
          for (const heard of [...listeners]) { heard(); }
        });
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && subscription) {
          subscription.dispose();
          subscription = null;
        }
      };
    },

    changed(): void {
      for (const heard of [...listeners]) { heard(); }
    },

    async command(command: PlugCommand): Promise<CommandResult> {
      const params = commandParams(command);
      if (params === null) { return { ok: false, refused: NO_SESSION }; }
      try {
        const answer = await deps.request<EngineAnswer>(COMMAND_METHOD, params);
        if (!answer.ok) { return { ok: false, refused: answer.refused ?? '' }; }
        const passed: CommandResult = { ok: true };
        if (answer.said !== undefined) { passed.said = answer.said; }
        if (answer.sprintsLeftBehind !== undefined) { passed.sprintsLeftBehind = answer.sprintsLeftBehind; }
        return passed;
      } catch (e) {
        return { ok: false, refused: messageOf(e) };
      }
    },

    open(path: string): void { deps.open(path); },

    onPlansFolderAnswer(listener: (answer: PlansFolderAnswer) => void): () => void {
      answerListeners.add(listener);
      return () => { answerListeners.delete(listener); };
    },

    plansFolderAnswered(answer: PlansFolderAnswer): void {
      for (const heard of [...answerListeners]) { heard(answer); }
    },
  };
  if (deps.choosePlansFolder) { source.choosePlansFolder = () => deps.choosePlansFolder!(); }
  if (deps.chooseFile) { source.chooseFile = title => deps.chooseFile!(title); }
  return source;
}
