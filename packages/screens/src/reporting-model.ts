/**
 * What the Reporting screen says, worked out from what the host read: a function of the data alone, so every sentence the person reads can be
 * tested without a browser.
 */

/** A failure shape is worth reporting from this many repeats, while nobody has filed it. The screen's mouseover says the same number. */
export const WORTH_REPORTING_AT = 3;

/** One kind of failure the engine recorded. */
export interface FailureShape {
  readonly shape: string;
  readonly count: number;
  readonly posted: boolean;
}

/** How the knowledge store answered the host's reading. */
export interface StoreReading {
  readonly health: 'healthy' | 'slow' | 'unavailable' | 'unknown';
  readonly millis: number;
  /** Why the store is slow or not answering, in the host's words; absent when it is neither. */
  readonly why?: string;
  /** Slower than this, a store counts as slow. */
  readonly slowAboveMillis?: number;
}

/** What the host answers for the failure recording. */
export interface FieldStatus {
  readonly pile: { readonly shapes: readonly FailureShape[]; readonly silenced: boolean };
  readonly store: StoreReading;
}

/** The sentences of the screen. */
export interface ReportingView {
  readonly needsALook: boolean;
  readonly verdict: string;
  /** Why the store needs a look, said beside the verdict; empty when it needs none. */
  readonly caveat: string;
  readonly totals: string;
  readonly shapes: readonly FailureShape[];
  readonly silenced: boolean;
}

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

function storeInASentence(store: StoreReading): string {
  switch (store.health) {
    case 'healthy': return `Knowledge store answering${store.millis > 0 ? ` (${store.millis} ms)` : ''}.`;
    case 'slow': return 'Knowledge store slow.';
    case 'unavailable': return 'Knowledge store not answering.';
    default: return 'Knowledge store not checked yet.';
  }
}

/** The studio's caveat for a slow or silent store, less the workspace it names: inside Eclipse there is one. */
function storeCaveat(store: StoreReading): string {
  if ((store.health !== 'slow' && store.health !== 'unavailable') || !store.why) { return ''; }
  return store.health === 'slow' && store.slowAboveMillis ? `${store.why} (over ${store.slowAboveMillis} ms)` : store.why;
}

/** One project of a workspace, as the engine's resolution reading answers it: how many dependencies it could not resolve, and whether it can be read. */
export interface ProjectResolution {
  readonly projectKey: string;
  readonly projectPath: string;
  readonly unresolved: number;
  /** False when the project cannot be read at all, which is worse than unresolved dependencies. */
  readonly healthy: boolean;
  readonly problem?: string | null;
  readonly remedy?: string | null;
}

/** One workspace of the engine's resolution reading, with its projects. */
export interface WorkspaceResolution {
  readonly workspace: string;
  readonly reachable: boolean;
  /** False when a project of the workspace cannot be read, so every whole-workspace answer is incomplete. */
  readonly healthy: boolean;
  readonly warning?: string | null;
  readonly projects: readonly ProjectResolution[];
}

/** A project that needs attention, with the workspace it belongs to. */
export interface ProjectNeedingAttention extends ProjectResolution {
  readonly workspace: string;
}

/** The projects that need attention, and the reachable workspaces that cannot be read in full (their warnings are shown with the projects). */
export interface AttentionFromResolution {
  readonly projects: readonly ProjectNeedingAttention[];
  readonly unreadable: readonly WorkspaceResolution[];
}

/** Every workspace's projects, each with its workspace, and the reachable workspaces that are not healthy: what the Svelte copy's fold lists. */
export function attentionFromResolution(resolution: readonly WorkspaceResolution[]): AttentionFromResolution {
  return {
    projects: resolution.flatMap(one => one.projects.map(project => ({ ...project, workspace: one.workspace }))),
    unreadable: resolution.filter(one => one.reachable && !one.healthy),
  };
}

/** Works out the screen's sentences, the list most repeated first. The second argument is how many projects need attention, from the resolution reading. */
export function reportingView(status: FieldStatus, projectsNeedingAttention = 0): ReportingView {
  const shapes = [...status.pile.shapes].sort((a, b) => b.count - a.count);
  const toReport = shapes.filter(one => !one.posted && one.count >= WORTH_REPORTING_AT).length;
  const filed = shapes.filter(one => one.posted).length;
  // Going silent takes failures out of what needs a look: this line is the one reminder a host of these screens shows. The totals and the
  // list below still say everything.
  const attention = [
    toReport > 0 && !status.pile.silenced ? `${plural(toReport, 'failure shape')} worth reporting` : '',
    status.store.health === 'slow' ? 'the knowledge store is slow' : '',
    status.store.health === 'unavailable' ? 'the knowledge store is not answering' : '',
    projectsNeedingAttention > 0 ? `${plural(projectsNeedingAttention, 'project')} need attention` : '',
  ].filter(entry => entry !== '');
  return {
    needsALook: attention.length > 0,
    verdict: attention.length > 0 ? `Needs a look: ${attention.join(' · ')}` : `Nothing needs a look. ${storeInASentence(status.store)}`,
    caveat: storeCaveat(status.store),
    totals: `${plural(shapes.length, 'failure shape')} recorded · ${filed} filed · ${toReport} still to report`,
    shapes,
    silenced: status.pile.silenced,
  };
}
