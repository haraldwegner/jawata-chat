/**
 * Decides whether activate hands the chat api out to its caller: in the editor's test mode only. A production window hands out nothing,
 * whatever its environment holds, so no other extension loaded beside this one reaches the chat, the session manager, the host or the
 * screens owners.
 *
 * @param testMode true in the editor's test mode
 * @param api the api object activate would hand out
 * @returns api when testMode is true; otherwise undefined
 */
export function apiFor<T>(testMode: boolean, api: T): T | undefined {
  return testMode ? api : undefined;
}
