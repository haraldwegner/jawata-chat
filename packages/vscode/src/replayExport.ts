/**
 * Decides whether activate hands the chat api out to its caller.
 *
 * The jawata-ide replay run needs the screens owners in a production-mode window, so the variable JAWATA_SCREENS_REPLAY_OUT is read
 * only for that replay: a window without it hands out nothing, as before.
 *
 * @param testMode true in the editor's test mode
 * @param env the process environment
 * @param api the api object activate would hand out
 * @returns api when testMode is true or JAWATA_SCREENS_REPLAY_OUT is a non-empty string; otherwise undefined
 */
export function apiFor<T>(testMode: boolean, env: Readonly<Record<string, string | undefined>>, api: T): T | undefined {
  if (testMode || (env.JAWATA_SCREENS_REPLAY_OUT ?? '') !== '') {
    return api;
  }
  return undefined;
}
