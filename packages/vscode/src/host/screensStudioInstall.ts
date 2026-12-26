// The studio install owner of the screens host: the port call studioInstall downloads the studio's published build, writes the
// jawataChat.studio setting for it, and answers what it installed. Plain TypeScript with a type-only import, so the plain test
// compiles it alone.
import type { Json } from '@jawata/screens-port';

/** What the studioInstall owner needs from the editor: the download, the read of the setting now, and its write. */
export interface StudioInstallDeps {
  /** Downloads the studio's build for this platform and answers the command and arguments that start it. */
  download(): Promise<{ command: string; args: string[] }>;
  /** The jawataChat.studio setting as it is at this moment; undefined when it is not set. */
  read(): Promise<{ command?: string; args?: string[]; handoffDir?: string } | undefined>;
  /** Writes the jawataChat.studio setting. */
  write(setting: { command: string; args: string[]; handoffDir?: string }): Promise<void>;
}

// The text of an error, or the value itself when it is not an error.
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Builds the owner of the studioInstall call. Each call asks deps.download for the studio's build, adds `--background` to its
 * args once (not again when they hold it already), keeps the handoffDir the setting held before (none when it held none), writes
 * the setting through deps.write, and answers { installed: true, command, args }. A failed download or write rejects with an Error
 * that names which step failed.
 */
export function createStudioInstall(deps: StudioInstallDeps): () => Promise<Json> {
  return async () => {
    let download: { command: string; args: string[] };
    try {
      download = await deps.download();
    } catch (error) {
      throw new Error(`studioInstall: the studio build could not be downloaded: ${messageOf(error)}`);
    }
    const args = download.args.includes('--background') ? [...download.args] : [...download.args, '--background'];
    const before = await deps.read();
    const setting: { command: string; args: string[]; handoffDir?: string } = { command: download.command, args };
    if (before?.handoffDir !== undefined) {
      setting.handoffDir = before.handoffDir;
    }
    try {
      await deps.write(setting);
    } catch (error) {
      throw new Error(`studioInstall: the setting could not be written: ${messageOf(error)}`);
    }
    return { installed: true, command: setting.command, args: setting.args };
  };
}

/** The reason a studio download answers while the download is not wired in this host: no published studio build exists yet. */
export const STUDIO_DOWNLOAD_NOT_WIRED = 'the studio download is not wired in this host yet';

/**
 * The download of a host that has no published studio build to fetch yet: it rejects with STUDIO_DOWNLOAD_NOT_WIRED, so the owner
 * answers that named refusal instead of a bare error.
 */
export function unwiredStudioDownload(): Promise<never> {
  return Promise.reject(new Error(STUDIO_DOWNLOAD_NOT_WIRED));
}
