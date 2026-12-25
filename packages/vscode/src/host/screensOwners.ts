// The owners of the screens adapter, built in the extension host: the engine client and the studio door client are wired to the address
// the studio gives and to the handoff folder, and the host owner is left unbuilt for now. No vscode import, so the plain test can compile it.
import type { Json } from '@jawata/screens-port';
import type { HostOwner, OwnerClient, ScreensOwners } from './screensAdapter';
import { createEngineClient } from './screensEngineClient.js';
import { createManagerClient, doorFromFile } from './screensManagerClient.js';
import type { ScreensTransport } from './screensTransport';

/** What the screens owners need from their host: the studio's answer, the handoff folder, the file reader, the transport and the connection id. */
export interface ScreensOwnersDeps {
  /** The studio's answer: its engine's address and key when it has one, and the reason it has none. */
  studioOutcome: Promise<{ engine?: { url: string; key: string }; why: string }>;
  /** The handoff folder that holds studio-door.json; undefined when there is none. */
  handoffDir(): string | undefined;
  /** Reads a file's text, or undefined when it is absent. */
  readFile(path: string): Promise<string | undefined>;
  /** The HTTP side, the real one or a stand-in. */
  transport: ScreensTransport;
  /** The connection id the engine keys its answers by. */
  connectionId: string;
  /** The host owner; when absent the unbuilt owner stands in, which answers nothing and says so. */
  host?: HostOwner;
}

/**
 * The host owner of the port's host calls and events, left unbuilt: the host owner (nine calls and openFolders) is open work of S7.
 * It answers nothing and says so: each call and each event names itself in its error.
 * @param name the call or event that was asked for
 * @returns the message the unbuilt owner gives
 */
function notBuilt(name: string): Error {
  return new Error(`the screens host owner is not built yet: ${name} was not answered`);
}

/**
 * Builds the screens owners: the engine client located through the studio's answer, the manager client located through the door file in the
 * handoff folder, and the host owner, which answers nothing.
 * @param deps the studio's answer, the handoff folder, the file reader, the transport and the connection id
 * @returns the three owners, with dispose closing the engine and manager clients
 */
export function createScreensOwners(deps: ScreensOwnersDeps): ScreensOwners & { dispose(): void } {
  const engine = createEngineClient({
    locate: async () => {
      const outcome = await deps.studioOutcome;
      if (outcome.engine === undefined) throw new Error(`the engine's address is not known: ${outcome.why}`);
      return outcome.engine;
    },
    transport: deps.transport,
    connectionId: deps.connectionId,
  });
  const manager = createManagerClient({
    locate: async () => {
      const dir = deps.handoffDir();
      if (dir === undefined || dir === '') return undefined;
      return doorFromFile(deps.readFile, dir);
    },
    transport: deps.transport,
  });
  const host: HostOwner = deps.host ?? {
    async call(name: string, _args: readonly Json[]): Promise<Json> {
      throw notBuilt(name);
    },
    callNow(name: string, _args: readonly Json[]): Json {
      throw notBuilt(name);
    },
    subscribe(event: string, _handler: (payload: Json) => void): () => void {
      throw notBuilt(event);
    },
  } satisfies HostOwner;
  return {
    engine: engine satisfies OwnerClient,
    manager: manager satisfies OwnerClient,
    host,
    dispose(): void {
      engine.dispose();
      manager.dispose();
    },
  };
}
