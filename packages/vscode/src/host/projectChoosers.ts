/** The one part of the window's dialogs the choosers need: the window's open-file dialog, which VS Code's window satisfies. */
export interface OpenDialogs {
  showOpenDialog(options: {
    readonly canSelectFolders: boolean;
    readonly canSelectFiles: boolean;
    readonly canSelectMany: boolean;
    readonly openLabel: string;
    readonly title: string;
  }): PromiseLike<readonly { readonly fsPath: string }[] | undefined>;
}

/** The two answers the project page asks of the host: the plans folder (named by the one naming function), and one file. */
export interface ProjectChoosers {
  choosePlansFolder(): Promise<{ path: string; refusal: string | null } | null>;
  chooseFile(title: string): Promise<string | null>;
}

/**
 * Builds the choosers the project page is given. `choosePlansFolder` asks for one folder and, when one is chosen, answers what `name` answers
 * for it (the one function that names the plans folder: the studio, then the engine); a cancelled dialog answers null and `name` is not
 * called. `chooseFile` asks for one file and answers its path, or null when cancelled.
 */
export function createProjectChoosers(
  dialogs: OpenDialogs,
  name: (folder: string) => PromiseLike<{ path: string; refusal: string | null }>,
): ProjectChoosers {
  return {
    async choosePlansFolder(): Promise<{ path: string; refusal: string | null } | null> {
      const chosen = await dialogs.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: 'Choose plans folder', title: 'Choose the plans folder' });
      const folder = chosen?.[0]?.fsPath;
      if (folder === undefined) { return null; }
      return await name(folder);
    },
    async chooseFile(title: string): Promise<string | null> {
      const chosen = await dialogs.showOpenDialog({ canSelectFolders: false, canSelectFiles: true, canSelectMany: false, openLabel: 'Choose', title });
      return chosen?.[0]?.fsPath ?? null;
    },
  };
}
