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

/**
 * Builds the host owner of the screens port. Its call answers the host calls the extension host can serve: openDialog, saveDialog,
 * openFolders (through the dialogs), version and editorTheme (from the values handed in), and startupProblem (always null). The
 * calls with no meaning in VS Code (setAutostartOnBoot, getQuitPromptContext, performQuitAction) reject with a named refusal. Any
 * other name rejects. callNow and subscribe are not built and throw.
 * @param deps the dialogs, the extension version, and the function that returns the editor theme
 * @returns the host owner, which satisfies HostOwner
 */
export function createScreensHost(deps: { dialogs: ScreensHostDialogs; version: string; editorTheme: () => Json }): HostOwner {
  const notApplicable = (name: string): Error => new Error(`${name}: not applicable in this host`);

  return {
    async call(name: string, args: readonly Json[]): Promise<Json> {
      switch (name) {
        case 'openDialog': {
          const chosen = await deps.dialogs.open(args[0] ?? {});
          return chosen !== undefined && chosen.length > 0 ? chosen[0] : null;
        }
        case 'saveDialog': {
          const chosen = await deps.dialogs.save(args[0] ?? {});
          return chosen !== undefined && chosen !== '' ? chosen : null;
        }
        case 'openFolders': {
          const options = (args[0] ?? {}) as Record<string, Json>;
          const chosen = await deps.dialogs.open({
            ...(options as object),
            directory: true,
            multiple: options.multiple === true,
          });
          return chosen !== undefined ? [...chosen] : null;
        }
        case 'version':
          return deps.version;
        case 'editorTheme':
          return deps.editorTheme();
        case 'startupProblem':
          return null;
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
