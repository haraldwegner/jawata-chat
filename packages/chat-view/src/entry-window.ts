import type { ViewState } from '@jawata/chat-core/view';

type Entry = ViewState['entries'][number];

/**
 * How many of the newest entries the chat page draws at first, and how many older ones each load adds (28i nr-f3). The page drew every entry
 * of the conversation, and a long conversation blocked the page for seconds (5000 turns: 4.8 s); the state keeps all of them, only the drawing
 * is limited.
 */
export const PAGE_ENTRIES = 100;

/** An answer's tool call that has not finished: the answer is still working, so it is drawn whatever its place (the person watches it). */
const runningStatus = (status: string): boolean => status === 'pending' || status === 'in_progress';

/** An entry still being worked on: an answer that has not ended, or one with a tool call still running. */
const isWorking = (entry: Entry): boolean => {
  if (entry.kind !== 'turn') { return false; }
  if (!entry.turn.ended) { return true; }
  return entry.turn.parts.some(part => part.kind === 'tool' && runningStatus(part.tool.status));
};

/**
 * The absolute indexes of the entries the page draws, in order: the newest `PAGE_ENTRIES + extra`, plus any older entry that is still
 * working or is pinned (open or selected by the person, see Messages). Indexes are positions in the whole conversation, so a React key
 * built from one stays the same when older entries are added above it.
 */
export function drawnIndices(entries: readonly Entry[], extra: number, pinned: ReadonlySet<number>): number[] {
  const first = Math.max(0, entries.length - (PAGE_ENTRIES + extra));
  const drawn: number[] = [];
  for (let i = 0; i < entries.length; i++) {
    if (i >= first || pinned.has(i) || isWorking(entries[i])) { drawn.push(i); }
  }
  return drawn;
}
