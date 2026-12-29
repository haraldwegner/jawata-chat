import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { extendMarkdownIt } from './markdown/criticMarkdownIt';

import { AGENT_KEY, createChat, type ChatController, type HostPorts, type SessionManager } from '@jawata/chat-core';
import { createProjectSource, type PersonCommand } from '@jawata/project-view';
import { ProjectViewProvider, registerProjectView } from './ui/ProjectViewProvider';
import { connectsAtStart } from './startup';
import { chatCommands } from './commands';
import { createVscodeHost, SentPicturesState } from './host/vscodeHost';
import { unwiredStudioDownload } from './host/screensStudioInstall';
import { version as extensionVersion } from '../package.json';
import { StatusBar } from './ui/StatusBar';
import { ChatPanel } from './ui/ChatPanel';
import { AgentsPanel } from './ui/AgentsPanel';
import { ChatWebviewProvider } from './ui/ChatWebviewProvider';
import { PageSwitch } from './ui/PageSwitch';
import { WebviewViewPort } from './ui/ViewPort';
import type { PageHost } from './ui/chatPage';
import { forgetEditorTheme, saveEditorTheme, type EditorTheme } from './editorTheme';
import { VIEW_OF, chosenPlace, type Place } from './ui/places';
import { log, logError, disposeChannels, setRecordingDir } from './utils/Logger';
import { InputHistoryFile } from './host/InputHistoryFile';
import { LastConversationState } from './host/LastConversationState';
import { ChosenModeState } from './host/ChosenModeState';
import { CompletionSwitchesState } from './host/CompletionSwitchesState';
import { nodePorts, StudioStart, type StudioSetting } from '@jawata/studio-start';
import { forgetWindow, handOnEveryFolderChange, handOnEveryProjectMarkerOnce, launchWithPlansFolder, lookAfterStudio } from './host/lookAfterStudio';
import { createProjectChoosers } from './host/projectChoosers';
import { nameThePlansFolder, startSprint, useAsPlansFolder, type EntryDeps } from './host/plansFolderEntries';
import { changePlansFolderNow, importExistingSprintsNow, openPlansFolderNow, openWorkflowFileNow, readRefreshRunning, refreshProjectNow, type TitleBarDeps } from './host/titleBarCommands';
import { PathMarksView, followMarks } from './host/pathMarks';
import { listPlansFolderPaths } from './host/plansFolderPaths';
import { createRecordWatcher } from './host/recordWatcher';
import { registerCriticComments } from './host/criticComments';
import { registerCommentCompletion } from './host/commentCompletionProvider';
import { registerWorkspacesView } from './host/workspacesView';
import { ScreensViewProvider, registerScreensView } from './ui/ScreensViewProvider';
import { createScreensOwners } from './host/screensOwners';
import type { ScreensOwners } from './host/screensAdapter';
import { recordingOwnersFromEnv } from './host/screensRecorder';
import { createScreensHost, startupProblemOf } from './host/screensHost';
import { terminalCommandRunner } from './host/screensAdapterInstall';
import { fileDocuments } from './host/screensHostDocuments';
import { windowDialogs } from './host/screensHostDialogs';
import { fetchTransport } from './host/screensTransport';
import { apiFor } from './replayExport';
import { focusAgentControl } from './focusAgentControl';

/** How long the editor needs, after the placement setting changes, to bring the views of the chosen place into being. */
const PLACEMENT_SETTLE_MS = 300;

/**
 * What the extension hands to the editor tests: the chat's controller, to which a recording port can be attached. Only in test mode: production hands out only extendMarkdownIt.
 * @public read by the editor tests
 */
export interface JawataChatApi {
  chat: ChatController;
  /** The ports the chat runs on; a test replaces one (the chooser) to answer for the person. */
  host: HostPorts;
  sessionManager: SessionManager;
  /** The folder session recordings are written to, when the recording switch is on. */
  recordingsDir: string;
  /** The places whose page has said ready, in the order it did. */
  readyPlaces: readonly Place[];
  /** Settles when the chat's connect at start is over, whether it connected or said why not; at once when it did not connect at start. */
  started: Promise<void>;
  /** The screens owners, unrecorded: the window run replays the studio's answers through them (F1b). */
  screensOwners: ScreensOwners;
}

/** Opens a file the project page names: a relative path is taken from the first workspace folder; a file that is not there says so, and nothing is thrown. */
async function openInEditor(file: string): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const full = path.isAbsolute(file) ? file : folder ? path.join(folder, file) : undefined;
  if (!full || !fs.existsSync(full)) {
    void vscode.window.showInformationMessage(`Jawata Sprint Dashboard: no file at ${full ?? file}`);
    return;
  }
  await vscode.window.showTextDocument(vscode.Uri.file(full));
}

/** @public called by the editor */
export function activate(context: vscode.ExtensionContext): (Partial<JawataChatApi> & { extendMarkdownIt: typeof extendMarkdownIt }) | undefined {
  log('jawata chat extension activating...');
  const recordingsDir = vscode.Uri.joinPath(context.globalStorageUri, 'recordings').fsPath;
  setRecordingDir(recordingsDir);

  // what the person typed in the chat is theirs across windows and restarts: it is kept in the extension's storage for this user (D56 (g))
  const inputHistory = new InputHistoryFile(vscode.Uri.joinPath(context.globalStorageUri, 'input-history.json').fsPath, logError);
  // each window's last conversation is its own, in the extension's storage for the workspace it has open: it comes back after a restart
  const lastConversation = new LastConversationState(context.workspaceState, () => (vscode.workspace.workspaceFolders?.length ?? 0) > 0, logError);
  const host = createVscodeHost(extensionVersion, inputHistory, lastConversation, new SentPicturesState(context.globalState), new ChosenModeState(context.globalState, logError), new CompletionSwitchesState(context.workspaceState, logError));
  // the engine's service must answer before an agent that talks to it is started: if it does not, the studio is started and waited for here,
  // in the background, and the first agent start waits for it (28h S21 (d))
  const studioStart = new StudioStart(nodePorts((text, job) => host.notifier.progress(text, job), undefined, text => { void vscode.window.showInformationMessage(`jawata chat: ${text}`); }));
  context.subscriptions.push(handOnEveryProjectMarkerOnce(studioStart));
  const studioOutcome = lookAfterStudio(studioStart);
  host.agents.holdUntil(studioOutcome);
  // a folder the window opens or closes later is handed too, so access follows the window without a restart (his word 2026-11-20)
  context.subscriptions.push(handOnEveryFolderChange(studioStart));
  // and when the window closes (the extension's disposables go with it), its folders are forgotten, so its agents stop reaching them
  context.subscriptions.push({ dispose: () => { void forgetWindow(studioStart); } });
  const built = createChat(host);
  const sessionManager = built.sessions;
  // The status bar and its close control: the close item sits beside the bar (the default item is made by StatusBar when none is given).
  const statusBar = new StatusBar(sessionManager, undefined, vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99));
  const chat = built.controller;
  const readyPlaces: Place[] = [];
  // only a test asks which places said ready; production keeps no list
  const testMode = context.extensionMode === vscode.ExtensionMode.Test;
  const pages = new PageSwitch(chat, testMode ? place => { readyPlaces.push(place); } : undefined);
  const panel = new ChatPanel(context.extensionUri, host => pages.mount('center', host));
  let leftHost: PageHost | undefined;
  /** Show the chat where the setting says: focus its view, or open its tab in the editor area. */
  const showChat = async (): Promise<void> => {
    const place = chosenPlace();
    if (place === 'center') { panel.open(); return; }
    panel.close(); // the tab is a place of its own: leaving it closes it, so that no frozen copy stays in the editor area
    await vscode.commands.executeCommand(`${VIEW_OF[place]}.focus`);
    // the left view exists whatever the place is, so choosing it may resolve nothing new: the page already there takes the chat
    if (place === 'left' && leftHost) { pages.show('left', leftHost); }
  };

  /**
   * The logo in the activity bar always shows the chat. Where the chat is placed on the left it is this view; placed elsewhere the view is only
   * the way there: a click brings the chat forward and the side bar goes back to the Explorer the person was in.
   */
  const mountLeft = (host: PageHost): void => {
    leftHost = host;
    const shown = () => {
      if (chosenPlace() === 'left') { pages.show('left', host); return; }
      void showChat().then(() => vscode.commands.executeCommand('workbench.view.explorer'));
    };
    shown();
    host.onDidShow?.(shown);
  };

  /** Agent Control's page, the same in the side panel and in the editor tab: one mount, one chat connection. */
  const mountAgents = (host: PageHost): void => {
    host.webview.onDidReceiveMessage((message: EditorTheme) => { if (message?.type === 'editorTheme') { void saveEditorTheme(message); } });
    chat.attachPanel(new WebviewViewPort(host), 'agents');
  };
  const agentsPanel = new AgentsPanel(context.extensionUri, mountAgents);

  // the project page's source: the window's one connection to the engine, through the chat's own sessions
  // the plans folder the engine last named (set by the marks' follow below), read by the refresh
  let plansFolderNow: string | null = null;
  // what the right-click entries and the folder chooser need: the studio is told first, the engine second, the page last; the engine's command is read at call time
  const entryDeps: EntryDeps = {
    tellPage: answer => { projectSource.plansFolderAnswered?.(answer); },
    confirm: (question, button) => Promise.resolve(vscode.window.showInformationMessage(question, { modal: true }, button)).then(chosen => chosen === button),
    say: message => { void vscode.window.showInformationMessage(message); },
    command: c => projectSource.command(c as PersonCommand),
    tellStudio: folder => launchWithPlansFolder(studioStart, folder),
  };
  const choosers = createProjectChoosers(vscode.window, folder => nameThePlansFolder(entryDeps, folder));
  const projectSource = createProjectSource({
    choosePlansFolder: () => choosers.choosePlansFolder(),
    chooseFile: title => choosers.chooseFile(title),
    request: (method, params) => sessionManager.request(method, params),
    isConnected: () => sessionManager.isConnected(),
    activeSessionId: () => sessionManager.getActiveSessionId(),
    onSessionUpdate: listener => built.onSessionUpdate(listener),
    open: file => { void openInEditor(file); },
  });

  // the marks of the sprints in the Explorer's tree: the engine's report, drawn as file decorations; a change of the record file asks the engine again
  const decorationChanged = new vscode.EventEmitter<vscode.Uri[]>();
  const marksView = new PathMarksView(paths => decorationChanged.fire(paths.map(p => vscode.Uri.file(p))));
  const marksRegistration = vscode.window.registerFileDecorationProvider({
    onDidChangeFileDecorations: decorationChanged.event,
    provideFileDecoration: uri => {
      const d = marksView.decorationFor(uri.fsPath);
      if (!d) { return undefined; }
      const decoration = new vscode.FileDecoration(d.badge, d.tooltip, new vscode.ThemeColor(d.colour));
      decoration.propagate = d.propagate;
      return decoration;
    },
  });
  const recordWatcher = createRecordWatcher({
    watch: (file, onChange) => {
      const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(path.dirname(file)), path.basename(file)));
      w.onDidChange(onChange);
      w.onDidCreate(onChange);
      w.onDidDelete(onChange);
      return w;
    },
    changed: () => projectSource.changed?.(),
  });
  // the paths the right-click entry Start a sprint shows on: the plans folder, its sub-folders and its documents, kept as the context list its `when` reads;
  // renewed 500 ms after the last file or folder that came or went
  const plansPaths = (() => {
    let folder: string | null = null;
    let started = false;
    let watcher: vscode.FileSystemWatcher | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const publish = (): void => { void vscode.commands.executeCommand('setContext', 'jawataChat.plansFolderPaths', listPlansFolderPaths(folder)); };
    const renew = (): void => { if (timer !== undefined) { clearTimeout(timer); } timer = setTimeout(publish, 500); };
    return {
      follow(next: string | null): void {
        if (started && next === folder) { return; }
        started = true;
        folder = next;
        watcher?.dispose();
        watcher = undefined;
        if (next !== null && next !== '') {
          watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(next), '**'));
          watcher.onDidCreate(renew);
          watcher.onDidDelete(renew);
        }
        publish();
      },
      dispose(): void {
        if (timer !== undefined) { clearTimeout(timer); }
        watcher?.dispose();
      },
    };
  })();
  const marksFollowing = followMarks(projectSource, marksView, folder => { plansFolderNow = folder; recordWatcher.follow(folder); plansPaths.follow(folder); });
  // the comment fields number their own requests and ask with `stream: false`, so the engine answers the whole phrase in the reply
  let commentPhraseRequests = 0;
  context.subscriptions.push(decorationChanged, marksRegistration, marksFollowing, recordWatcher, plansPaths, ...registerCriticComments(), ...registerCommentCompletion((before, prefix) => { const id = sessionManager.getActiveSessionId(); return id === null ? null : sessionManager.completeWords(id, before, prefix); }, typed => { const id = sessionManager.getActiveSessionId(); return id === null ? null : sessionManager.completePhrase(id, { typed, requestId: ++commentPhraseRequests, stream: false }); }), ...registerWorkspacesView());

  // the title bar's refresh and import actions (src/host/titleBarCommands.ts) over these deps; the context key follows the refresh state
  const titleBarDeps: TitleBarDeps = {
    plansFolder: () => plansFolderNow,
    command: c => projectSource.command(c as PersonCommand),
    confirm: entryDeps.confirm,
    snapshot: () => projectSource.snapshot(),
    setRefreshRunning: running => { void vscode.commands.executeCommand('setContext', 'jawataChat.refreshRunning', running); },
    open: file => { void openInEditor(file); },
    choosePlansFolder: () => choosers.choosePlansFolder(),
  };
  readRefreshRunning(titleBarDeps);
  const offRefreshRunning = projectSource.onChanged(() => { readRefreshRunning(titleBarDeps); });
  context.subscriptions.push({ dispose: () => offRefreshRunning() });
  // the screens view's owners: the engine's /screens route and the studio's door, each found when its first call needs it (28l S7 piece e)
  const screensOwners = createScreensOwners({
    studioOutcome,
    handoffDir: () => vscode.workspace.getConfiguration('jawataChat').get<StudioSetting>('studio')?.handoffDir,
    readFile: file => fs.promises.readFile(file, 'utf8').catch(() => undefined),
    transport: fetchTransport,
    connectionId: vscode.env.sessionId,
    host: createScreensHost({ dialogs: windowDialogs(), documents: fileDocuments(), version: String(context.extension.packageJSON.version), editorTheme: () => null, notify: (message: string) => { void vscode.window.showErrorMessage(message); }, startupProblem: async () => startupProblemOf(await studioOutcome) }),
    commandRunner: terminalCommandRunner(host.terminal),
    ideUpdate: {
      page: () => vscode.workspace.getConfiguration('jawataChat').get<string>('ideDownloadPage'),
      open: async (url: string) => vscode.env.openExternal(vscode.Uri.parse(url)),
    },
    studioInstall: {
      download: unwiredStudioDownload,
      read: async () => vscode.workspace.getConfiguration('jawataChat').get<StudioSetting>('studio'),
      write: async setting => { await vscode.workspace.getConfiguration('jawataChat').update('studio', setting, vscode.ConfigurationTarget.Global); },
    },
  });
  // a run that sets JAWATA_SCREENS_RECORD gets the answers its screens received written to that file (28l C4 fix, F1); otherwise these are the same owners
  const screensSeen = recordingOwnersFromEnv(screensOwners, process.env, {
    makeDir: folder => { fs.mkdirSync(folder, { recursive: true }); },
    writeFile: (file, text) => { fs.writeFileSync(file, text); },
  });

  // Agent Control is always there: it is opened with the window, and the editor keeps the focus
  void focusAgentControl(id => vscode.commands.executeCommand(id), text => log(`Agent Control focus: ${text}`));

  context.subscriptions.push(
    // the Escape key and the cancel button read whether a turn is running; the chat says so itself, whatever page is open (28i-C13-6)
    chat.onTurnChanged(on => { void vscode.commands.executeCommand('setContext', 'jawataChat.turnInProgress', on); }),
    // choosing another place moves the chat that is open (not one that is not: the setting alone opens nothing): the old place's view goes
    // (its when clause) or its tab closes, and the new place opens and takes the seat. The editor takes the setting into the places that exist a moment later.
    vscode.workspace.onDidChangeConfiguration(change => {
      if (change.affectsConfiguration('jawataChat.placement') && chat.hasPage) {
        // the tab closes the moment the chat leaves it: the new place may show the chat before the settle delay ends, and the chat is in one
        // place at a time (a run under load showed both, the left place and the tab still standing)
        if (chosenPlace() !== 'center') { panel.close(); }
        setTimeout(() => { void showChat(); }, PLACEMENT_SETTLE_MS);
      }
    }),
    ...(['left', 'right', 'bottom'] as const).map(place => vscode.window.registerWebviewViewProvider(
      VIEW_OF[place], new ChatWebviewProvider(context.extensionUri, host => (place === 'left' ? mountLeft(host) : pages.mount(place, host))), { webviewOptions: { retainContextWhenHidden: true } })),
    vscode.window.registerWebviewViewProvider('jawata-agents-view', new ChatWebviewProvider(context.extensionUri, mountAgents, 'agents'), { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('jawataChat.openAgentControl', () => agentsPanel.open()),
    vscode.commands.registerCommand('jawataChat.startSprint', (uri?: vscode.Uri) => {
      if (uri) { return startSprint(entryDeps, uri.fsPath); }
      entryDeps.say('Right-click a document or a folder in the Explorer and choose Start a sprint.');
    }),
    vscode.commands.registerCommand('jawataChat.usePlansFolder', (uri?: vscode.Uri) => {
      if (uri) { return useAsPlansFolder(entryDeps, uri.fsPath); }
      entryDeps.say('Right-click a folder in the Explorer and choose Use as plans folder.');
    }),
    vscode.commands.registerCommand('jawataChat.refreshProject', () => refreshProjectNow(titleBarDeps)),
    vscode.commands.registerCommand('jawataChat.refreshProjectRunning', () => refreshProjectNow(titleBarDeps)),
    vscode.commands.registerCommand('jawataChat.importExistingSprints', () => importExistingSprintsNow(titleBarDeps)),
    vscode.commands.registerCommand('jawataChat.openPlansFolder', () => openPlansFolderNow(titleBarDeps)),
    vscode.commands.registerCommand('jawataChat.changePlansFolder', () => changePlansFolderNow(titleBarDeps)),
    vscode.commands.registerCommand('jawataChat.openWorkflowFile', () => openWorkflowFileNow(titleBarDeps)),
    vscode.commands.registerCommand('jawataChat.openWizard', () => vscode.commands.executeCommand('jawataChat.wizard.focus')),
    vscode.window.registerWebviewViewProvider('jawata-btw-view', new ChatWebviewProvider(context.extensionUri, host => {
      chat.attachPanel(new WebviewViewPort(host));
    }, 'side'), { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.window.registerWebviewViewProvider('jawata-consult-view', new ChatWebviewProvider(context.extensionUri, host => {
      chat.attachPanel(new WebviewViewPort(host));
    }, 'consult'), { webviewOptions: { retainContextWhenHidden: true } }),
    registerProjectView(vscode.window, new ProjectViewProvider(context.extensionUri, projectSource)),
    statusBar,
    vscode.commands.registerCommand('jawataChat.closeStatusNotice', () => statusBar.close()),
    registerScreensView(vscode.window, new ScreensViewProvider(context.extensionUri, screensSeen)),
    vscode.window.registerWebviewViewProvider('jawataChat.wizard', new ScreensViewProvider(context.extensionUri, screensSeen, 'wizard')),
    { dispose: () => { screensOwners.dispose(); } },
    ...Object.entries(chatCommands({ chat, showChat }))
      .map(([name, run]) => vscode.commands.registerCommand(`jawataChat.${name}`, run)),
    {
      dispose: () => {
        studioStart.dispose();
        built.dispose();
        host.terminal.dispose();
        disposeChannels();
      },
    },
  );

  // the chat opens with the window and connects with no click (28h D57 (e)), reopening the window's last conversation, or in a new session
  // when it has none; the connect waits for the studio and the engine (holdUntil above), its progress says so, and a failure says why
  const started = connectsAtStart(Boolean(host.settings.agents()[AGENT_KEY]), testMode, process.env)
    ? showChat().then(() => chat.flow.connect(), error => { logError('the chat could not be opened at start', error); })
    : Promise.resolve();

  log('jawata chat extension activated.');
  // the test API is handed out in test mode only; the markdown plugin's extendMarkdownIt is handed out in production as well
  return { ...apiFor(testMode, { chat, sessionManager, host, recordingsDir, readyPlaces, started, screensOwners }), extendMarkdownIt };
}

/** @public called by the editor */
export function deactivate(): void {
  forgetEditorTheme();
  log('jawata chat extension deactivated.');
}
