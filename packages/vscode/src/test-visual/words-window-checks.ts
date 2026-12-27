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

/**
 * The texts he sends to the engine so that the word counts reach the minimum: `minCount` different short sentences, each
 * holding the word as a whole word. Each sentence carries its own number, so no two are equal.
 */
export function hisWordMessages(word: string, minCount: number): string[] {
  const texts: string[] = [];
  for (let i = 1; i <= minCount; i++) {
    texts.push(`Message ${i}: ${word} is in this sentence.`);
  }
  return texts;
}

/**
 * True when a `transcript_verify` answer found the message: success true and the found flag at `data.found`, the level the
 * engine answers it on. An answer without a data object, or the flat shape {success: true, found: true}, is not found.
 */
export function transcriptArrived(answer: Record<string, any>): boolean {
  return answer?.success === true && answer.data?.found === true;
}

/**
 * Whether a `transcript_append` answer stored the message. It is ok when the answer is a success with data, the transcript is
 * not disabled (enabled not false), and `data.appended` is stored, duplicate or completed. Otherwise it is not ok and `why`
 * names the appended value, and the reason text when the engine gave one.
 */
export function transcriptAppended(answer: Record<string, any>): { ok: boolean; why: string } {
  const data = answer?.data;
  if (answer?.success !== true || !data || typeof data !== 'object') {
    return { ok: false, why: 'the answer is not a success with a data object' };
  }
  if (data.enabled === false) {
    return { ok: false, why: 'the transcript is not enabled (enabled false)' };
  }
  const appended = data.appended;
  if (appended === 'stored' || appended === 'duplicate' || appended === 'completed') {
    return { ok: true, why: String(appended) };
  }
  const reason = typeof data.reason === 'string' ? `, reason: ${data.reason}` : '';
  return { ok: false, why: `appended ${String(appended)}${reason}` };
}

/**
 * True when a `load_project` answer loaded the project: success true and `data.loaded` true. An error answer is not loaded.
 */
export function projectLoaded(answer: Record<string, any>): boolean {
  return answer?.success === true && answer.data?.loaded === true;
}

/**
 * The files of a tiny Java project for the window test: one source file declaring a public class of the given name, under
 * `src/`, which is what the engine's `load_project` takes as a plain Java project. Paths are relative and hold no `..`.
 */
export function tinyJavaProject(typeName: string): { relativePath: string; content: string }[] {
  return [{ relativePath: `src/${typeName}.java`, content: `public class ${typeName} {\n}\n` }];
}

/**
 * The tool answer inside a raw HTTP answer text of the engine. A tools/call answer is a JSON-RPC message whose result.content
 * holds the tool's answer as a JSON text. A message with an error member, a text that is not JSON, or a result with no text
 * item answers {success: false, raw} with the raw text kept. A result without content answers the result itself.
 */
export function toolAnswer(rawText: string): Record<string, any> {
  const failed = { success: false, raw: rawText };
  let message: any;
  try {
    message = JSON.parse(rawText);
  } catch {
    return failed;
  }
  if (!message || typeof message !== 'object' || 'error' in message) {
    return failed;
  }
  const result = message.result;
  if (!result || typeof result !== 'object') {
    return failed;
  }
  if (!Array.isArray(result.content)) {
    return result;
  }
  const item = result.content.find((c: any) => c && typeof c.text === 'string');
  if (!item) {
    return failed;
  }
  try {
    return JSON.parse(item.text);
  } catch {
    return failed;
  }
}
