import { startScreens } from './screensStart';
import { mountScreen } from '@jawata/screens';
import { PORT_CALLS } from '@jawata/screens-port';
import type { Json, ScreensPort } from '@jawata/screens-port';
import { rewriteHelpPictures } from '../ui/screensPage';

/**
 * The screens page in a VS Code webview: the studio's own built page of its screens (dist/studio-page, from the jawata-studio commit
 * studio.ref names; jawata-chat holds no Svelte), talking to the extension through the webview's message passing. Built as its own
 * bundle (dist/screens-webview.js). This is the only place that knows it is a VS Code webview: it puts the host on the page as
 * window.jawataScreensHost and then loads the studio's page script, whose address the root carries as data-page.
 * Five tabs (memory, field as Reporting, seats, workflow, comments) are drawn by the React copy from `@jawata/screens`; the others are the studio's.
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
// the nonce this script was allowed to run by; the studio's page script is added with the same one
const nonce = (document.currentScript as HTMLScriptElement | null)?.nonce ?? '';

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
    : (...args: Json[]) => ask(id => ({ type: 'call', id, name, args }));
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

root.classList.add('vscode-screens');
// the studio's Help screen draws its pictures as /help/NN-name.png at run time, and a webview cannot load a root-relative path: they are rewritten here, at start and for each image added later
const helpBase = root.dataset.help ?? '';
if (helpBase !== '') {
  rewriteHelpPictures(document.body, helpBase);
  new MutationObserver(() => { rewriteHelpPictures(document.body, helpBase); }).observe(document.body, { childList: true, subtree: true });
}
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
/** Puts the host on the page and adds the studio's page script, which mounts the App, or the startup problem when one is given. */
function loadStudioPage(problem: string | null): void {
  const page = root?.dataset.page;
  if (!page) { throw new Error('the page root names no studio page script (data-page)'); }
  (window as unknown as { jawataScreensHost: unknown }).jawataScreensHost = { host, hostScreens, title: 'jawata-ide', showStudioLine: false, problem };
  const script = document.createElement('script');
  script.nonce = nonce;
  script.src = page;
  document.body.appendChild(script);
}
// the page may be asked for the wizard screen alone (its root carries data-screen="wizard"); otherwise it asks the startup problem first:
// the problem text loads the studio's page with the problem, and no problem loads it to draw the whole App
void startScreens({
  wizard: root.dataset.screen === 'wizard',
  askProblem: () => host.port.startupProblem(),
  mountProblem: (problem) => { loadStudioPage(problem); },
  mountWizard: () => { mountScreen(root, host.port, 'wizard'); },
  mountApp: () => { loadStudioPage(null); },
});
