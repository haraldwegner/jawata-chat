// The critic marks as comment threads and the actions on them (spec D8). Host-free: it imports nothing but ./criticMarkup.js, not 'vscode'.
// The host file (src/host/criticComments.ts) shows each mark as a thread and applies the edit this module answers; nothing here
// changes a file by itself, and only the person presses an action.

import { accept, comment, marks, reject, resolve, suggestChange, type Edit, type Mark, type MarkKind } from './criticMarkup.js';

export interface Thread {
  start: number;
  end: number;
  text: string;
  contextValue: string;
}

/** The thread context value of a mark kind, which the title menus match on. */
export function threadContextOf(kind: MarkKind): string {
  switch (kind) {
    case 'COMMENT':
      return 'jawataCritic.comment';
    case 'ADDITION':
      return 'jawataCritic.addition';
    case 'REMOVAL':
      return 'jawataCritic.removal';
  }
}

/** The actions a thread of a mark kind offers: a comment is resolved; an addition or a removal is accepted or rejected. */
export function actionsOf(kind: MarkKind): string[] {
  return kind === 'COMMENT' ? ['resolve'] : ['accept', 'reject'];
}

/** One thread per mark of the text, in the order the marks appear. */
export function threadsOf(text: string): Thread[] {
  return marks(text).map((mark: Mark) => ({
    start: mark.start,
    end: mark.end,
    text: mark.text,
    contextValue: threadContextOf(mark.kind),
  }));
}

/** The edit of an action on the mark at the offset; null when there is no mark there, or the action is not one the mark offers. */
export function editForAction(text: string, offset: number, action: string): Edit | null {
  const mark = marks(text).find(m => m.start <= offset && offset < m.end);
  if (!mark || !actionsOf(mark.kind).includes(action)) {
    return null;
  }
  switch (action) {
    case 'accept':
      return accept(mark);
    case 'reject':
      return reject(mark);
    case 'resolve':
      return resolve(mark);
    default:
      return null;
  }
}

/** The edit of an authoring command on the selection: a comment after it, or the selection marked removed with an addition after it. */
export function authoringEdit(text: string, selectionStart: number, selectionEnd: number, command: string, typed: string): Edit | null {
  switch (command) {
    case 'comment':
      return comment(selectionEnd, typed);
    case 'suggest':
      return selectionStart === selectionEnd ? null : suggestChange(text, selectionStart, selectionEnd, typed);
    default:
      return null;
  }
}
