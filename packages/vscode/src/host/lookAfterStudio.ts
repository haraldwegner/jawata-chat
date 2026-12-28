import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AgentConfigEntry } from '@jawata/chat-core';
import { addressOf, editorFoldersOf, editorNameOf, keyOf, StudioStart, toldToThePerson, type Ask, type StudioOutcome, type StudioSetting } from '@jawata/studio-start';
import { log } from '../utils/Logger';

/** The name this editor window is known to the studio by, so it keeps one list of folders per window (audit 2026-11-20). */
export function windowName(): string {
  return vscode.env.sessionId;
}

/**
 * Hands the window's folders to the studio again whenever they change (his word 2026-11-20): the studio writes them where the engine reads its
 * access on every call, so a folder the window opens is reached by jawata's agents at once and one it closes is not, whether the engine was
 * started before the editor or after. An earlier answer for the same folders is not reused (audit 2026-11-20, bug A), and a window left with
 * no folder is forgotten. The disposable stops it.
 */
export function handOnEveryFolderChange(
  studio: StudioStart,
  changed: vscode.Event<vscode.WorkspaceFoldersChangeEvent> = vscode.workspace.onDidChangeWorkspaceFolders,
  look: (studio: StudioStart, folders: readonly string[], ask: Ask) => Promise<StudioOutcome> = (s, f, ask) => lookAfterStudio(s, f, log, ask),
  folders: () => string[] = windowFolders,
  forget: (studio: StudioStart) => Promise<void> = forgetWindow,
): vscode.Disposable {
  return changed(() => {
    const now = folders();
    void (now.length === 0 ? forget(studio) : look(studio, now, { again: true, window: windowName() }));
  });
}

/** One watch of one project marker: its create events, and the disposal that stops it. */
interface ProjectMarkerWatch {
  readonly onDidCreate: vscode.Event<vscode.Uri>;
  dispose(): void;
}

/**
 * One watch of one project-marker glob, made by the factory (the editor's file-system watcher by default), creates only.
 * @internal read by the editor tests only (src/test/projectMarker.test.ts); the production check of unused exports does not read tests
 */
export function createMarkerWatch(
  marker: string,
  factory: (glob: string, ignoreCreateEvents: boolean, ignoreChangeEvents: boolean, ignoreDeleteEvents: boolean) => ProjectMarkerWatch =
    (glob, ignoreCreate, ignoreChange, ignoreDelete) => vscode.workspace.createFileSystemWatcher(glob, ignoreCreate, ignoreChange, ignoreDelete),
): ProjectMarkerWatch {
  return factory(marker, false, true, true);
}

/** The longest a look waits after the first create of a burst, however long the creates keep coming. */
const MARKER_CEILING_MS = 10000;

/** The most directory entries one marker search looks at before it answers that a look is safe. */
const MARKER_ENTRY_BUDGET = 5000;

/** The file-system reads a marker search makes; the editor's own file system by default. */
interface MarkerIo {
  stat(path: string): Promise<{ isDirectory(): boolean }>;
  readdir(path: string): Promise<{ name: string; isDirectory(): boolean }[]>;
}

/** What a marker search may be given: its reads, its entry budget and the paths the watcher excludes. */
interface MarkerSearch {
  io?: MarkerIo;
  budget?: number;
  excluded?: (fullPath: string) => boolean;
}

/** The editor's own file system, which a marker search reads by default. */
const realIo: MarkerIo = {
  stat: p => fs.promises.stat(p),
  readdir: p => fs.promises.readdir(p, { withFileTypes: true }),
};

/** The deepest folder a marker search enters, counted from the folder it was given as 1. */
const MARKER_DEPTH = 8;

/** The editor's watcher exclusions, the keys whose value is true; none when the setting is absent. */
function editorWatcherExcludes(): Record<string, boolean> {
  return vscode.workspace.getConfiguration('files').get<Record<string, boolean>>('watcherExclude') ?? {};
}

/** The regular-expression body of one glob over a full path with `/` separators: `**` any segments, `*` and `?` within one, `{a,b}` alternatives. */
function globBody(glob: string): string {
  let out = '';
  let i = 0;
  while (i < glob.length) {
    if (glob.startsWith('**/', i)) { out += '(?:.*/)?'; i += 3; }
    else if (glob.startsWith('/**', i) && i + 3 === glob.length) { out += '(?:/.*)?'; i += 3; }
    else if (glob.startsWith('**', i)) { out += '.*'; i += 2; }
    else if (glob[i] === '*') { out += '[^/]*'; i++; }
    else if (glob[i] === '?') { out += '[^/]'; i++; }
    else if (glob[i] === '{' && glob.indexOf('}', i) > i) {
      const close = glob.indexOf('}', i);
      out += '(?:' + glob.slice(i + 1, close).split(',').map(globBody).join('|') + ')';
      i = close + 1;
    }
    else { out += glob[i].replace(/[.+^${}()|[\]\\]/g, '\\$&'); i++; }
  }
  return out;
}

/** One exclusion glob as a whole-path expression; a glob not starting with a double star or a slash is taken as if it started with a double star. */
function globRegExp(glob: string): RegExp {
  const anchored = glob.startsWith('**/') || glob.startsWith('/') ? glob : '**/' + glob;
  return new RegExp('^' + globBody(anchored) + '$');
}

/**
 * Whether the editor's watcher excludes a full path. Given patterns, those are the globs (only the ones whose value is true count); with none
 * given, the editor's `files.watcherExclude` setting is read now. The check is on the full path with `/` separators.
 * @internal read by the editor tests only (src/test/projectMarker.test.ts); the production check of unused exports does not read tests
 */
export function watcherExcluded(patterns?: Record<string, boolean>): (fullPath: string) => boolean {
  const globs = Object.entries(patterns ?? editorWatcherExcludes()).filter(([, on]) => on === true).map(([glob]) => globRegExp(glob));
  return fullPath => {
    const slashed = fullPath.split(path.sep).join('/');
    return globs.some(glob => glob.test(slashed));
  };
}

/**
 * Whether the path is a folder that holds one of the markers, or a file that is one itself. A marker is a glob of the form double star, slash,
 * tail: an entry matches when its full path, with `/` separators, equals the tail or ends with a slash and the tail; a marker without the double
 * star matches by exact equality of the full path. The folder is searched breadth-first to a depth of MARKER_DEPTH: each folder taken from the queue
 * is listed with one read and its entries are checked as markers before any of its sub-folders is queued; the entries looked at are counted,
 * and when the count reaches the budget the answer is true, since a look is then safe. Paths the editor's files.watcherExclude setting excludes
 * are neither checked, entered nor counted. An error on the folder answers false, an error on a sub-folder skips that sub-folder.
 * @internal read by the editor tests only (src/test/projectMarker.test.ts); the production check of unused exports does not read tests
 */
export async function folderHoldsMarker(folder: string, markers: readonly string[], options: MarkerSearch = {}): Promise<boolean> {
  const matches = (full: string): boolean => {
    const slashed = full.split(path.sep).join('/');
    return markers.some(marker => marker.startsWith('**/')
      ? slashed === marker.slice(3) || slashed.endsWith('/' + marker.slice(3))
      : slashed === marker);
  };
  const io = options.io ?? realIo;
  const budget = options.budget ?? MARKER_ENTRY_BUDGET;
  const excluded = options.excluded ?? watcherExcluded();
  try {
    if (!(await io.stat(folder)).isDirectory()) { return matches(folder); }
    if (matches(folder)) { return true; }
    const queue: { dir: string; depth: number }[] = [{ dir: folder, depth: 1 }];
    let looked = 0;
    for (let next = 0; next < queue.length; next++) {
      const { dir, depth } = queue[next];
      let listing: { name: string; isDirectory(): boolean }[];
      try {
        listing = await io.readdir(dir);
      } catch {
        if (next === 0) { return false; }
        continue;
      }
      const entries = listing.filter(entry => !excluded(path.join(dir, entry.name)));
      if (entries.some(entry => matches(path.join(dir, entry.name)))) { return true; }
      looked += entries.length;
      if (looked >= budget) { return true; }
      if (depth < MARKER_DEPTH) {
        for (const entry of entries) {
          if (entry.isDirectory()) { queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 }); }
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Hands the window to the studio again when a project marker is created in it, so a project made after the editor opened is reached at once.
 * One watch on every create under the window (the catch-all glob of every path) is the only trigger: a create the editor's files.watcherExclude excludes is
 * ignored, and the others are kept as pending paths, the top-most only. The decision is taken from the disk when the quiet period runs out
 * (holdsMarker asked of each pending path until one holds a marker), and a burst of creates gives one look at most MARKER_CEILING_MS after its
 * first create, however long the creates keep coming. The exclusion is read when the watch is installed and again at every fire, and the same reading filters the arrivals and the search. At most one decision is in flight, and it ends when its look has settled; a burst that arrives meanwhile is decided when it ends. A burst of more than MARKER_ENTRY_BUDGET separate paths is not searched, it gives a look. The disposable stops the watch, the timer and any look still deciding.
 * @internal read by the editor tests only (src/test/projectMarker.test.ts); the production check of unused exports does not read tests
 */
export function handOnEveryProjectMarker(
  studio: StudioStart,
  markers: readonly string[],
  watch: () => ProjectMarkerWatch = () => createMarkerWatch('**/*'),
  look: (studio: StudioStart, folders: readonly string[], ask: Ask) => Promise<StudioOutcome> = (s, f, ask) => lookAfterStudio(s, f, log, ask),
  folders: () => string[] = windowFolders,
  quietMs = 1500,
  ceilingMs = MARKER_CEILING_MS,
  holdsMarker: (folder: string, markers: readonly string[], options?: MarkerSearch) => Promise<boolean> = folderHoldsMarker,
  excluded?: (fullPath: string) => boolean,
): vscode.Disposable {
  if (markers.length === 0) { return new vscode.Disposable(() => { /* nothing was watched */ }); }
  let pending: string[] = [];
  let exclusion = excluded ?? watcherExcluded();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let burstStart = 0;
  let disposed = false;
  let overflowed = false;
  const addPending = (created: string): void => {
    if (pending.some(p => created === p || created.startsWith(p + path.sep))) { return; }
    pending = pending.filter(p => !p.startsWith(created + path.sep));
    if (pending.length >= MARKER_ENTRY_BUDGET) { overflowed = true; return; }
    pending.push(created);
  };
  let inFlight = false;
  const decide = async (taken: string[], overflow: boolean): Promise<void> => {
    try {
      if (overflow) {
        if (disposed) { return; }
        const now = folders();
        if (now.length > 0) { await look(studio, now, { again: true, window: windowName() }); }
        return;
      }
      for (const p of taken) {
        if (disposed) { return; }
        if (await holdsMarker(p, markers, { excluded: exclusion })) {
          if (disposed) { return; }
          const now = folders();
          if (now.length > 0) { await look(studio, now, { again: true, window: windowName() }); }
          return;
        }
      }
    } catch {
      // the look reports its own failure
    } finally {
      inFlight = false;
      if (!disposed && pending.length > 0) { fire(); }
    }
  };
  const fire = (): void => {
    timer = undefined;
    if (inFlight) { return; }
    exclusion = excluded ?? watcherExcluded();
    const taken = pending;
    const overflow = overflowed;
    pending = [];
    overflowed = false;
    inFlight = true;
    void decide(taken, overflow);
  };
  const schedule = (): void => {
    const now = Date.now();
    if (timer === undefined) { burstStart = now; } else { clearTimeout(timer); }
    timer = setTimeout(fire, Math.max(0, Math.min(quietMs, burstStart + ceilingMs - now)));
  };
  const one = watch();
  const listener = one.onDidCreate(uri => {
    if (disposed) { return; }
    const created = uri.fsPath;
    if (exclusion(created)) { return; }
    addPending(created);
    schedule();
  });
  return new vscode.Disposable(() => {
    disposed = true;
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    pending = [];
    overflowed = false;
    listener.dispose();
    one.dispose();
  });
}

/** The listeners of every outcome a look gives back, in the order they were registered. */
const outcomeListeners = new Set<(outcome: StudioOutcome) => void>();

/**
 * Listens to every outcome a look gives back; the disposable stops it.
 * @internal read by the editor tests only (src/test/projectMarker.test.ts); the production check of unused exports does not read tests
 */
export function onEveryOutcome(listener: (outcome: StudioOutcome) => void): vscode.Disposable {
  outcomeListeners.add(listener);
  return new vscode.Disposable(() => { outcomeListeners.delete(listener); });
}

/**
 * The project-marker watch follows the latest list of markers an outcome names: a list that differs from the installed one, as a whole and in
 * order, disposes the installed watch and installs again for the new list; an outcome without markers, or with an empty list, changes nothing.
 * The disposable stops the subscription and the latest watch.
 */
export function handOnEveryProjectMarkerOnce(
  studio: StudioStart,
  subscribe: (listener: (outcome: StudioOutcome) => void) => vscode.Disposable = onEveryOutcome,
  watchOne: (studio: StudioStart, markers: readonly string[]) => vscode.Disposable = (s, m) => handOnEveryProjectMarker(s, m),
): vscode.Disposable {
  let installed: vscode.Disposable | undefined;
  let installedFor: readonly string[] = [];
  const subscription = subscribe(outcome => {
    const markers = outcome.projectMarkers;
    if (markers === undefined || markers.length === 0) { return; }
    if (installed !== undefined && installedFor.length === markers.length && installedFor.every((marker, i) => marker === markers[i])) { return; }
    installed?.dispose();
    installedFor = [...markers];
    installed = watchOne(studio, markers);
  });
  return new vscode.Disposable(() => {
    subscription.dispose();
    installed?.dispose();
    installed = undefined;
  });
}

/** Tells the studio this window holds no folder any more (it closed, or its last folder went), so its agents stop reaching them. */
export function forgetWindow(studio: StudioStart): Promise<void> {
  return studio.forget(vscode.workspace.getConfiguration('jawataChat').get<StudioSetting>('studio'), windowName());
}

/** Starts the studio for this window with the plans folder the person chose on the project page; not awaited, the page does not wait for the studio. */
export function launchWithPlansFolder(studio: StudioStart, folder: string): void {
  void lookAfterStudio(studio, windowFolders(), log, { again: true, window: windowName(), plansFolder: folder });
}

/** The folders the window has open (the ones on disk), by their real paths. */
export function windowFolders(): string[] {
  return editorFoldersOf((vscode.workspace.workspaceFolders ?? []).filter(folder => folder.uri.scheme === 'file').map(folder => folder.uri.fsPath));
}

/** The file of the window's workspace (its real path) when the window has one, else nothing: the studio keeps it for the click that brings this window to the front. */
export function windowWorkspaceFile(): string | undefined {
  const file = vscode.workspace.workspaceFile;
  return file !== undefined && file.scheme === 'file' ? file.fsPath : undefined;
}

/** The outcomes whose studio message has been shown, so the same outcome (the studio's cache hands it back) is not shown again. */
const shownOutcomes = new WeakSet<StudioOutcome>();

/**
 * At activation: reads the engine address from the agent setting and the studio from `jawataChat.studio`, hands the window's folders to the
 * studio when the setting carries `handoffDir` (the studio then says which engine this window uses, see {@link StudioStart.ensure}), and
 * otherwise has the studio started if the service does not answer. Says in the log what it found, and tells the person when the studio was
 * needed and could not be brought up. Never rejects, so the chat goes on as it did before whatever happened. The outcome may carry the
 * engine's key: it is not written down here, only handed to whoever starts the agent.
 */
export async function lookAfterStudio(studio: StudioStart, folders: readonly string[] = windowFolders(), write: (line: string) => void = log,
  ask: Ask = { window: windowName() }, inform: (text: string) => void = text => { void vscode.window.showInformationMessage(text); }): Promise<StudioOutcome> {
  const config = vscode.workspace.getConfiguration('jawataChat');
  const agent = config.get<AgentConfigEntry>('agent');
  const outcome = await studio.ensure(addressOf(agent), config.get<StudioSetting>('studio'), folders, { ...ask, key: keyOf(agent), editorName: editorNameOf(vscode.workspace.name, vscode.workspace.workspaceFile?.fsPath), workspaceFile: windowWorkspaceFile() });
  write(`studio: ${outcome.kind}: ${outcome.why}`);
  if (outcome.kind === 'ready' && outcome.message && !shownOutcomes.has(outcome)) {
    shownOutcomes.add(outcome);
    inform(`jawata chat: ${outcome.message}`);
  }
  if (toldToThePerson(outcome)) { void vscode.window.showWarningMessage(`jawata chat: ${outcome.why}`); }
  for (const listener of [...outcomeListeners]) {
    try { listener(outcome); } catch (error) { log(`a listener of the studio outcome failed: ${String(error)}`); }
  }
  return outcome;
}
