// The screens' client of the engine: each call is a JSON-RPC request posted to the engine, and its answer comes back on the engine's
// event stream for the same connection. The engine sends no screen events, so subscribe is refused.
import type { Json } from '@jawata/screens-port';
import type { OwnerClient } from './screensAdapter';
import { namedArgs } from './screensArgKeys.js';
import type { ScreensTransport, SseFrame } from './screensTransport';

/** What the engine client needs from its host: where the engine is, the way to talk to it, and the connection it answers on. */
export interface EngineClientDeps {
  /** Finds the engine's address and key; called once, on the first call. */
  locate(): Promise<{ url: string; key: string }>;
  /** The HTTP side, the real one or a stand-in. */
  transport: ScreensTransport;
  /** The connection id the engine keys its answers by. */
  connectionId: string;
}

/**
 * Makes the engine client: an owner of the port's engine calls.
 * @param deps the engine's address finder, the transport and the connection id
 * @returns the owner, with dispose closing its event stream
 */
export function createEngineClient(deps: EngineClientDeps): OwnerClient & { dispose(): void } {
  interface Pending {
    resolve(value: Json): void;
    reject(reason: Error): void;
  }
  const waiting = new Map<number, Pending>();
  let nextId = 0;
  let ended = false;
  let disposed = false;
  let handle: { close(): void } | undefined;

  // Locates the engine and opens the stream, once, on the first call; every call waits for this before it posts.
  let session: Promise<{ url: string; key: string }> | undefined;
  const startSession = async () => {
    const found = await deps.locate();
    const opened = await deps.transport.stream(
      `${found.url}/screens/events?conn=${deps.connectionId}`,
      { Authorization: `Bearer ${found.key}` },
      (frame: SseFrame) => settle(frame),
      () => endAll(),
    );
    if (disposed) {opened.close();}
    else {handle = opened;}
    return found;
  };

  // Settles the call whose id the frame's answer carries; a frame that is not an answer is ignored.
  function settle(frame: SseFrame): void {
    let message: { id?: unknown; result?: Json; error?: { message?: unknown } };
    try {
      message = JSON.parse(frame.data);
    } catch {
      return;
    }
    if (typeof message.id !== 'number') {return;}
    const entry = waiting.get(message.id);
    if (entry === undefined) {return;}
    waiting.delete(message.id);
    if (message.error !== undefined) {
      entry.reject(new Error(String(message.error.message)));
    } else {
      entry.resolve(message.result ?? null);
    }
  }

  // Rejects every call still waiting, and refuses the calls after it: the stream that would answer them has ended.
  function endAll(): void {
    ended = true;
    for (const entry of waiting.values()) {
      entry.reject(new Error('the engine event stream ended before the answer came'));
    }
    waiting.clear();
  }

  return {
    async call(name: string, args: readonly Json[]): Promise<Json> {
      if (ended) {throw new Error(`${name}: the engine event stream ended`);}
      session ??= startSession();
      const found = await session;
      const id = ++nextId;
      const answer = new Promise<Json>((resolve, reject) => waiting.set(id, { resolve, reject }));
      const body = JSON.stringify({ jsonrpc: '2.0', id, method: name, params: namedArgs(name, args) });
      const posted = await deps.transport.post(
        `${found.url}/screens?conn=${deps.connectionId}`,
        { Authorization: `Bearer ${found.key}`, 'Content-Type': 'application/json' },
        body,
      );
      if (posted.status === 202) {return answer;}
      waiting.delete(id);
      if (posted.status === 401) {throw new Error(`${name}: the engine refused the key`);}
      throw new Error(`${name}: the engine answered status ${posted.status}`);
    },
    subscribe(): () => void {
      throw new Error('the engine serves no screen events');
    },
    dispose(): void {
      disposed = true;
      handle?.close();
    },
  };
}
