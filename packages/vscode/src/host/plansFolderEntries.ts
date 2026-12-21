/** The one command the entries send to the engine: a name and its arguments. */
interface EntryCommand { name: string; arguments: unknown }

/** The engine's answer to a command: ok with an optional sentence to show, or refused with the engine's reason. */
interface EntryResult { ok: boolean; refused?: string; said?: string }

/** The plans folder as the entries name it: the folder given, and the refusal the engine gave (null when it moved). */
export interface PlansFolderNamed { path: string; refusal: string | null }

/**
 * What the two right-click entries need from the editor. `confirm` answers true only when the person pressed the button; Cancel and
 * dismissing answer false. `tellStudio` starts the studio with the folder and is awaited before the engine is asked.
 */
export interface EntryDeps {
  confirm(question: string, button: string): PromiseLike<boolean>;
  say(message: string): void;
  command(command: EntryCommand): PromiseLike<EntryResult>;
  tellStudio(folder: string): void | PromiseLike<void>;
  /** Tells the project page the answer of the move, so it can say a refusal beside a folder already named. */
  tellPage(answer: PlansFolderNamed): void;
}

/** The last segment of a path, with either slash. */
function lastSegment(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(p => p !== '');
  return parts[parts.length - 1] ?? path;
}

/**
 * The one function that names the plans folder: the studio is told first, then the engine is asked. Both the right-click entry and the
 * folder chooser end here, so they end in the same engine call. The engine's sentence (or its refusal) is said once.
 */
export async function nameThePlansFolder(deps: EntryDeps, folder: string): Promise<PlansFolderNamed> {
  await deps.tellStudio(folder);
  const result = await deps.command({ name: 'use_plans_folder', arguments: { path: folder } });
  let answer: PlansFolderNamed;
  if (result.ok) {
    if (result.said) { deps.say(result.said); }
    answer = { path: folder, refusal: null };
  } else {
    const refusal = result.refused ?? '';
    deps.say(refusal);
    answer = { path: folder, refusal };
  }
  deps.tellPage(answer);
  return answer;
}

/** The right-click entry "Use as plans folder": asks first, and only on Confirm names the folder. */
export async function useAsPlansFolder(deps: EntryDeps, folder: string): Promise<void> {
  const confirmed = await deps.confirm(`Use ${lastSegment(folder)} as the plans folder? The record of your sprints moves there.`, 'Use as plans folder');
  if (!confirmed) { return; }
  await nameThePlansFolder(deps, folder);
}

/** The right-click entry "Start a sprint": asks first, then sends the document to the engine, which decides whether it is inside the plans folder and says its refusal. */
export async function startSprint(deps: EntryDeps, path: string): Promise<void> {
  const confirmed = await deps.confirm(`Start a sprint from ${lastSegment(path)}?`, 'Start a sprint');
  if (!confirmed) { return; }
  const result = await deps.command({ name: 'start_sprint', arguments: { document: path } });
  if (!result.ok) { deps.say(result.refused ?? ''); }
}
