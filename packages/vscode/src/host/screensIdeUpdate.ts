// The IDE update owner of the screens host: the port call ideUpdate opens the page the setting jawataChat.ideDownloadPage
// names, in the editor's browser, and installs nothing itself. Plain TypeScript with a type-only import, so the plain test
// compiles it alone.
import type { Json } from '@jawata/screens-port';

/** What the ideUpdate owner needs from the editor: the page the setting names now, and an open-external call. */
export interface IdeUpdateDeps {
  /** The address the setting jawataChat.ideDownloadPage holds at this moment; undefined or empty when it is not set. */
  page(): string | undefined;
  /** Opens the address in the editor's browser; answers true when the editor opened it. */
  open(url: string): Promise<boolean>;
}

/**
 * Builds the owner of the ideUpdate call. Each call reads the page, refuses an empty page and an address that is not a
 * web address (opening nothing), opens the address through deps.open, and answers { opened: true, url }. Every refusal
 * rejects with an Error that names the url or the setting.
 */
export function createIdeUpdate(deps: IdeUpdateDeps): () => Promise<Json> {
  return async () => {
    const url = deps.page();
    if (url === undefined || url === '') {
      throw new Error('ideUpdate: the setting jawataChat.ideDownloadPage is empty');
    }
    if (!/^https?:\/\//.test(url)) {
      throw new Error(`ideUpdate: only a web address can be opened, got ${url}`);
    }
    let opened: boolean;
    try {
      opened = await deps.open(url);
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      throw new Error(`ideUpdate: the editor could not open ${url}: ${cause}`);
    }
    if (!opened) {
      throw new Error(`ideUpdate: the editor did not open ${url}`);
    }
    return { opened: true, url };
  };
}
