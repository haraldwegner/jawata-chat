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
  /** Reads the engine's snapshot; the refresh state and the engine's words for the import question are used here. */
  snapshot(): PromiseLike<{ refresh?: { state?: string } | null; orderWords?: { IMPORT?: unknown } | null }>;
  /** Sets whether the refresh icon spins. */
  setRefreshRunning(running: boolean): void;
  /** Opens a file or folder path in the editor. */
  open(path: string): void;
  /** Asks the person for a plans folder with the editor's folder chooser; resolves when the chooser closes, with null when cancelled. */
  choosePlansFolder(): PromiseLike<unknown>;
}

/** Open the plans folder of the title bar's folder entries: opens the named plans folder without its trailing slashes; nothing is opened while no plans folder is named. */
export function openPlansFolderNow(deps: TitleBarDeps): void {
  const plansFolderNow = deps.plansFolder();
  if (plansFolderNow === null || plansFolderNow === '') { return; }
  deps.open(plansFolderNow.replace(/[\\/]+$/, ''));
}

/** Change the plans folder… of the title bar's folder entries: asks the person for a folder through the editor's chooser; sends no command. */
export async function changePlansFolderNow(deps: TitleBarDeps): Promise<void> {
  await deps.choosePlansFolder();
}

/** Open the workflow file of the title bar's folder entries: opens project-control.json in the named plans folder; nothing is opened while no plans folder is named. */
export function openWorkflowFileNow(deps: TitleBarDeps): void {
  const plansFolderNow = deps.plansFolder();
  if (plansFolderNow === null || plansFolderNow === '') { return; }
  deps.open(`${plansFolderNow.replace(/[\\/]+$/, '')}/project-control.json`);
}

/** The title bar's refresh icon: sends the refresh order for the plans folder; nothing is sent while no plans folder is named. */
export function refreshProjectNow(deps: TitleBarDeps): void {
  const plansFolderNow = deps.plansFolder();
  if (plansFolderNow === null || plansFolderNow === '') { return; }
  void deps.command({ name: 'give_order', arguments: { kind: 'REFRESH', subject: plansFolderNow } });
}

/**
 * Import existing sprints… of the title bar's ⋯: it asks first, with the question the engine's snapshot gives in
 * orderWords.IMPORT when that is a text of at least one character; otherwise (or when the read fails) the old fixed sentence.
 * Nothing is sent on Cancel.
 */
export async function importExistingSprintsNow(deps: TitleBarDeps): Promise<void> {
  const question = await importQuestion(deps);
  const confirmed = await deps.confirm(question, 'Import');
  if (!confirmed) { return; }
  void deps.command({ name: 'give_order', arguments: { kind: 'IMPORT', subject: deps.plansFolder() ?? '' } });
}

/** The import question: the engine's words from the snapshot when they are a text, else the old fixed sentence; a failed read counts as no words. */
async function importQuestion(deps: TitleBarDeps): Promise<string> {
  try {
    const words = (await deps.snapshot()).orderWords?.IMPORT;
    if (typeof words === 'string' && words.length > 0) { return words; }
  } catch { /* the person is asked the old sentence */ }
  return 'Import the existing sprints of this project?';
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
