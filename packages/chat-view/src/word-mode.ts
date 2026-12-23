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
  if (completion.before !== text || caret !== text.length) return '';
  return completion.phrase;
}

// The field with the phrase taken into it and the caret at its end (3.4b C2).
export function takePhrase(text: string, phrase: string): { text: string; caret: number } {
  const next = text + phrase;
  return { text: next, caret: next.length };
}
