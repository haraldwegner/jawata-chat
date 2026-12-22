// The record file's watcher: a change of the record file makes the project page ask the engine again. No 'vscode' import: the host
// wires the file watcher in extension.ts, and the plain tests run this module against stand-ins.

/** The design's name of the record file (ARCHITECTURE-28i-r1.1-pm.md line 77); the snapshot names no record file. */
const RECORD_FILE_NAME = 'project-control.json';

export interface RecordWatcherDeps {
  watch(file: string, onChange: () => void): { dispose(): void };
  changed(): void;
}

/** A folder with its trailing separators taken off, so the same folder compares equal whether or not it was written with one. */
const bare = (folder: string): string => folder.replace(/[\\/]+$/, '');

export function createRecordWatcher(deps: RecordWatcherDeps): { follow(plansFolder: string | null): void; dispose(): void } {
  let held: { dispose(): void } | null = null;
  let heldFolder: string | null = null;

  const drop = (): void => {
    held?.dispose();
    held = null;
    heldFolder = null;
  };

  return {
    follow(plansFolder: string | null): void {
      if (plansFolder === null) { drop(); return; }
      const folder = bare(plansFolder);
      if (held !== null && heldFolder === folder) { return; }
      drop();
      held = deps.watch(`${folder}/${RECORD_FILE_NAME}`, () => deps.changed());
      heldFolder = folder;
    },
    dispose(): void { drop(); },
  };
}
