// The extension host's bridge between the screens page's messages and the screens adapter. Plain TypeScript with type-only imports,
// so the plain test can compile it alone.
import type { Json } from '@jawata/screens-port';
import type { ScreensOwners } from './screensAdapter';

/** A message the screens page sends to the extension host. */
export type PageToScreensBridge =
  | { type: 'call'; id: number; name: string; args: Json[] }
  | { type: 'subscribe'; id: number; event: string }
  | { type: 'unsubscribe'; event: string }
  | { type: 'openFolders'; id: number; options: Json };

/** A message the extension host sends back to the screens page. */
export type ScreensBridgeToPage =
  | { type: 'answer'; id: number; value: Json }
  | { type: 'failure'; id: number; message: string }
  | { type: 'subscribed'; id: number }
  | { type: 'event'; event: string; payload: Json };

/** The part of the adapter the bridge routes through: its port functions, and its event subscription. */
interface BridgeAdapter {
  port: Record<string, (...args: Json[]) => Json | Promise<Json>>;
  on(event: string, handler: (payload: Json) => void): Promise<() => void>;
}

/** Builds the bridge: it routes each page message to the adapter or to the host owner and posts each reply to the page. */
export function createScreensBridge(
  adapter: BridgeAdapter,
  owners: ScreensOwners,
  post: (message: ScreensBridgeToPage) => void,
) {
  // One owner subscription per event name, with the number of the page's subscriptions to it.
  const subscriptions = new Map<string, { count: number; owner: Promise<() => void>; unsubscribeOwner: (() => void) | null }>();

  const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

  async function call(message: { id: number; name: string; args: Json[] }): Promise<void> {
    try {
      const fn = adapter.port[message.name];
      if (!fn) {throw new Error(`no port function named ${message.name}`);}
      const value = await fn(...message.args);
      post({ type: 'answer', id: message.id, value });
    } catch (err) {
      post({ type: 'failure', id: message.id, message: errorMessage(err) });
    }
  }

  async function subscribe(message: { id: number; event: string }): Promise<void> {
    try {
      let entry = subscriptions.get(message.event);
      if (entry) {
        entry.count += 1;
      } else {
        const created = {
          count: 1,
          owner: adapter.on(message.event, (payload) => {
            if (subscriptions.has(message.event)) {post({ type: 'event', event: message.event, payload });}
          }),
          unsubscribeOwner: null as (() => void) | null,
        };
        entry = created;
        subscriptions.set(message.event, created);
        created.owner.then(
          (unsubscribeOwner) => { created.unsubscribeOwner = unsubscribeOwner; },
          () => { if (subscriptions.get(message.event) === created) {subscriptions.delete(message.event);} },
        );
      }
      await entry.owner;
      post({ type: 'subscribed', id: message.id });
    } catch (err) {
      post({ type: 'failure', id: message.id, message: errorMessage(err) });
    }
  }

  /** Ends the owner subscription now if it is made, else as soon as it is made. */
  function endOwnerSubscription(entry: { owner: Promise<() => void>; unsubscribeOwner: (() => void) | null }): void {
    if (entry.unsubscribeOwner) {entry.unsubscribeOwner();}
    else {entry.owner.then((unsubscribeOwner) => unsubscribeOwner(), () => {});}
  }

  function unsubscribe(event: string): void {
    const entry = subscriptions.get(event);
    if (!entry) {return;}
    entry.count -= 1;
    if (entry.count === 0) {
      subscriptions.delete(event);
      endOwnerSubscription(entry);
    }
  }

  async function openFolders(message: { id: number; options: Json }): Promise<void> {
    try {
      const value = await owners.host.call('openFolders', [message.options]);
      post({ type: 'answer', id: message.id, value });
    } catch (err) {
      post({ type: 'failure', id: message.id, message: errorMessage(err) });
    }
  }

  /** Routes one message from the page; an unknown type is refused by rejecting, with nothing posted. */
  async function handle(message: PageToScreensBridge): Promise<void> {
    switch (message.type) {
      case 'call':
        return call(message);
      case 'subscribe':
        return subscribe(message);
      case 'unsubscribe':
        unsubscribe(message.event);
        return;
      case 'openFolders':
        return openFolders(message);
      default:
        throw new Error(`unknown message type ${(message as { type: string }).type}`);
    }
  }

  /** Ends every subscription the page still holds; nothing is posted afterwards. */
  function dispose(): void {
    for (const entry of subscriptions.values()) {endOwnerSubscription(entry);}
    subscriptions.clear();
  }

  return { handle, dispose };
}
