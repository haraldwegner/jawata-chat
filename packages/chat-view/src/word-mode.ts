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

// The live phrase the core sent word by word: what was typed when it was asked, the words so far, and a correction, if any.
type Phrase = {
  requestId: number;
  typed: string;
  text: string;
  words: number;
  done: boolean;
  correction: { from: string; to: string } | null;
};

/**
 * The field text with a typo corrected: when the typed text ends with the typo followed by exactly one blank, the typo is
 * replaced by its correction and the blank is kept.
 *
 * @param typed the text the phrase was asked for
 * @param correction the typo the core found, or null
 * @returns the corrected text, or null when there is no correction to apply
 */
export function correctedText(typed: string, correction: { from: string; to: string } | null): string | null {
  if (correction === null || !/\s/.test(typed.slice(-1))) return null;
  const body = typed.slice(0, -1);
  if (!body.endsWith(correction.from)) return null;
  return body.slice(0, body.length - correction.from.length) + correction.to + typed.slice(-1);
}

/**
 * The grey text after the caret: the rest of the live phrase after what is typed. It is empty when there is no phrase, no
 * non-blank text, the caret is not at the end, or the text is shorter than the phrase's start or leaves the phrase.
 *
 * @param phrase the live phrase the core sent, or null
 * @param text the field text
 * @param caret the caret position
 * @returns the grey text, or '' when none shows
 */
export function greyOf(phrase: Phrase | null, text: string, caret: number): string {
  if (phrase === null || caret !== text.length || !/\S/.test(text)) return '';
  const start = correctedText(phrase.typed, phrase.correction) ?? phrase.typed;
  if (text.length < start.length) return '';
  const full = start + phrase.text;
  return full.startsWith(text) ? full.slice(text.length) : '';
}

/**
 * The grey text with the completion switches: the grey text of greyOf while the model is on and the grey is not closed.
 *
 * @param switches the completion switches; the model switch gates the grey text
 * @param phrase the live phrase the core sent, or null
 * @param text the field text
 * @param caret the caret position
 * @param closed true when the grey text was closed with Esc
 * @returns the grey text, or '' when none shows
 */
export function greyFor(switches: { list: boolean; model: boolean }, phrase: Phrase | null, text: string, caret: number, closed: boolean): string {
  if (!switches.model || closed) return '';
  return greyOf(phrase, text, caret);
}

/**
 * Whether the field text should be sent to the core for a phrase: after the first letters with no phrase yet, when the text
 * is no longer the phrase's start, or after a diverging word is ended by a blank. Nothing is asked for a blank field, a slash
 * command, a caret away from the end, or inside a word the phrase still follows.
 *
 * @param phrase the live phrase the core sent, or null
 * @param text the field text
 * @param caret the caret position
 * @returns true when a new phrase should be asked for
 */
export function shouldAskPhrase(phrase: Phrase | null, text: string, caret: number): boolean {
  if (!/\S/.test(text) || caret !== text.length || text.startsWith('/')) return false;
  if (phrase === null) return true;
  const start = correctedText(phrase.typed, phrase.correction) ?? phrase.typed;
  if (text.length < start.length) return true;
  if ((start + phrase.text).startsWith(text)) return false;
  return /\s/.test(text.slice(-1));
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
