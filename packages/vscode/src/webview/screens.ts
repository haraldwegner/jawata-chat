import { mount } from 'svelte';
import { App, setHost } from '@jawata/studio-screens';
import { mountScreen } from '@jawata/screens';
import { PORT_CALLS } from '@jawata/screens-port';
import type { Json, ScreensPort } from '@jawata/screens-port';

/**
 * The screens page in a VS Code webview: the Svelte App from `@jawata/studio-screens`, talking to the extension through the webview's message passing.
 * Built as its own bundle (dist/screens-webview.js). This is the only place that knows it is a VS Code webview.
 * Four tabs (memory, field as Reporting, seats, workflow) are drawn by the React copy from `@jawata/screens`; dashboard, settings and help stay Svelte.
 *
 * Messages out (page to extension): { type: 'call', id, name, args }, { type: 'subscribe', id, event },
 * { type: 'unsubscribe', event }, { type: 'openFolders', id, options }.
 * Messages in (extension to page): { type: 'answer', id, value }, { type: 'failure', id, message },
 * { type: 'subscribed', id }, { type: 'event', event, payload }.
 * The extension side of these messages is built in a later step.
 * The page may be asked for the wizard screen alone: its root then carries data-screen="wizard" and the wizard is mounted instead of the App.
 */
declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const api = acquireVsCodeApi();
const root = document.getElementById('root');
if (!root) { throw new Error('the page has no root element'); }

type Settle = { resolve(value: unknown): void; reject(error: Error): void };
const pending = new Map<number, Settle>();
const handlers = new Map<string, Set<(payload: unknown) => void>>();
let nextId = 1;

/** Posts a message that waits for its answer under a fresh id, and returns the promise of that answer. */
function ask(message: (id: number) => Record<string, unknown>): Promise<unknown> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    api.postMessage(message(id));
  });
}

/** The theme of the editor the page sits in: dark for the dark and high-contrast themes, light otherwise. */
function theme(): 'light' | 'dark' {
  const classes = document.body.classList;
  return classes.contains('vscode-dark') || classes.contains('vscode-high-contrast') ? 'dark' : 'light';
}

// one function per call of the screens port; the at-once call answers at once, the others wait for the extension
const port = {} as Record<string, (...args: Json[]) => unknown>;
for (const name of Object.keys(PORT_CALLS)) {
  const entry = PORT_CALLS[name as keyof typeof PORT_CALLS];
  port[name] = entry.kind === 'at-once'
    ? () => theme()
    : (...args: Json[]) => {
        if (name !== 'openDialog') { return ask(id => ({ type: 'call', id, name, args })); }
        console.log('DIALOGTRACE page-call openDialog');
        return ask(id => ({ type: 'call', id, name, args })).then(
          (value) => { console.log('DIALOGTRACE page-answer success'); return value; },
          (error: unknown) => { console.log(`DIALOGTRACE page-answer failure ${error instanceof Error ? error.message : String(error)}`); throw error; },
        );
      };
}

const host = {
  port: port as unknown as ScreensPort,
  on(name: string, handler: (payload: any) => void): Promise<() => void> {
    const set = handlers.get(name) ?? new Set<(payload: unknown) => void>();
    handlers.set(name, set);
    set.add(handler as (payload: unknown) => void);
    return ask(id => ({ type: 'subscribe', id, event: name })).then(() => () => {
      set.delete(handler as (payload: unknown) => void);
      api.postMessage({ type: 'unsubscribe', event: name });
    });
  },
  openFolders(options: Json): Promise<string[] | null> {
    return ask(id => ({ type: 'openFolders', id, options })) as Promise<string[] | null>;
  },
};

window.addEventListener('message', event => {
  const data = event.data;
  if (!data || typeof data !== 'object') { return; }
  if (data.type === 'answer' || data.type === 'subscribed') {
    const settle = pending.get(data.id);
    if (settle) { pending.delete(data.id); settle.resolve(data.type === 'answer' ? data.value : undefined); }
  } else if (data.type === 'failure') {
    const settle = pending.get(data.id);
    if (settle) { pending.delete(data.id); settle.reject(new Error(String(data.message))); }
  } else if (data.type === 'event') {
    for (const handler of handlers.get(data.event) ?? []) { handler(data.payload); }
  }
});

setHost(host as unknown as Parameters<typeof setHost>[0]);
root.classList.add('vscode-screens');
// one action per tab the React copy draws: it mounts that screen in the node the App gives, and unmounts it when the tab closes
const screenAction = (name: string) => (node: HTMLElement) => {
  const handle = mountScreen(node, host.port, name);
  return { destroy: () => handle.unmount() };
};
const hostScreens = {
  memory: screenAction('memory'),
  field: screenAction('reporting'),
  seats: screenAction('seats'),
  workflow: screenAction('workflow'),
  comments: screenAction('comments'),
};
// the page may be asked for the wizard screen alone (its root carries data-screen="wizard"); otherwise it mounts the whole App as before
if (root.dataset.screen === 'wizard') {
  mountScreen(root, host.port, 'wizard');
} else {
  mount(App, { target: root, props: { hostScreens } });
}
