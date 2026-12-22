// The title bar's refresh and import actions, over injected deps: the editor is not imported here, so the plain tests run without a host.
// The extension passes in the plans folder the engine named, the command sender, the confirm, the snapshot reader and the context-key setter.

/** One person command as the engine takes it; the extension casts the project source's command to this when it passes it in. */
interface TitleBarCommand {
  name: 'give_order';
  arguments: { kind: 'REFRESH' | 'IMPORT'; subject: string };
}

export interface TitleBarDeps {
  /** The folder the engine last named as the plans folder, or null while none is named. */
  plansFolder(): string | null;
  /** Sends one person command to the engine. */
  command(c: TitleBarCommand): PromiseLike<unknown> | void;
  /** Asks the person a question with one button; resolves true when the button is chosen. */
  confirm(question: string, button: string): PromiseLike<boolean>;
  /** Reads the engine's snapshot; the refresh state is used here. */
  snapshot(): PromiseLike<{ refresh?: { state?: string } | null }>;
  /** Sets whether the refresh icon spins. */
  setRefreshRunning(running: boolean): void;
}

/** The title bar's refresh icon: sends the refresh order for the plans folder; nothing is sent while no plans folder is named. */
export function refreshProjectNow(deps: TitleBarDeps): void {
  const plansFolderNow = deps.plansFolder();
  if (plansFolderNow === null || plansFolderNow === '') { return; }
  void deps.command({ name: 'give_order', arguments: { kind: 'REFRESH', subject: plansFolderNow } });
}

/** Import existing sprints… of the title bar's ⋯: it asks first; nothing is sent on Cancel. */
export async function importExistingSprintsNow(deps: TitleBarDeps): Promise<void> {
  const confirmed = await deps.confirm('Import the existing sprints of this project?', 'Import');
  if (!confirmed) { return; }
  void deps.command({ name: 'give_order', arguments: { kind: 'IMPORT', subject: deps.plansFolder() ?? '' } });
}

/** The icon spins while the refresh order is waiting or running: the flag follows every snapshot read; a failed read sets nothing. */
export function readRefreshRunning(deps: TitleBarDeps): void {
  deps.snapshot().then(
    s => {
      const state = s.refresh?.state;
      deps.setRefreshRunning(state === 'waiting' || state === 'running');
    },
    () => { /* the page says it */ },
  );
}
