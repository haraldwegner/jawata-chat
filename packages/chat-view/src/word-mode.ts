// The letters typed since the last blank before the caret, and where they start.
export function typedBeforeCaret(text: string, caret: number): { start: number; typed: string } {
  let start = 0;
  for (let i = caret - 1; i >= 0; i--) {
    if (/\s/.test(text[i])) {
      start = i + 1;
      break;
    }
  }
  return { start, typed: text.slice(start, caret) };
}

// The engine's candidates that extend the typed letters, in the engine's order, without a repeat, at most `limit`.
export function narrowCandidates(candidates: readonly string[], typed: string, limit = 3): string[] {
  const lower = typed.toLowerCase();
  const out: string[] = [];
  for (const candidate of candidates) {
    if (out.length >= limit) break;
    if (candidate.length > typed.length && candidate.toLowerCase().startsWith(lower) && !out.includes(candidate)) {
      out.push(candidate);
    }
  }
  return out;
}

// The candidates for the word at the caret, or nothing when the answer was asked for another place in the text.
export function candidatesFor(
  completion: { before: string; candidates: readonly string[] } | null,
  text: string,
  caret: number,
  limit = 3,
): string[] {
  if (completion === null) return [];
  const { start, typed } = typedBeforeCaret(text, caret);
  if (completion.before !== text.slice(0, start)) return [];
  return narrowCandidates(completion.candidates, typed, limit);
}

// The typed letters replaced by the candidate and one blank, with the caret after that blank.
export function takeCandidate(text: string, caret: number, candidate: string): { text: string; caret: number } {
  const { start } = typedBeforeCaret(text, caret);
  const head = text.slice(0, start) + candidate;
  const after = text.slice(caret);
  if (/^\s/.test(after)) {
    return { text: head + after, caret: head.length + 1 };
  }
  return { text: head + ' ' + after, caret: head.length + 1 };
}

// True when the text grew and the character just before the caret is a blank: a word was ended by typing or pasting.
export function endsWordAt(previous: string, next: string, caret: number): boolean {
  if (next.length <= previous.length || caret <= 0) return false;
  return /\s/.test(next[caret - 1]);
}

// The rest of a phrase the engine sent, shown after the caret: '' when no phrase is shown (3.4b C1).
export function phraseFor(
  completion: { before: string; prefix?: string; candidates: readonly string[]; phrase?: string } | null,
  text: string,
  caret: number,
): string {
  if (completion === null || !completion.phrase || completion.prefix !== undefined) return '';
  if (caret !== text.length || !text.startsWith(completion.before)) return '';
  const typed = text.slice(completion.before.length);
  if (!completion.phrase.startsWith(typed)) return '';
  return completion.phrase.slice(typed.length);
}

// The field with the phrase taken into it and the caret at its end (3.4b C2).
export function takePhrase(text: string, phrase: string): { text: string; caret: number } {
  const next = text + phrase;
  return { text: next, caret: next.length };
}

/**
 * The next word of a phrase is put after the text: the leading blanks of the phrase and its next run of non-blank characters,
 * so the blank that separates the words is kept with the word after it. The caret goes to the end.
 *
 * @param text the field text before the take
 * @param phrase the grey phrase still to take
 * @returns the new text and the caret after it
 */
export function takeNextWord(text: string, phrase: string): { text: string; caret: number } {
  const word = /^\s*\S+/.exec(phrase)?.[0] ?? '';
  const next = text + word;
  return { text: next, caret: next.length };
}

/**
 * What a key does while grey text shows. Tab takes the next word, Shift+Tab the whole grey text; Tab while the word candidate
 * list or the slash list is open belongs to that list, and every other key, or Tab with Ctrl, Alt or Meta held, keeps its
 * usual meaning (null). With no grey text shown every key keeps its usual meaning.
 *
 * @param event the key with its modifier keys
 * @param phraseShown whether grey text shows
 * @param listOpen whether the word candidate list or the slash list is open
 * @returns 'next-word', 'whole', or null for the usual meaning of the key
 */
export function phraseKeyAction(
  event: { key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean },
  phraseShown: boolean,
  listOpen: boolean,
): 'next-word' | 'whole' | null {
  if (!phraseShown || event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return null;
  if (event.shiftKey) return 'whole';
  return listOpen ? null : 'next-word';
}
