import type { CommandResult, PersonCommand, ProjectSnapshot } from './types.js';

/**
 * The port the project page works through. The page knows no host: a host (the VS Code plug, a later Tauri or Eclipse plug) answers these
 * five calls over its own connection to the engine, and may answer two more, `choosePlansFolder` and `chooseFile`, which are optional:
 * a host without a chooser simply draws no chooser. `prompt` and `open` are the host's: the page only asks for them.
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
  /** Asks the person to choose the plans folder; resolves with the folder's path he chose, or null when he cancelled. The host sends the launch before it resolves. */
  choosePlansFolder?(): Promise<string | null>;
  /** Asks the person to choose a file, under the given title; resolves with the file's path, or null when he cancelled. */
  chooseFile?(title: string): Promise<string | null>;
}
