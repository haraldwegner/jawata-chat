// The extension host's adapter of ScreensPort: a pure router. Per call it routes to the owner that PORT_CALLS names and holds
// no logic of its own. Plain TypeScript with type-only imports, so the plain test can compile it alone.
import type { Json, PORT_CALLS, PORT_EVENTS } from '@jawata/screens-port';

/** One owner the adapter routes a promise call or an event to. */
export interface OwnerClient {
  call(name: string, args: readonly Json[]): Promise<Json>;
  subscribe(event: string, handler: (payload: Json) => void): () => void;
}

/** The host owner also answers the at-once calls, at once and not as a promise. */
export interface HostOwner extends OwnerClient {
  callNow(name: string, args: readonly Json[]): Json;
}

/** The three owners the adapter can route to. */
export interface ScreensOwners {
  engine: OwnerClient;
  manager: OwnerClient;
  host: HostOwner;
}

/** The extension host sends no quit event, so jawata://quit-requested is left out of the adapter, not stubbed. */
export const NOT_SERVED_EVENTS: readonly string[] = ['jawata://quit-requested'];

/**
 * Builds the adapter: one function per call of the table, routed to its owner; the events the table names and that are served;
 * and `on`, which subscribes through the owner the table names for the event and rejects every event that is not served.
 */
export function createScreensAdapter(
  tables: { calls: typeof PORT_CALLS; events: typeof PORT_EVENTS },
  owners: ScreensOwners,
) {
  const port: Record<string, (...args: Json[]) => Json | Promise<Json>> = {};
  const servedCalls: string[] = [];
  for (const name of Object.keys(tables.calls)) {
    const entry = tables.calls[name as keyof typeof PORT_CALLS];
    servedCalls.push(name);
    port[name] = entry.kind === 'at-once'
      ? (...args: Json[]) => owners.host.callNow(name, args)
      : (...args: Json[]) => owners[entry.owner].call(name, args);
  }

  const servedEvents = Object.keys(tables.events).filter((event) => !NOT_SERVED_EVENTS.includes(event));

  /** Subscribes a handler to a served event through the owner the table names; any other name is rejected and no owner is called. */
  const on = (event: string, handler: (payload: Json) => void): Promise<() => void> => {
    const served = (tables.events as Record<string, { readonly owner: keyof ScreensOwners }>)[event];
    if (!served || !servedEvents.includes(event)) {
      return Promise.reject(new Error(`event ${event} is not served by the extension host`));
    }
    return Promise.resolve(owners[served.owner].subscribe(event, handler));
  };

  return { port, servedCalls, servedEvents, on };
}
