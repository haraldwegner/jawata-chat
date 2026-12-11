import type { CommandResult, PersonCommand, ProjectSnapshot } from './types.js';

/**
 * The port the project page works through. The page knows no host: a host (the VS Code plug, a later Tauri or Eclipse plug) answers these
 * five calls over its own connection to the engine. `prompt` and `open` are the host's: the page only asks for them.
 */
export interface ProjectSource {
  /** The whole snapshot as the engine holds it now. */
  snapshot(): Promise<ProjectSnapshot>;
  /** Calls the listener each time the engine says the record changed; returns what stops the listening. */
  onChanged(listener: () => void): () => void;
  /** Sends one of the person's commands; the answer is applied or refused, not the new snapshot. */
  command(command: PersonCommand): Promise<CommandResult>;
  /** Hands a text to the chat, which sends it at once. */
  prompt(text: string): void;
  /** Opens a path in the editor. */
  open(path: string): void;
}
