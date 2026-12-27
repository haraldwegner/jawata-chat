/**
 * A hire card as the engine sends it in `_meta['jawata/hire']`: the plan, the seat it runs, the plan of the hire that hired it (absent for a
 * root), and its state.
 */
export interface HireCard {
  planId: string;
  seat: string;
  parentPlanId?: string;
  state: string;
}

const STARTED_OR_ENDED_WELL = ['running', 'compacting', 'stalled', 'done'];
const ENDED = ['done', 'failed', 'refused'];
const UNSUCCESSFUL = ['failed', 'refused'];

/**
 * The seats whose notice (`jawata/loadError`, kept per seat or `main`) the arriving card releases (ruling 42: a notice leaves with its hires).
 * Two cases release a seat, and nothing else does:
 *  (a) the card is of seat S and its state is running, compacting, stalled or done: S's job is retried, runs, or ended well;
 *  (b) the card is of a lead that has ended (done, failed or refused), and a hire seen before it with state failed or refused named that lead
 *      as its parent: the seat of that failed hire is handled, so its notice leaves.
 * A card of seat S that failed or was refused never releases S. `seen` is the hire cards the caller has seen before this one; the function keeps
 * no state of its own, so the view state and the status bar can each pass their own memory of cards.
 */
export function noticeSeatsReleasedBy(card: HireCard, seen: readonly HireCard[]): string[] {
  const released = new Set<string>();
  if (STARTED_OR_ENDED_WELL.includes(card.state)) { released.add(card.seat); }
  if (ENDED.includes(card.state)) {
    for (const earlier of seen) {
      if (UNSUCCESSFUL.includes(earlier.state) && earlier.parentPlanId === card.planId) { released.add(earlier.seat); }
    }
  }
  return [...released];
}
