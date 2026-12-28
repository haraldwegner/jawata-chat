// The critic marks as VS Code comment threads (spec D8): one thread per mark of each open markdown document, the Comment and Suggest
// change actions of a new thread, and the Accept, Reject and Resolve actions of a mark's thread. Every edit is a WorkspaceEdit on the
// document of the thread; nothing else changes the file, and only the person presses these commands (no agent calls them).

import * as vscode from 'vscode';
import { authoringEdit, editForAction, threadsOf } from '../markdown/criticActions';
import type { Edit } from '../markdown/criticMarkup';

const CONTROLLER_ID = 'jawataChat.criticMarks';

async function applyEdit(uri: vscode.Uri, edit: Edit): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  const workspaceEdit = new vscode.WorkspaceEdit();
  workspaceEdit.replace(
    uri,
    new vscode.Range(document.positionAt(edit.offset), document.positionAt(edit.offset + edit.length)),
    edit.replacement,
  );
  await vscode.workspace.applyEdit(workspaceEdit);
}

/** Registers the critic comment controller, its threads and its five commands; returns what the extension disposes. */
export function registerCriticComments(): vscode.Disposable[] {
  const controller = vscode.comments.createCommentController(CONTROLLER_ID, 'jawata marks');
  const threadsByUri = new Map<string, vscode.CommentThread[]>();

  controller.commentingRangeProvider = {
    provideCommentingRanges(document: vscode.TextDocument): vscode.Range[] {
      if (document.languageId !== 'markdown') {
        return [];
      }
      const last = document.lineAt(document.lineCount - 1);
      return [new vscode.Range(0, 0, last.lineNumber, last.text.length)];
    },
  };

  const rebuild = (document: vscode.TextDocument): void => {
    const key = document.uri.toString();
    for (const thread of threadsByUri.get(key) ?? []) {
      thread.dispose();
    }
    threadsByUri.delete(key);
    if (document.languageId !== 'markdown') {
      return;
    }
    const threads = threadsOf(document.getText()).map(mark => {
      const range = new vscode.Range(document.positionAt(mark.start), document.positionAt(mark.end));
      const thread = controller.createCommentThread(document.uri, range, [
        { body: mark.text, mode: vscode.CommentMode.Preview, author: { name: 'jawata' } },
      ]);
      thread.contextValue = mark.contextValue;
      thread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;
      return thread;
    });
    threadsByUri.set(key, threads);
  };

  // a new thread from the comment gutter: its selection is the range, and the reply's text is the typed text
  const author = async (reply: vscode.CommentReply, command: 'comment' | 'suggest'): Promise<void> => {
    const uri = reply.thread.uri;
    const document = await vscode.workspace.openTextDocument(uri);
    const edit = authoringEdit(
      document.getText(),
      document.offsetAt(reply.thread.range!.start),
      document.offsetAt(reply.thread.range!.end),
      command,
      reply.text,
    );
    if (edit) {
      await applyEdit(uri, edit);
    }
    reply.thread.dispose();
  };

  // a mark's thread: the mark at the thread's range start is acted on; the rebuild after the change redraws the threads
  const act = async (thread: vscode.CommentThread, action: string): Promise<void> => {
    const document = await vscode.workspace.openTextDocument(thread.uri);
    const edit = editForAction(document.getText(), document.offsetAt(thread.range!.start), action);
    if (edit) {
      await applyEdit(thread.uri, edit);
    }
  };

  const commands = [
    vscode.commands.registerCommand('jawataChat.criticComment', (reply: vscode.CommentReply) => author(reply, 'comment')),
    vscode.commands.registerCommand('jawataChat.criticSuggestChange', (reply: vscode.CommentReply) => author(reply, 'suggest')),
    vscode.commands.registerCommand('jawataChat.criticAccept', (thread: vscode.CommentThread) => act(thread, 'accept')),
    vscode.commands.registerCommand('jawataChat.criticReject', (thread: vscode.CommentThread) => act(thread, 'reject')),
    vscode.commands.registerCommand('jawataChat.criticResolve', (thread: vscode.CommentThread) => act(thread, 'resolve')),
  ];

  vscode.workspace.textDocuments.forEach(rebuild);

  return [
    controller,
    ...commands,
    vscode.workspace.onDidOpenTextDocument(rebuild),
    vscode.workspace.onDidChangeTextDocument(change => rebuild(change.document)),
    {
      dispose: () => {
        for (const threads of threadsByUri.values()) {
          for (const thread of threads) {
            thread.dispose();
          }
        }
        threadsByUri.clear();
      },
    },
  ];
}
