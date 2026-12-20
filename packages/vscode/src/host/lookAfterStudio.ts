import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AgentConfigEntry } from '@jawata/chat-core';
import { addressOf, editorFoldersOf, StudioStart, toldToThePerson, type Ask, type StudioOutcome, type StudioSetting } from '../studio';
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
export interface ProjectMarkerWatch {
  readonly onDidCreate: vscode.Event<vscode.Uri>;
  dispose(): void;
}

/** One watch of one project-marker glob, made by the factory (the editor's file-system watcher by default), creates only. */
export function createMarkerWatch(
  marker: string,
  factory: (glob: string, ignoreCreateEvents: boolean, ignoreChangeEvents: boolean, ignoreDeleteEvents: boolean) => ProjectMarkerWatch =
    (glob, ignoreCreate, ignoreChange, ignoreDelete) => vscode.workspace.createFileSystemWatcher(glob, ignoreCreate, ignoreChange, ignoreDelete),
): ProjectMarkerWatch {
  return factory(marker, false, true, true);
}

/**
 * Whether the folder, or anything under it to a depth of eight (not entering node_modules or .git), holds one of the markers. A marker is a glob
 * of the form double star, slash, tail: an entry matches when its path, relative to the parent of the folder, equals the tail or ends with a slash
 * and the tail. A marker without the double star matches by exact equality. Never throws: any file-system error answers false.
 */
export function folderHoldsMarker(folder: string, markers: readonly string[]): boolean {
  try {
    if (!fs.statSync(folder).isDirectory()) { return false; }
    const base = path.dirname(folder);
    const holds = (full: string): boolean => {
      const rel = path.relative(base, full).split(path.sep).join('/');
      return markers.some(marker => marker.startsWith('**/')
        ? rel === marker.slice(3) || rel.endsWith('/' + marker.slice(3))
        : rel === marker);
    };
    const walk = (dir: string, depth: number): boolean => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (holds(full)) { return true; }
        if (entry.isDirectory() && depth < 8 && entry.name !== 'node_modules' && entry.name !== '.git' && walk(full, depth + 1)) { return true; }
      }
      return false;
    };
    return holds(folder) || walk(folder, 1);
  } catch {
    return false;
  }
}

/**
 * Hands the window to the studio again when a project marker is created in it, so a project made after the editor opened is reached at once.
 * Each entry of the markers is a glob (the studio writes them so: a double star, a slash, then the file or folder name) and is watched as it is: the
 * glob alone selects what is watched, and a create on a watch gives a look. Creates within
 * the quiet period restart one timer, and the look runs once when it fires, not awaited. A folder created in the window is searched for the markers
 * when the quiet period runs out, because the editor's watcher gives only the folder's create for a tree made at once. The disposable stops every watch and the timer.
 */
export function handOnEveryProjectMarker(
  studio: StudioStart,
  markers: readonly string[],
  watch: (marker: string) => ProjectMarkerWatch = (marker) => createMarkerWatch(marker),
  look: (studio: StudioStart, folders: readonly string[], ask: Ask) => Promise<StudioOutcome> = (s, f, ask) => lookAfterStudio(s, f, log, ask),
  folders: () => string[] = windowFolders,
  quietMs = 1500,
  watchFolders: () => ProjectMarkerWatch = () => createMarkerWatch('**/*'),
  holdsMarker: (folder: string, markers: readonly string[]) => boolean = folderHoldsMarker,
): vscode.Disposable {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hit = false;
  const pending = new Set<string>();
  const restart = (): void => {
    if (timer !== undefined) { clearTimeout(timer); }
    timer = setTimeout(fire, quietMs);
  };
  function fire(): void {
    timer = undefined;
    const paths = [...pending];
    const markerCreated = hit;
    pending.clear();
    hit = false;
    if (!markerCreated && !paths.some(p => holdsMarker(p, markers))) { return; }
    const now = folders();
    if (now.length > 0) { void look(studio, now, { again: true, window: windowName() }); }
  }
  const watches = markers.map(marker => {
    const one = watch(marker);
    const listener = one.onDidCreate(() => { hit = true; restart(); });
    return { one, listener };
  });
  const folderWatch = markers.length > 0 ? watchFolders() : undefined;
  const folderListener = folderWatch?.onDidCreate(uri => {
    if (uri.fsPath.split(/[\\/]/).some(segment => segment === 'node_modules' || segment === '.git')) { return; }
    pending.add(uri.fsPath);
    restart();
  });
  return new vscode.Disposable(() => {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    for (const w of watches) { w.listener.dispose(); w.one.dispose(); }
    folderListener?.dispose();
    folderWatch?.dispose();
  });
}

/** The listeners of every outcome a look gives back, in the order they were registered. */
const outcomeListeners = new Set<(outcome: StudioOutcome) => void>();

/** Listens to every outcome a look gives back; the disposable stops it. */
export function onEveryOutcome(listener: (outcome: StudioOutcome) => void): vscode.Disposable {
  outcomeListeners.add(listener);
  return new vscode.Disposable(() => { outcomeListeners.delete(listener); });
}

/** Installs the project-marker watch once, from the first outcome that names markers; the disposable stops the subscription and the watch. */
export function handOnEveryProjectMarkerOnce(
  studio: StudioStart,
  subscribe: (listener: (outcome: StudioOutcome) => void) => vscode.Disposable = onEveryOutcome,
  watchOne: (studio: StudioStart, markers: readonly string[]) => vscode.Disposable = (s, m) => handOnEveryProjectMarker(s, m),
): vscode.Disposable {
  let installed: vscode.Disposable | undefined;
  const subscription = subscribe(outcome => {
    if (installed !== undefined || outcome.projectMarkers === undefined || outcome.projectMarkers.length === 0) { return; }
    installed = watchOne(studio, outcome.projectMarkers);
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
  const outcome = await studio.ensure(addressOf(config.get<AgentConfigEntry>('agent')), config.get<StudioSetting>('studio'), folders, ask);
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
