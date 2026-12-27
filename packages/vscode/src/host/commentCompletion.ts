// Pure word and phrase asks for the comment reply input (no 'vscode' import, so the plain tests run it alone).

export type Ask = (before: string, prefix?: string) => Promise<{ candidates: string[]; phrase?: string }>;

const WORD_CHAR = /[\p{L}\p{N}'-]/u;
const MAX_CANDIDATES = 20;

// The letters, digits, apostrophes and hyphens directly before the offset; '' when the character before is a space or the offset is 0.
export function typedWordBefore(text: string, offset: number): string {
  let start = offset;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) {
    start -= 1;
  }
  return text.slice(start, offset);
}

// The text up to the offset, and the typed word as prefix only when there is one.
export function completionAsk(text: string, offset: number): { before: string; prefix?: string } {
  const before = text.slice(0, offset);
  const prefix = typedWordBefore(text, offset);
  return prefix === '' ? { before } : { before, prefix };
}

// A phrase is asked only with the caret at the end of the text, and only when the text has a character that is not blank.
export function phraseAsk(text: string, offset: number): { typed: string } | null {
  if (offset !== text.length || text.trim() === '') {
    return null;
  }
  return { typed: text };
}

export type AskPhrase = (typed: string) => Promise<unknown>;

// The phrase of an answer when it is a non-empty text; '' for anything else.
export function phraseOf(answer: unknown): string {
  if (typeof answer !== 'object' || answer === null) {
    return '';
  }
  const phrase = (answer as { phrase?: unknown }).phrase;
  return typeof phrase === 'string' ? phrase : '';
}

// The candidates of the ask, at most 20; an empty list when the ask rejects.
export async function candidatesAt(text: string, offset: number, ask: Ask): Promise<string[]> {
  const { before, prefix } = completionAsk(text, offset);
  try {
    const answer = await ask(before, prefix);
    return Array.isArray(answer.candidates) ? answer.candidates.slice(0, MAX_CANDIDATES) : [];
  } catch {
    return [];
  }
}

// The phrase of the ask; '' when there is none, when the ask rejects, or when the caret is not at the end of the text.
export async function phraseAt(text: string, offset: number, askPhrase: AskPhrase): Promise<string> {
  const phrase = phraseAsk(text, offset);
  if (phrase === null) {
    return '';
  }
  try {
    return phraseOf(await askPhrase(phrase.typed));
  } catch {
    return '';
  }
}
