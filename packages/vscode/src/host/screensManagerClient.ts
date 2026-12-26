// The screens' client of the studio door: a call is a JSON POST to the door, and the door's events come on one shared stream. The door's
// address and key are found on each call, so a door that was restarted is found again.
import type { Json } from '@jawata/screens-port';
import type { OwnerClient } from './screensAdapter';
import { namedArgs } from './screensArgKeys.js';
import type { ScreensTransport, SseFrame } from './screensTransport';

/** A studio door's address and key. */
export interface Door {
  /** The door's base address. */
  url: string;
  /** The key the door checks in the Bearer header. */
  key: string;
}

/** What the manager client needs from its host: the way to find the door, and the transport. */
export interface ManagerClientDeps {
  /** Finds the door; undefined when it is not there. Called on every call and when subscribing. */
  locate(): Promise<Door | undefined>;
  /** The HTTP side, the real one or a stand-in. */
  transport: ScreensTransport;
}

/**
 * Makes the manager client: an owner of the port's manager calls and events.
 * @param deps the door finder and the transport
 * @returns the owner, with dispose closing the shared event stream
 */
export function createManagerClient(deps: ManagerClientDeps): OwnerClient & { dispose(): void } {
  const handlers = new Map<string, Set<(payload: Json) => void>>();
  let stream: Promise<{ close(): void } | undefined> | undefined;

  const anyHandler = (): boolean => {
    for (const set of handlers.values()) {
      if (set.size > 0) {return true;}
    }
    return false;
  };

  // Ends the shared stream once no handler is left; the next subscribe opens a new one.
  const closeWhenIdle = (): void => {
    if (anyHandler() || stream === undefined) {return;}
    const closing = stream;
    stream = undefined;
    void closing.then((handle) => handle?.close());
  };

  // Routes a frame to the handlers of its event name only.
  const route = (frame: SseFrame): void => {
    if (frame.event === undefined) {return;}
    let payload: Json;
    try {
      payload = JSON.parse(frame.data);
    } catch {
      return;
    }
    for (const handler of handlers.get(frame.event) ?? []) {handler(payload);}
  };

  // Opens the shared stream once a door is found; a failure to find or open it ends in no throw.
  const openStream = async (): Promise<{ close(): void } | undefined> => {
    try {
      const door = await deps.locate();
      if (door === undefined || door.key === '') {return undefined;}
      return await deps.transport.stream(
        `${door.url}/events`,
        { Authorization: `Bearer ${door.key}` },
        route,
        () => {
          stream = undefined;
        },
      );
    } catch {
      return undefined;
    }
  };

  return {
    async call(name: string, args: readonly Json[]): Promise<Json> {
      const door = await deps.locate();
      if (door === undefined) {throw new Error(`${name}: the studio door was not found`);}
      if (door.key === '') {throw new Error(`${name}: the studio door has an empty key`);}
      const posted = await deps.transport.post(
        `${door.url}/call/${name}`,
        { Authorization: `Bearer ${door.key}`, 'Content-Type': 'application/json' },
        JSON.stringify(namedArgs(name, args)),
      );
      if (posted.status === 401) {throw new Error(`${name}: the studio door refused the key`);}
      if (posted.status !== 200) {throw new Error(`${name}: the studio door answered status ${posted.status}`);}
      const answer = JSON.parse(posted.text) as { ok?: Json; err?: string };
      if (answer.err !== undefined) {throw new Error(String(answer.err));}
      return answer.ok ?? null;
    },
    subscribe(event: string, handler: (payload: Json) => void): () => void {
      let set = handlers.get(event);
      if (set === undefined) {
        set = new Set();
        handlers.set(event, set);
      }
      set.add(handler);
      stream ??= openStream();
      return () => {
        handlers.get(event)?.delete(handler);
        closeWhenIdle();
      };
    },
    dispose(): void {
      handlers.clear();
      closeWhenIdle();
    },
  };
}

/**
 * Reads the studio door's address and key from the handoff folder.
 * @param readFile reads a file's text, or undefined when it is absent
 * @param handoffDir the folder that holds studio-door.json
 * @returns the door, or undefined when the file is absent, not JSON, or lacks a string url or key
 */
export async function doorFromFile(
  readFile: (path: string) => Promise<string | undefined>,
  handoffDir: string,
): Promise<Door | undefined> {
  let text: string | undefined;
  try {
    text = await readFile(`${handoffDir.replace(/[\\/]+$/, '')}/studio-door.json`);
  } catch {
    return undefined;
  }
  if (text === undefined) {return undefined;}
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) {return undefined;}
  const { url, key } = parsed as { url?: unknown; key?: unknown };
  if (typeof url !== 'string' || typeof key !== 'string') {return undefined;}
  return { url, key };
}
