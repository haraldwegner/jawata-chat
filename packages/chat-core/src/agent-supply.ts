import type { AgentCapabilities } from '@agentclientprotocol/sdk';
import { OPEN_LIMIT_MS, withinLimit } from './open-limit.js';
import type { AgentLink } from './agent-link.js';
import type { ConnectionInfo, ConnectionManager } from './connection-manager.js';
import type { AgentClosed, AgentFailed, HostPorts } from './ports.js';
import type { AgentCapabilitySummary } from './session-types.js';
import type { Disposable } from './view.js';

/** An agent that is running and initialized: its process, and the link to it. */
export interface LiveAgent {
  agentId: string;
  name: string;
  connection: ConnectionInfo;
}

type Needs = Pick<HostPorts, 'agents' | 'settings' | 'log'>;

function summarize(capabilities: AgentCapabilities | undefined | null): AgentCapabilitySummary {
  const c = capabilities as { loadSession?: boolean; sessionCapabilities?: { list?: unknown; resume?: unknown } } | null | undefined;
  return {
    list: Boolean(c?.sessionCapabilities?.list),
    load: Boolean(c?.loadSession),
    resume: Boolean(c?.sessionCapabilities?.resume),
  };
}

/**
 * Where the chat gets a running agent from, and the register of the agents it started. Asking for an
 * agent by name returns the one already running and initialized, or starts it, opens the link and
 * initializes it. It hears when a process ends and forgets the agent and its link; what an agent turned
 * out to be able to do is remembered by name.
 */
export class AgentSupply {
  private readonly live = new Map<string, LiveAgent>();
  private readonly learned = new Map<string, AgentCapabilitySummary>();
  private readonly endedListeners = new Set<(event: { agentId: string; code: number | null }) => void>();
  private readonly failedListeners = new Set<(event: { agentId: string; error: Error }) => void>();

  private readonly hearing: Disposable[];

  /** The starts under way, by name: whoever asks while one is young waits for it instead of starting a second program. */
  private readonly starting = new Map<string, { since: number; agent: Promise<LiveAgent> }>();
  /** How long a start under way is shared; one older than this is taken to hang, and the next ask makes another. */
  shareStartMs = 30_000;

  constructor(private readonly host: Needs, private readonly links: ConnectionManager) {
    this.hearing = [host.agents.onClosed(this.closed), host.agents.onError(this.failed)];
  }

  /** How long an agent has to answer its start (28h-bugfixes 1a M8); the sessions set it to their own limit. */
  limitMs: () => number = () => OPEN_LIMIT_MS;

  /** The agent by this name, running; started when it was not. */
  async obtain(name: string): Promise<LiveAgent> {
    const running = this.running(name);
    if (running) { return running; }

    const under = this.starting.get(name);
    if (under && Date.now() - under.since < this.shareStartMs) { return under.agent; }
    const start = { since: Date.now(), agent: this.startAgent(name) };
    this.starting.set(name, start);
    try {
      return await start.agent;
    } finally {
      if (this.starting.get(name) === start) { this.starting.delete(name); }
    }
  }

  private async startAgent(name: string): Promise<LiveAgent> {
    const config = this.host.settings.agents()[name];
    if (!config) { throw new Error(`Unknown agent: ${name}.`); }

    await this.host.agents.ready?.();
    const handle = this.host.agents.spawnAgent(name, config, this.host.settings.workspaceCwd());
    let connection: ConnectionInfo;
    try {
      connection = await withinLimit(this.links.connect(handle.id, handle.stream), this.limitMs());
    } catch (e) {
      this.host.agents.killAgent(handle.id);
      throw e;
    }
    this.learned.set(name, summarize(connection.initResponse.agentCapabilities));
    const started: LiveAgent = { agentId: handle.id, name, connection };
    this.live.set(handle.id, started);
    return started;
  }

  /** The agent by this name if it is running with a link; nothing is started. */
  running(name: string): LiveAgent | undefined {
    return [...this.live.values()].find(a => a.name === name);
  }

  /** The link to the agent process of this id, if it is running. */
  linkOf(agentId: string): AgentLink | undefined {
    return this.live.get(agentId)?.connection.connection;
  }

  /** What the agent by this name can do with sessions, once it has been obtained. */
  capabilitiesOf(name: string): AgentCapabilitySummary | undefined {
    return this.learned.get(name);
  }

  /** An agent process ended; the register has forgotten it by the time this is told. */
  onEnded(listener: (event: { agentId: string; code: number | null }) => void): Disposable {
    this.endedListeners.add(listener);
    return { dispose: () => { this.endedListeners.delete(listener); } };
  }

  /** An agent process reported an error. */
  onFailed(listener: (event: { agentId: string; error: Error }) => void): Disposable {
    this.failedListeners.add(listener);
    return { dispose: () => { this.failedListeners.delete(listener); } };
  }

  /** End the agent's process and let go of its link. */
  stop(agentId: string): void {
    this.forget(agentId);
    this.host.agents.killAgent(agentId);
  }

  /** End every agent this supply started. The links are the root's, which disposes them; each ended agent's link is let go of here. */
  private stopAll(): void {
    for (const id of [...this.live.keys()]) { this.stop(id); }
  }

  /** Let go of the host and the listeners, and end the agents. */
  dispose(): void {
    this.hearing.forEach(h => h.dispose());
    this.stopAll();
    this.endedListeners.clear();
    this.failedListeners.clear();
  }

  private forget(agentId: string): void {
    this.live.delete(agentId);
  }

  private readonly closed = (event: AgentClosed): void => {
    this.host.log.log(`Agent ${event.agentId} closed with code ${event.code}`);
    this.forget(event.agentId);
    for (const listener of [...this.endedListeners]) { listener(event); }
  };

  private readonly failed = (event: AgentFailed): void => {
    this.host.log.logError(`Agent ${event.agentId} error`, event.error);
    for (const listener of [...this.failedListeners]) { listener(event); }
  };
}
