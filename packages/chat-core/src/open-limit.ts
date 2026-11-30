/**
 * 28h-bugfixes 1a M8: an open never waits without limit. What the agent was asked while a conversation is being opened (its start, its new
 * session, the first sign of a loaded one) has this long to answer; waiting on a person, such as for a login, has none.
 */
export const OPEN_LIMIT_MS = 10_000;

/** The agent did not answer an open in time. */
export class NoAnswer extends Error {
  constructor(ms: number, waited = 'within') {
    const seconds = Math.max(1, Math.round(ms / 1000));
    super(`the agent did not answer: nothing arrived ${waited} ${seconds} second${seconds === 1 ? '' : 's'}`);
    this.name = 'NoAnswer';
  }
}

/** `asked`, or {@link NoAnswer} once `ms` have passed; an answer that comes later changes nothing. */
export function withinLimit<T>(asked: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new NoAnswer(ms)), ms);
    asked.then(
      answer => { clearTimeout(timer); resolve(answer); },
      (e: unknown) => { clearTimeout(timer); reject(e); },
    );
  });
}
