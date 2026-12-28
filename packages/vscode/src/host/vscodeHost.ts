import * as vscode from 'vscode';
import { extname } from 'node:path';
import type { ChosenFile, ChosenModeStore, CompletionSwitchesStore, HostActions, HostPorts, InputHistoryStore, LastConversationStore, SentPictures, Settings, TrafficSink } from '@jawata/chat-core';
import { AgentProcesses } from './AgentProcesses';
import { agentMap } from '../config/AgentConfig';
import { WorkspaceFiles } from './WorkspaceFiles';
import { TerminalHost } from './TerminalHost';
import { log, logError, logTraffic, sessionRecordingSink } from '../utils/Logger';
import { VscodeChooser } from './VscodeChooser';
import { VscodeNotifier } from './VscodeNotifier';
import { windowFolders, windowName } from './lookAfterStudio';

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };

/** The global-state key of the picture counts, and how many sessions it keeps: the most recently saved. */
const SENT_PICTURES_KEY = 'jawataChat.sentPictures';
const SENT_PICTURES_KEPT = 200;

/**
 * How many pictures each user message of each session carried, in the extension's global state under {@link SENT_PICTURES_KEY}: at most
 * the {@link SENT_PICTURES_KEPT} sessions saved last, and numbers only (no picture, no path).
 */
export class SentPicturesState implements SentPictures {
  constructor(private readonly state: { get<T>(key: string, fallback: T): T; update(key: string, value: unknown): PromiseLike<void> }) {}

  load(sessionId: string): readonly number[] {
    return this.all()[sessionId] ?? [];
  }

  save(sessionId: string, perMessage: readonly number[]): void {
    const others = Object.entries(this.all()).filter(([id]) => id !== sessionId);
    const kept = [...others, [sessionId, perMessage.map(n => Math.max(0, Math.floor(n)))] as const].slice(-SENT_PICTURES_KEPT);
    void this.state.update(SENT_PICTURES_KEY, Object.fromEntries(kept));
  }

  /** What is stored, read back as numbers only: anything else is dropped. */
  private all(): Record<string, number[]> {
    const raw = this.state.get<Record<string, unknown>>(SENT_PICTURES_KEY, {});
    const sessions: Record<string, number[]> = {};
    for (const [id, value] of Object.entries(raw)) {
      if (Array.isArray(value)) { sessions[id] = value.filter((n): n is number => typeof n === 'number'); }
    }
    return sessions;
  }
}

/** A picked file; a picture comes with its bytes, so the agent receives the picture and not a path. */
async function chosenFile(uri: vscode.Uri): Promise<ChosenFile> {
  const mimeType = IMAGE_TYPES[extname(uri.fsPath).toLowerCase()];
  if (!mimeType) { return { path: uri.fsPath }; }
  const bytes = await vscode.workspace.fs.readFile(uri);
  return { path: uri.fsPath, image: { mimeType, data: Buffer.from(bytes).toString('base64') } };
}

/**
 * The ports VS Code gives the chat core: settings, processes, quick picks, files, terminals, the output channels, and, when given, where
 * what the person typed and this window's last conversation are kept between runs.
 */
export function createVscodeHost(extensionVersion: string, inputHistory?: InputHistoryStore, lastConversation?: LastConversationStore, sentPictures?: SentPictures, chosenMode?: ChosenModeStore, completionSwitches?: CompletionSwitchesStore): HostPorts & { agents: AgentProcesses; terminal: TerminalHost } {
  const settings: Settings = {
    agents: agentMap,
    agentSetup: 'the jawataChat.agent setting',
    workspaceCwd: () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd(),
    windowFolders: () => windowFolders(),
    windowId: () => windowName(),
  };
  const actions: HostActions = {
    configureAgent: async () => { await vscode.commands.executeCommand('jawataChat.configureAgent'); },
    showSide: thread => {
      const [open, view] = thread ? ['jawataChat.consultOpen', 'jawata-consult-view'] : ['jawataChat.btwOpen', 'jawata-btw-view'];
      void vscode.commands.executeCommand('setContext', open, true)
        .then(() => vscode.commands.executeCommand(`${view}.focus`));
    },
    hideSide: thread => { void vscode.commands.executeCommand('setContext', thread ? 'jawataChat.consultOpen' : 'jawataChat.btwOpen', false); },
    chooseFiles: async () => {
      const chosen = await vscode.window.showOpenDialog({ canSelectMany: true, openLabel: 'Attach', title: 'Attach to the next message' });
      return Promise.all((chosen ?? []).map(chosenFile));
    },
  };
  return {
    agents: new AgentProcesses(),
    settings,
    chooser: new VscodeChooser(),
    fs: new WorkspaceFiles(),
    terminal: new TerminalHost(),
    log: { log: (message) => log(message), logError },
    notifier: new VscodeNotifier(),
    actions,
    sinks: (agentId: string): TrafficSink[] => {
      const sinks: TrafficSink[] = [logTraffic];
      const recording = sessionRecordingSink(agentId);
      if (recording) {
        sinks.push(recording.sink);
        log(`recording session to ${recording.filePath}`);
      }
      return sinks;
    },
    clientInfo: { name: 'vscode-jawata-chat', version: extensionVersion },
    ...(inputHistory ? { inputHistory } : {}),
    ...(lastConversation ? { lastConversation } : {}),
    ...(sentPictures ? { sentPictures } : {}),
    ...(chosenMode ? { chosenMode } : {}),
    ...(completionSwitches ? { completionSwitches } : {}),
  };
}
