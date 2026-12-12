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

/** The two answers the project page asks of the host: the plans folder (and the studio launch that carries it), and one file. */
export interface ProjectChoosers {
  choosePlansFolder(): Promise<string | null>;
  chooseFile(title: string): Promise<string | null>;
}

/**
 * Builds the choosers the project page is given. `choosePlansFolder` asks for one folder and, when one is chosen, calls the launch once
 * without waiting for it (the page does not wait for the studio) and answers the folder; a cancelled dialog answers null and launches
 * nothing. `chooseFile` asks for one file and answers its path, or null when cancelled.
 */
export function createProjectChoosers(dialogs: OpenDialogs, launchWithPlansFolder: (folder: string) => void): ProjectChoosers {
  return {
    async choosePlansFolder(): Promise<string | null> {
      const chosen = await dialogs.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: 'Choose plans folder', title: 'Choose the plans folder' });
      const folder = chosen?.[0]?.fsPath;
      if (folder === undefined) { return null; }
      void launchWithPlansFolder(folder);
      return folder;
    },
    async chooseFile(title: string): Promise<string | null> {
      const chosen = await dialogs.showOpenDialog({ canSelectFolders: false, canSelectFiles: true, canSelectMany: false, openLabel: 'Choose', title });
      return chosen?.[0]?.fsPath ?? null;
    },
  };
}
