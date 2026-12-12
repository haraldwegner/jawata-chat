import type { ChosenModeStore } from '@jawata/chat-core';

const KEY = 'jawataChat.chosenMode';

/** The part of VS Code's global storage this needs; `context.globalState` is one. */
interface WindowState {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): PromiseLike<void>;
}

/**
 * The mode the person last chose (Single or Team), kept in the extension's global storage: the choice is the person's, not one
 * window's, so every window and every new chat opens in it.
 */
export class ChosenModeState implements ChosenModeStore {
  /** @param onError told when it could not be written; the chat goes on */
  constructor(
    private readonly state: WindowState,
    private readonly onError: (message: string, error: unknown) => void,
  ) {}

  load(): 'team' | 'single' | undefined {
    const kept = this.state.get<unknown>(KEY);
    return kept === 'team' || kept === 'single' ? kept : undefined;
  }

  save(mode: 'team' | 'single'): void {
    this.state.update(KEY, mode).then(undefined, e => { this.onError('the chosen mode could not be written', e); });
  }
}
