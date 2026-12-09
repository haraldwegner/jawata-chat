/**
 * The reason an agent gave for an error it answered with. An agent whose handler throws a plain Error is answered by the protocol SDK as
 * 'Internal error', with the agent's own text in `data.details`; that text is the reason. Otherwise the reason is the error's message, or
 * the text of a thrown value that is not an Error.
 */
export function reasonOf(error: unknown): string {
  if (error && typeof error === 'object') {
    const data = (error as { data?: unknown }).data;
    if (data && typeof data === 'object') {
      const details = (data as { details?: unknown }).details;
      if (typeof details === 'string' && details.length > 0) { return details; }
    }
  }
  if (error instanceof Error) { return error.message; }
  return String(error);
}
