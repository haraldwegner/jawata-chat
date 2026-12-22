// The critic marks (spec D8, the Eclipse reference CriticMarkup.java) read from plain text. Host-free: it imports nothing, not 'vscode'.
// The marks stay plain CriticMarkup text in the .md file; this reads them, writes their callout HTML, and computes the text edit each
// command makes. Only the person accepts, rejects or resolves a mark; nothing here does it by itself.
// A mark inside a fenced code block or an inline code span, and a mark that is never closed, stays plain text; a mark does not cross a
// blank line; a mark inside another mark is part of the outer one.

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

/** The mark the offset is in or touches the end of; undefined when it is in none. */
export function markAt(text: string, offset: number): Mark | undefined {
  return marks(text).find((mark) => mark.start <= offset && offset <= mark.end);
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The callout HTML of one mark: the same elements, classes, titles and styles as the Eclipse reference's toHtml. */
export function calloutHtml(mark: Mark): string {
  const escaped = escapeHtml(mark.text);
  switch (mark.kind) {
    case 'COMMENT':
      return '<span class="jawata-comment" title="comment" style="background:#fff3b0;border:1px solid #d9b800;border-radius:3px;padding:0 4px;font-size:90%">&#128172; '
        + escaped.trim() + '</span>';
    case 'ADDITION':
      return '<ins class="jawata-addition" title="suggested addition" style="background:#d4f8d4;text-decoration:underline">' + escaped + '</ins>';
    case 'REMOVAL':
      return '<del class="jawata-removal" title="suggested removal" style="background:#ffd7d5">' + escaped + '</del>';
  }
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

/** Accepting: an addition becomes its text, a removal takes its text out, a comment is taken away. */
export function accept(mark: Mark): Edit {
  return { offset: mark.start, length: mark.end - mark.start, replacement: mark.kind === 'ADDITION' ? mark.text : '' };
}

/** Rejecting: an addition is taken away with its text, a removal leaves its text, a comment is taken away. */
export function reject(mark: Mark): Edit {
  return { offset: mark.start, length: mark.end - mark.start, replacement: mark.kind === 'REMOVAL' ? mark.text : '' };
}

/** Resolving: a comment is taken away; the other two marks are the person's to accept or reject, so null. */
export function resolve(mark: Mark): Edit | null {
  return mark.kind === 'COMMENT' ? { offset: mark.start, length: mark.end - mark.start, replacement: '' } : null;
}

/** The text with the edit made. */
export function applyEdit(text: string, edit: Edit): string {
  return text.slice(0, edit.offset) + edit.replacement + text.slice(edit.offset + edit.length);
}
