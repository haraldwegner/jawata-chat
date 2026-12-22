// The marks view of the project page: the engine's per-path marks, as VS Code's file decorations. No 'vscode' import: the host
// wires it in extension.ts, and the plain tests run it against stand-ins.
import type { PathMark, PathMarkWord } from '@jawata/project-view';
import { realPlace } from './realPlace.js';

/** The badge and the theme colour each mark shows: the colours are near the studio's red, yellow, green and grey. */
const MARK_LOOK: Record<PathMarkWord, { badge: string; colour: string }> = {
  REFUSED: { badge: '✗', colour: 'list.errorForeground' },
  WAITS: { badge: '☞', colour: 'list.warningForeground' },
  RUNNING: { badge: '⌛', colour: 'testing.iconPassed' },
  BREAK: { badge: '☕', colour: 'descriptionForeground' },
  DONE: { badge: '✓', colour: 'gitDecoration.addedResourceForeground' },
};

export interface MarkDecoration { badge: string; colour: string; tooltip: string; propagate: boolean }

function sameRow(a: PathMark, b: PathMark): boolean {
  return a.mark === b.mark && a.meaning === b.meaning && a.propagate === b.propagate;
}

export class PathMarksView {
  private rows = new Map<string, PathMark>();

  constructor(private readonly fire: (paths: string[]) => void) {}

  /** Replaces the held rows; fires once with the paths whose row was added, removed or changed. */
  update(marks: readonly PathMark[]): void {
    const next = new Map<string, PathMark>();
    for (const m of marks) { next.set(realPlace(m.path), m); }
    const changed: string[] = [];
    for (const [key, m] of next) {
      const before = this.rows.get(key);
      if (!before || !sameRow(before, m)) { changed.push(m.path); }
    }
    for (const [key, before] of this.rows) {
      if (!next.has(key)) { changed.push(before.path); }
    }
    this.rows = next;
    if (changed.length > 0) { this.fire(changed); }
  }

  decorationFor(path: string): MarkDecoration | undefined {
    const row = this.rows.get(realPlace(path));
    if (!row) { return undefined; }
    const look = MARK_LOOK[row.mark];
    return { badge: look.badge, colour: look.colour, tooltip: row.meaning, propagate: row.propagate };
  }
}

export interface MarksSource {
  snapshot(): Promise<{ marks: readonly PathMark[]; plansFolder: string | null }>;
  onChanged(listener: () => void): () => void;
}

/** Reads the snapshot now and after each news; a rejected read is ignored (the page says it). */
export function followMarks(
  source: MarksSource,
  view: PathMarksView,
  onPlansFolder?: (folder: string | null) => void,
): { dispose(): void } {
  let closed = false;
  const read = (): void => {
    source.snapshot().then(
      snap => {
        if (closed) { return; }
        view.update(snap.marks);
        onPlansFolder?.(snap.plansFolder);
      },
      () => { /* the page says it */ },
    );
  };
  read();
  const off = source.onChanged(read);
  return {
    dispose(): void {
      closed = true;
      off();
    },
  };
}
