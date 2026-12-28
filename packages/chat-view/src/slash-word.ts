/** The word the caret touches: its start offset in the text, the word itself, and whether it starts the field. */
export interface WordAtCaret {
  start: number;
  token: string;
  startsField: boolean;
}

const BLANK = /\s/;

/**
 * The maximal run of non-blank characters that touches the caret. A caret outside the text is moved to the nearest end.
 * A caret with a blank on both sides (or in an empty text) gives the empty token at the caret.
 */
export function wordAtCaret(text: string, caret: number): WordAtCaret {
  const at = Math.min(Math.max(caret, 0), text.length);
  let start = at;
  while (start > 0 && !BLANK.test(text[start - 1])) start--;
  let end = at;
  while (end < text.length && !BLANK.test(text[end])) end++;
  return { start, token: text.slice(start, end), startsField: start === 0 };
}

/** The text with its token replaced; the text before and after the token is kept as it is. */
export function replaceToken(text: string, start: number, token: string, replacement: string): string {
  return text.slice(0, start) + replacement + text.slice(start + token.length);
}
