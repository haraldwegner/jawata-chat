// The critic marks (CriticMarkup) read from plain text for the Comments screen. Host-free: it imports nothing, not 'vscode'.
// Ported from the Eclipse reference's rules as they stand in packages/vscode/src/markdown/criticMarkup.ts on the other branch.
// A mark inside a fenced code block or an inline code span, and a mark that is never closed, stays plain text; a mark does not
// cross a blank line; a mark inside another mark is part of the outer one.

export type MarkKind = 'COMMENT' | 'ADDITION' | 'REMOVAL';

export interface Mark {
  kind: MarkKind;
  start: number;
  end: number;
  text: string;
}

export interface Edit {
  offset: number;
  length: number;
  replacement: string;
}

export type Segment =
  | { kind: 'text'; text: string }
  | {
      kind: 'callout';
      mark: MarkKind;
      text: string;
      className: string;
      title: string;
      start: number;
      end: number;
    };

export interface CommentsView {
  segments: Segment[];
  callouts: number;
}

const PATTERNS: Record<MarkKind, RegExp> = {
  COMMENT: /\{>>((?:(?!\n[ \t\r]*\n)[\s\S])*?)<<\}/g,
  ADDITION: /\{\+\+((?:(?!\n[ \t\r]*\n)[\s\S])*?)\+\+\}/g,
  REMOVAL: /\{--((?:(?!\n[ \t\r]*\n)[\s\S])*?)--\}/g,
};

const DELIMITERS: Record<MarkKind, [string, string]> = {
  COMMENT: ['{>>', '<<}'],
  ADDITION: ['{++', '++}'],
  REMOVAL: ['{--', '--}'],
};

const FENCE = /^ {0,3}(```|~~~).*$/gm;
const CODE_SPAN = /(`+)(?:(?!\1)[^\n]|\n(?!\n))*?\1/g;

const KINDS: MarkKind[] = ['COMMENT', 'ADDITION', 'REMOVAL'];

const CLASS_NAMES: Record<MarkKind, string> = {
  COMMENT: 'jawata-comment',
  ADDITION: 'jawata-addition',
  REMOVAL: 'jawata-removal',
};

const TITLES: Record<MarkKind, string> = {
  COMMENT: 'comment',
  ADDITION: 'suggested addition',
  REMOVAL: 'suggested removal',
};

function insideAny(ranges: [number, number][], offset: number): boolean {
  return ranges.some(([start, end]) => start <= offset && offset < end);
}

function codeRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  let open = -1;
  let marker: string | null = null;
  for (const fence of text.matchAll(FENCE)) {
    const start = fence.index ?? 0;
    const end = start + fence[0].length;
    if (open < 0) {
      open = start;
      marker = fence[1];
    } else if (fence[1] === marker) {
      ranges.push([open, end]);
      open = -1;
    }
  }
  if (open >= 0) {
    ranges.push([open, text.length]);
  }
  for (const span of text.matchAll(CODE_SPAN)) {
    const start = span.index ?? 0;
    if (!insideAny(ranges, start)) {
      ranges.push([start, start + span[0].length]);
    }
  }
  return ranges;
}

/** The marks of a text in the order they appear; none inside code, none unclosed, none inside another mark. */
export function marks(text: string): Mark[] {
  const code = codeRanges(text);
  const found: Mark[] = [];
  for (const kind of KINDS) {
    for (const match of text.matchAll(PATTERNS[kind])) {
      const start = match.index ?? 0;
      if (!insideAny(code, start)) {
        found.push({ kind, start, end: start + match[0].length, text: match[1] });
      }
    }
  }
  found.sort((a, b) => a.start - b.start);
  const apart: Mark[] = [];
  let taken = 0;
  for (const mark of found) {
    if (mark.start >= taken) {
      apart.push(mark);
      taken = mark.end;
    }
  }
  return apart;
}

function wrap(kind: MarkKind, text: string): string {
  const [open, close] = DELIMITERS[kind];
  return open + text + close;
}

/** The "Comment" command: a comment mark after the selected text. */
export function comment(selectionEnd: number, text: string): Edit {
  return { offset: selectionEnd, length: 0, replacement: wrap('COMMENT', text) };
}

/** The "Suggest change" command: the selected text marked removed, and an addition opened after it. */
export function suggestChange(text: string, selectionStart: number, selectionEnd: number, addition: string): Edit {
  const selected = text.slice(selectionStart, selectionEnd);
  return {
    offset: selectionStart,
    length: selectionEnd - selectionStart,
    replacement: wrap('REMOVAL', selected) + wrap('ADDITION', addition),
  };
}

/** The text with the edit made. */
export function applyEdit(text: string, edit: Edit): string {
  return text.slice(0, edit.offset) + edit.replacement + text.slice(edit.offset + edit.length);
}

/** Accept: an addition becomes its text, a removal and its text go; the mark is replaced, nothing else is touched. */
export function accept(mark: Mark): Edit {
  const replacement = mark.kind === 'ADDITION' ? mark.text : '';
  return { offset: mark.start, length: mark.end - mark.start, replacement };
}

/** Reject: a removal becomes its text, an addition and its text go. */
export function reject(mark: Mark): Edit {
  const replacement = mark.kind === 'REMOVAL' ? mark.text : '';
  return { offset: mark.start, length: mark.end - mark.start, replacement };
}

/** Resolve: a comment is removed with its text; an addition or a removal is not resolved. */
export function resolve(mark: Mark): Edit | null {
  if (mark.kind !== 'COMMENT') { return null; }
  return { offset: mark.start, length: mark.end - mark.start, replacement: '' };
}

/** The actions a mark of this kind offers: a comment only Resolve; an addition or a removal Accept and Reject. */
export function actionsOf(kind: MarkKind): string[] {
  return kind === 'COMMENT' ? ['resolve'] : ['accept', 'reject'];
}

/** The edit an action makes on the mark found at the offset, or null when no mark is there or it does not offer the action. */
export function editFor(text: string, offset: number, action: string): Edit | null {
  const mark = marks(text).find((m) => m.start <= offset && offset < m.end);
  if (mark === undefined || !actionsOf(mark.kind).includes(action)) { return null; }
  if (action === 'accept') { return accept(mark); }
  if (action === 'reject') { return reject(mark); }
  return resolve(mark);
}

/** The document as text segments and callouts, in document order; the text segments hold exactly the text between the marks. */
export function commentsView(text: string): CommentsView {
  const found = marks(text);
  const segments: Segment[] = [];
  let pos = 0;
  for (const mark of found) {
    if (mark.start > pos) {
      segments.push({ kind: 'text', text: text.slice(pos, mark.start) });
    }
    segments.push({
      kind: 'callout',
      mark: mark.kind,
      text: mark.kind === 'COMMENT' ? mark.text.trim() : mark.text,
      className: CLASS_NAMES[mark.kind],
      title: TITLES[mark.kind],
      start: mark.start,
      end: mark.end,
    });
    pos = mark.end;
  }
  if (pos < text.length) {
    segments.push({ kind: 'text', text: text.slice(pos) });
  }
  return { segments, callouts: found.length };
}
