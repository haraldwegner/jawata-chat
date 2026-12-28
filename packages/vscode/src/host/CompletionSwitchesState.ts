import type { CompletionSwitchesStore } from '@jawata/chat-core';

/** The part of VS Code's window storage this needs; `context.workspaceState` is one. */
interface WindowState {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): PromiseLike<void>;
}

const KEY = 'jawataChat.completionSwitches';

/**
 * The two switches of the ABC menu, kept in the window's storage (`context.workspaceState`) so that a window that opens after they were
 * set off starts with them off. A value that is not the two switches as booleans is read as nothing kept.
 */
export class CompletionSwitchesState implements CompletionSwitchesStore {
  /** @param onError told when it could not be written; the chat goes on */
  constructor(
    private readonly state: WindowState,
    private readonly onError: (message: string, error: unknown) => void,
  ) {}

  /** The switches kept for this window; undefined when none were kept. */
  load(): { list: boolean; model: boolean } | undefined {
    const kept = this.state.get<unknown>(KEY);
    if (typeof kept !== 'object' || kept === null) { return undefined; }
    const { list, model } = kept as { list?: unknown; model?: unknown };
    return typeof list === 'boolean' && typeof model === 'boolean' ? { list, model } : undefined;
  }

  /** Keeps the two switches for this window; a write that fails is reported through onError and the chat goes on. */
  save(value: { list: boolean; model: boolean }): void {
    this.state.update(KEY, { list: value.list, model: value.model }).then(undefined, e => { this.onError('the completion switches could not be written', e); });
  }
}
