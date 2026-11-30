import * as vscode from 'vscode';
import { AUTONOMY_OPTION, autonomyOf, type ChatController } from '@jawata/chat-core';
import { getOutputChannel, getTrafficChannel, lastRecordingPath } from './utils/Logger';

interface Parts {
  chat: ChatController;
  /** Show the chat where the placement setting says. */
  showChat: () => Promise<void>;
}

type Command = (...args: any[]) => unknown;

/** A command that asks for one word (a mode or a model id) when it is not given one, then asks the chat to apply it. */
function askAndApply(
  prompt: { title: string; placeHolder: string },
  intent: (value: string) => { type: 'setMode'; modeId: string } | { type: 'setModel'; modelId: string },
  { chat }: Parts,
): Command {
  return async (value?: string) => {
    const chosen = value || await vscode.window.showInputBox(prompt);
    if (!chosen) { return; }
    await chat.handle(intent(chosen)); // a refusal by the agent is told in the chat, by the chat
  };
}

/**
 * Every command the extension contributes, by the part of its id after `jawataChat.`. What the person
 * starts on the conversation is the chat's flow; what is here is what only the editor can do: focus
 * the view, a quick pick, an input box, a file dialog, the output channels.
 */
export function chatCommands(parts: Parts): Record<string, Command> {
  const { chat, showChat } = parts;
  const { flow } = chat;

  return {
    connectAgent: () => flow.connect(),
    newConversation: () => flow.newConversation(),
    disconnectAgent: () => flow.disconnect(),
    restartAgent: () => flow.restart(),

    openChat: () => showChat(),

    /**
     * Open the chat and show the sessions the agent has: History, without a session being open first (the chat connects to the agent to
     * ask). Given a session's id (a keybinding, another extension), that session is opened without the list (ledger 28i-C56-3).
     */
    openSession: async (sessionId?: unknown) => {
      await showChat();
      if (typeof sessionId === 'string' && sessionId.length > 0) { await flow.open(sessionId); return; }
      await chat.showHistory();
    },

    sendPrompt: async (text?: unknown) => {
      if (typeof text === 'string' && text.length > 0) {
        await chat.sendPrompt(text);
      } else {
        await showChat();
      }
    },

    cancelTurn: () => chat.handle({ type: 'cancelTurn' }),

    setMode: askAndApply({ title: 'Set the agent mode', placeHolder: 'The mode id, for example "plan"' }, modeId => ({ type: 'setMode', modeId }), parts),
    setModel: askAndApply({ title: 'Set the agent model', placeHolder: 'The model id' }, modelId => ({ type: 'setModel', modelId }), parts),

    /**
     * Arm or end the session's autocontinue grant, the same intent the chat's button sends (CR1). Given 'on' or 'off' it sets that; given
     * nothing it sets the opposite of what the agent reports. It is the agent that says whether the grant is armed: this only asks.
     */
    setAutonomy: async (value?: unknown) => {
      const next = value === 'on' || value === 'off' ? value : autonomyOf(chat.snapshot().session)?.armed ? 'off' : 'on';
      await chat.handle({ type: 'setConfigOption', configId: AUTONOMY_OPTION, value: next });
    },

    /**
     * A side question (CR3): given its words, it goes to the side thread without a dialog; otherwise the person types it in an input box.
     * The chat is shown first, since the answer comes in the side thread of the page.
     */
    askSide: async (text?: unknown) => {
      const asked = typeof text === 'string' && text.length > 0 ? text : undefined;
      await chat.handle({ type: 'openSide', ...(asked ? { text: asked } : {}) });
    },

    /** The side discussion's own close (D53 (b)): its conversation ends and its panel goes; the rest of the side bar stays as it was. */
    closeSide: () => chat.handle({ type: 'closeSide' }),
    closeConsult: () => chat.handle({ type: 'closeSide', thread: 'consult' }),

    configureAgent: () => vscode.commands.executeCommand('workbench.action.openSettings', 'jawataChat.agent'),

    /** Given a path or a file (the explorer passes the one clicked), it is attached without asking; otherwise the person picks one. */
    attachFile: async (file?: unknown) => {
      if (typeof file === 'string' && file.length > 0) { chat.attachFile(file); return; }
      if (file instanceof vscode.Uri) { chat.attachFile(file.fsPath); return; }
      const [chosen] = await vscode.window.showOpenDialog({ canSelectMany: false, openLabel: 'Attach', title: 'Attach a file to the next prompt' }) ?? [];
      if (chosen) { chat.attachFile(chosen.fsPath); }
    },

    showLog: () => getOutputChannel().show(),
    showTraffic: () => getTrafficChannel().show(),

    openRecording: async () => {
      const file = lastRecordingPath();
      if (!file) {
        void vscode.window.showInformationMessage('No session has been recorded yet. Turn on the jawataChat.recordSessions setting to keep recordings.');
        return;
      }
      await vscode.window.showTextDocument(vscode.Uri.file(file));
    },
  };
}
