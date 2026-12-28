// The screens host owner of the extension host: answers the port's host calls that have a meaning in VS Code, through the dialogs
// it is handed, and refuses the calls that have none here. No `vscode` import, so the plain test compiles it alone.
import type { Json } from '@jawata/screens-port';
import type { HostOwner } from './screensAdapter';

/** The two dialogs the owner shows; the extension host supplies them, backed by the VS Code window. */
export interface ScreensHostDialogs {
  /** Shows an open dialog for the options; answers the chosen paths, or undefined when cancelled. */
  open(options: Json): Promise<readonly string[] | undefined>;
  /** Shows a save dialog for the options; answers the chosen path, or undefined when cancelled. */
  save(options: Json): Promise<string | undefined>;
}

/** The two document calls the owner serves; the extension host supplies them, backed by the file system. */
export interface ScreensHostDocuments {
  /** Reads the whole text of the file at the path. Rejects, naming the path, when it cannot be read. */
  read(path: string): Promise<string>;
  /** Writes the text to the file at the path only when the file holds `expected`. Rejects, naming the path, when it does not. */
  write(path: string, text: string, expected: string): Promise<void>;
}

/**
 * Builds the host owner of the screens port. Its call answers the host calls the extension host can serve: openDialog, saveDialog,
 * openFolders (through the dialogs), readDocument and writeDocument (through the documents), version and editorTheme (from the values
 * handed in), and startupProblem (the text the handed-in function answers when it is a non-empty string, else null). The calls with no meaning in VS Code (setAutostartOnBoot, getQuitPromptContext,
 * performQuitAction) reject with a named refusal. Any other name rejects. callNow and subscribe are not built and throw.
 * @param deps the dialogs, the documents, the extension version, the function that returns the editor theme, the optional notify
 *   function that shows a message to the person (it is called once when a dialog call fails, and the failure is rethrown), and the
 *   optional function that answers the startup problem text (null or an empty answer means no problem)
 * @returns the host owner, which satisfies HostOwner
 */
export function createScreensHost(deps: {
  dialogs: ScreensHostDialogs;
  documents: ScreensHostDocuments;
  version: string;
  editorTheme: () => Json;
  notify?: (message: string) => void;
  startupProblem?: () => Promise<string | null>;
}): HostOwner {
  const notApplicable = (name: string): Error => new Error(`${name}: not applicable in this host`);
  const badArgument = (name: string, argument: string): Error => new Error(`${name}: ${argument} must be a string`);
  const notifyFailure = (dialog: string, error: unknown): void => {
    if (deps.notify) { deps.notify(`Could not open the ${dialog}: ${error instanceof Error ? error.message : String(error)}`); }
  };

  return {
    async call(name: string, args: readonly Json[]): Promise<Json> {
      switch (name) {
        case 'openDialog': {
          let chosen: readonly string[] | undefined;
          try {
            chosen = await deps.dialogs.open(args[0] ?? {});
          } catch (error) {
            notifyFailure('file dialog', error);
            throw error;
          }
          return chosen !== undefined && chosen.length > 0 ? chosen[0] : null;
        }
        case 'saveDialog': {
          let chosen: string | undefined;
          try {
            chosen = await deps.dialogs.save(args[0] ?? {});
          } catch (error) {
            notifyFailure('save dialog', error);
            throw error;
          }
          return chosen !== undefined && chosen !== '' ? chosen : null;
        }
        case 'openFolders': {
          const options = (args[0] ?? {}) as Record<string, Json>;
          let chosen: readonly string[] | undefined;
          try {
            chosen = await deps.dialogs.open({
              ...(options as object),
              directory: true,
              multiple: options.multiple === true,
            });
          } catch (error) {
            notifyFailure('file dialog', error);
            throw error;
          }
          return chosen !== undefined ? [...chosen] : null;
        }
        case 'readDocument': {
          if (typeof args[0] !== 'string') { throw badArgument(name, 'path'); }
          return deps.documents.read(args[0]);
        }
        case 'writeDocument': {
          const [path, text, expected] = args;
          if (typeof path !== 'string') { throw badArgument(name, 'path'); }
          if (typeof text !== 'string') { throw badArgument(name, 'text'); }
          if (typeof expected !== 'string') { throw badArgument(name, 'expected'); }
          await deps.documents.write(path, text, expected);
          return null;
        }
        case 'version':
          return deps.version;
        case 'editorTheme':
          return deps.editorTheme();
        case 'startupProblem': {
          if (!deps.startupProblem) { return null; }
          const problem = await deps.startupProblem();
          return typeof problem === 'string' && problem !== '' ? problem : null;
        }
        case 'setAutostartOnBoot':
        case 'getQuitPromptContext':
        case 'performQuitAction':
          throw notApplicable(name);
        default:
          throw new Error(`the screens host owner does not serve ${name}`);
      }
    },
    callNow(name: string, _args: readonly Json[]): Json {
      throw new Error(`the screens host owner is not built yet: ${name} was not answered`);
    },
    subscribe(event: string, _handler: (payload: Json) => void): () => void {
      throw new Error(`the screens host owner is not built yet: ${event} was not answered`);
    },
  };
}

/**
 * The startup problem text of a studio outcome: its `why` when the handoff failed and the text is non-empty; null for every other
 * handoff (ready, asking, declined, none, late, unanswered) and when there is no handoff. Pure.
 * @param outcome the studio outcome the extension holds: its handoff state and its why text
 */
export function startupProblemOf(outcome: { handoff?: string; why: string }): string | null {
  return outcome.handoff === 'failed' && outcome.why !== '' ? outcome.why : null;
}
