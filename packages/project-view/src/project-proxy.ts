// The project proxy: the project page's ProjectSource, answered over messages. The page in a webview cannot hold the host's source.
import type { ProjectSource } from './ProjectSource.js';
import type { CommandResult, PersonCommand, ProjectSnapshot } from './types.js';
import type { BridgeToPage, PageToBridge } from './project-bridge.js';

/**
 * The page's ProjectSource over the webview's messages: each request gets the next id and is answered by the bridge's message with that
 * id; a change from the bridge calls every listener. `receive` takes each message the page gets from the bridge.
 */
export function createProxySource(post: (message: PageToBridge) => void): { source: ProjectSource; receive(message: BridgeToPage): void } {
  let nextId = 1;
  const waiting = new Map<number, (answer: BridgeToPage) => void>();
  const listeners = new Set<() => void>();

  const source: ProjectSource = {
    snapshot(): Promise<ProjectSnapshot> {
      return new Promise((resolve, reject) => {
        const id = nextId++;
        waiting.set(id, answer => {
          if (answer.type !== 'snapshot') { return; }
          if ('error' in answer) { reject(new Error(answer.error)); } else { resolve(answer.snapshot); }
        });
        post({ type: 'snapshot', id });
      });
    },

    onChanged(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    command(command: PersonCommand): Promise<CommandResult> {
      return new Promise(resolve => {
        const id = nextId++;
        waiting.set(id, answer => {
          if (answer.type === 'command') { resolve(answer.result); }
        });
        post({ type: 'command', id, command });
      });
    },

    choosePlansFolder(): Promise<string | null> {
      return new Promise(resolve => {
        const id = nextId++;
        waiting.set(id, answer => {
          if (answer.type === 'chosen') { resolve(answer.path); }
        });
        post({ type: 'choosePlansFolder', id });
      });
    },

    chooseFile(title: string): Promise<string | null> {
      return new Promise(resolve => {
        const id = nextId++;
        waiting.set(id, answer => {
          if (answer.type === 'chosen') { resolve(answer.path); }
        });
        post({ type: 'chooseFile', id, title });
      });
    },

    prompt(text: string): void { post({ type: 'prompt', text }); },

    open(path: string): void { post({ type: 'open', path }); },
  };

  function receive(message: BridgeToPage): void {
    if (message.type === 'changed') {
      for (const listener of [...listeners]) { listener(); }
      return;
    }
    if (message.type === 'snapshot' || message.type === 'command' || message.type === 'chosen') {
      const settle = waiting.get(message.id);
      if (!settle) { return; }
      waiting.delete(message.id);
      settle(message);
    }
  }

  return { source, receive };
}
