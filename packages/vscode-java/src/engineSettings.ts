/**
 * The editor settings the engine needs, as one workspace/didChangeConfiguration message.
 *
 * Pure: imports nothing from the editor's API module. The editor's configuration is reached only through the injected
 * SettingReader, and the notification is sent only through the injected NotificationClient.
 */

/** The three full configuration keys the engine reads from the editor. */
export const ENGINE_SETTING_KEYS: readonly string[] = [
  'jawata.formatter.profile',
  'jawata.annotation.processing',
  'jawataJava.runtimes',
];

/** One Java runtime as the editor declares it in jawataJava.runtimes. */
export interface EngineRuntime {
  name: string;
  path: string;
  default?: boolean;
}

/** Answers what the editor's configuration holds for a full dotted key, or undefined. */
export type SettingReader = (key: string) => unknown;

/** The part of the language client this module needs: one notification sender. */
export interface NotificationClient {
  sendNotification(method: string, params?: unknown): Promise<void>;
}

/**
 * Builds the nested settings message with all three keys always present.
 *
 * @param read answers the editor's value for a full key
 * @returns the message object sent as the params of workspace/didChangeConfiguration
 */
export function engineSettingsOf(read: SettingReader): { settings: Record<string, unknown> } {
  const profile = read('jawata.formatter.profile');
  const processing = read('jawata.annotation.processing');
  const runtimes = read('jawataJava.runtimes');
  return {
    settings: {
      jawata: {
        formatter: { profile: typeof profile === 'string' ? profile : '' },
        annotation: { processing: typeof processing === 'boolean' ? processing : false },
      },
      jawataJava: { runtimes: Array.isArray(runtimes) ? runtimes : [] },
    },
  };
}

/**
 * Sends the settings message once and never rejects.
 *
 * @param client the language client to send through
 * @param read answers the editor's value for a full key
 * @param log writes one line naming a failed send
 */
export function sendEngineSettings(
  client: NotificationClient,
  read: SettingReader,
  log: (line: string) => void,
): Promise<void> {
  return Promise.resolve()
    .then(() => client.sendNotification('workspace/didChangeConfiguration', engineSettingsOf(read)))
    .catch((error: unknown) => {
      log(`engine settings not sent: ${error instanceof Error ? error.message : String(error)}`);
    });
}

/**
 * Answers whether any of the three engine keys was affected by a configuration change.
 *
 * @param affects answers for one full key
 * @returns true when affects answers true for at least one of the three keys
 */
export function engineSettingsChanged(affects: (key: string) => boolean): boolean {
  return ENGINE_SETTING_KEYS.some((key) => affects(key));
}
