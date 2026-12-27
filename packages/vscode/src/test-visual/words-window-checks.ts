// The window checks of the grey words (28i 3.7r): the CHECK line the window test writes, the count of grey words, and the
// verdicts for Tab and Shift+Tab. Pure functions only, with no vscode import, so a plain test can compile and import them.

/**
 * One CHECK line for the checks file: `CHECK <name> pass|fail <value>`. A line break in the value becomes a blank, so each
 * check stays on one line of the file.
 */
export function checkLine(name: string, pass: boolean, value: string): string {
  const oneLine = value.replace(/[\r\n]/g, ' ');
  return `CHECK ${name} ${pass ? 'pass' : 'fail'} ${oneLine}`;
}

/** The number of words of the grey text: its non-blank runs. A blank or empty grey text has none. */
export function greyWordCount(grey: string): number {
  const words = grey.match(/\S+/g);
  return words ? words.length : 0;
}

/**
 * True exactly when Tab took the next word: the field text after is the field text before, plus the leading blanks and the
 * first non-blank run of the grey text. A grey text without a word takes nothing, so it is never true.
 */
export function tabTookOneWord(before: string, after: string, grey: string): boolean {
  const first = grey.match(/^(\s*)(\S+)/);
  if (!first) {
    return false;
  }
  return after === before + first[1] + first[2];
}

/**
 * True exactly when Shift+Tab took the whole grey text: the field text after is the field text before plus the whole grey
 * text. A blank grey text is not taken as a word, so it is never true.
 */
export function shiftTabTookWhole(before: string, after: string, grey: string): boolean {
  if (grey.trim() === '') {
    return false;
  }
  return after === before + grey;
}

/**
 * True exactly when the field is empty and no grey word is drawn: the empty field shows nothing, and the model starts only
 * after the first typed letters.
 */
export function emptyFieldDrawsNothing(field: string, grey: string): boolean {
  return field === '' && greyWordCount(grey) === 0;
}

/**
 * True exactly when the grey word count rises by one word at a time: at least one rise, and every step adds 0 or 1 word.
 * A jump to the full text in one step (for example 0 then 4) is never true.
 */
export function greyWordsRiseOneByOne(counts: number[]): boolean {
  let rises = 0;
  for (let i = 1; i < counts.length; i++) {
    const step = counts[i] - counts[i - 1];
    if (step < 0 || step > 1) {
      return false;
    }
    rises += step;
  }
  return rises > 0;
}

/**
 * True exactly when, after he typed a word other than the grey one, the grey text changed to a new continuation that is not
 * blank and does not restart with the old grey text (it does not end with the old grey text).
 */
export function differentWordContinues(greyBefore: string, greyAfter: string): boolean {
  if (greyAfter === greyBefore || greyAfter.trim() === '') {
    return false;
  }
  return !greyAfter.endsWith(greyBefore);
}

/**
 * True exactly when the space after a typed word corrected it (the field after the space differs from what he typed) and
 * Backspace right after the correction restored what he typed.
 */
export function typoCorrectedAndRestored(typed: string, afterSpace: string, afterBackspace: string): boolean {
  return afterSpace !== typed && afterBackspace === typed;
}

/** True exactly when the field still holds the project name as he typed it: a project name is never corrected. */
export function projectNameKept(typed: string, after: string): boolean {
  return after === typed;
}
