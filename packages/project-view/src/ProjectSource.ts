import type { CommandResult, PersonCommand, PlansFolderAnswer, ProjectSnapshot } from './types.js';

/**
 * The port the project page works through. The page knows no host: a host (the VS Code plug, a later Tauri or Eclipse plug) answers these
 * five calls over its own connection to the engine, and may answer two more, `choosePlansFolder` and `chooseFile`, which are optional:
 * a host without a chooser simply draws no chooser. `open` is the host's: the page only asks for it.
 */
export interface ProjectSource {
  /** The whole snapshot as the engine holds it now. */
  snapshot(): Promise<ProjectSnapshot>;
  /** Calls the listener each time the engine says the record changed; returns what stops the listening. */
  onChanged(listener: () => void): () => void;
  /** The host tells the page that what it reads may have changed: every listener is called, and nothing is sent to the engine. Optional. */
  changed?(): void;
  /** Sends one of the person's commands; the answer is applied or refused, not the new snapshot. */
  command(command: PersonCommand): Promise<CommandResult>;
  /** Opens a path in the editor. */
  open(path: string): void;
  /** Calls the listener with the answer of each plans-folder move the host made itself (the right click), with the engine's refusal when it refused; returns what stops the listening. Optional. */
  onPlansFolderAnswer?(listener: (answer: PlansFolderAnswer) => void): () => void;
  /** The host tells the page the answer of a plans-folder move it made itself: every plans-folder listener is called, nothing is sent to the engine. Optional. */
  plansFolderAnswered?(answer: PlansFolderAnswer): void;
  /** Asks the person to choose the plans folder; resolves with the folder he chose and, when the engine refused to move the record there at once, its reason; null when he cancelled. The host names the folder and sends the launch before it resolves. */
  choosePlansFolder?(): Promise<PlansFolderAnswer | null>;
  /** Asks the person to choose a file, under the given title; resolves with the file's path, or null when he cancelled. */
  chooseFile?(title: string): Promise<string | null>;
}
