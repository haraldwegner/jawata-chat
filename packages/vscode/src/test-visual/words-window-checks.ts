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

/**
 * The verdict of the rise check: it passes when no step is below 0, no step is above the words received for it (at least 1), and the last count is at least 2.
 * @param changes the grey count after each change, oldest first, with the time of the change
 * @param arrivals the times the page received a phraseWord message
 */
export function riseVerdict(changes: { at: number; count: number }[], arrivals: number[]): { pass: boolean; value: string } {
  let previousCount = 0;
  let previousAt: number | undefined;
  let most = 0;
  let pass = changes.length > 0;
  const counts: number[] = [];
  for (const change of changes) {
    counts.push(change.count);
    const step = change.count - previousCount;
    const after = previousAt === undefined ? -Infinity : previousAt;
    const received = arrivals.filter((t) => t > after && t <= change.at).length;
    if (step < 0 || step > Math.max(1, received)) {
      pass = false;
    }
    most = Math.max(most, step);
    previousCount = change.count;
    previousAt = change.at;
  }
  const last = changes.length > 0 ? changes[changes.length - 1].count : 0;
  if (last < 2) {
    pass = false;
  }
  return {
    pass,
    value: `changes ${changes.length}, most words in one drawn frame ${most}, words received ${arrivals.length}, counts ${counts.join(',')}`,
  };
}

/**
 * The one-line summary of the wire events since a time: `wire(<n> messages): ` and one item per event, or `wire(0 messages)` for none.
 * @param events the phrase messages the page received, in order
 * @param since the time the wire summary counts from
 */
export function wireSummary(events: { type: 'phraseStart' | 'phraseWord' | 'phraseCorrection'; at: number; requestId: number; index?: number }[], since: number): string {
  if (events.length === 0) {
    return 'wire(0 messages)';
  }
  const parts = events.map((e) => {
    const ms = Math.round(e.at - since);
    if (e.type === 'phraseStart') {
      return `start r${e.requestId} +${ms}`;
    }
    if (e.type === 'phraseWord') {
      return `word#${e.index} r${e.requestId} +${ms}`;
    }
    return `correction r${e.requestId} +${ms}`;
  });
  return `wire(${events.length} messages): ${parts.join(', ')}`;
}

/**
 * The expression the page evaluates once to install the capture of the phrase messages (`window.__w6wire`) and of the grey word count at every change (`window.__w6grey`).
 */
export function wireInstallScript(): string {
  const lines = [
    '(function () {',
    '  if (window.__w6wire) { return "installed"; }',
    '  window.__w6wire = [];',
    '  window.__w6grey = [];',
    '  var kinds = { phraseStart: true, phraseWord: true, phraseCorrection: true };',
    '  window.addEventListener("message", function (event) {',
    '    var data = event && event.data;',
    '    if (!data || !kinds[data.type]) { return; }',
    '    window.__w6wire.push({ type: data.type, at: Date.now(), requestId: data.requestId, index: data.index });',
    '  });',
    '  var lastCount = 0;',
    '  function greyCount() {',
    '    var ghost = document.querySelector(".phrase-ghost-phrase");',
    '    var text = ghost ? (ghost.textContent || "") : "";',
    '    var runs = text.match(/\\S+/g);',
    '    return runs ? runs.length : 0;',
    '  }',
    '  function check() {',
    '    var count = greyCount();',
    '    if (count !== lastCount) {',
    '      lastCount = count;',
    '      window.__w6grey.push({ at: Date.now(), count: count });',
    '    }',
    '  }',
    '  var wrap = document.querySelector(".input-editor-wrap");',
    '  if (wrap) {',
    '    new MutationObserver(check).observe(wrap, { subtree: true, childList: true, characterData: true });',
    '  }',
    '  return "installed";',
    '})()',
  ];
  return lines.join('\n');
}

/**
 * The line saying how long after the space the field changed, or that it did not change within the wait.
 * @param spaceAt the time of the space
 * @param changedAt the time the field changed, or undefined when it did not within the wait
 */
export function afterCorrectionDelay(spaceAt: number, changedAt: number | undefined): string {
  if (changedAt === undefined) {
    return 'no correction within the wait';
  }
  return `correction applied ${Math.round(changedAt - spaceAt)} ms after the space`;
}

/**
 * The grey changes of the rise check, counted from the last key: a first element at the last key whose count is the count of
 * the last change before it (0 when there is none), then the changes at or after the last key, in their order. The count
 * before the last key is the baseline, so a count that was already drawn is not judged as a jump from 0.
 * @param all the grey changes, oldest first, each with its time and the grey word count after it
 * @param lastKeyAt the time of the last key of the step
 */
export function riseChangesAt(all: { at: number; count: number }[], lastKeyAt: number): { at: number; count: number }[] {
  const before = all.filter((c) => c.at < lastKeyAt);
  const baseline = before.length > 0 ? before[before.length - 1].count : 0;
  const after = all.filter((c) => c.at >= lastKeyAt);
  return [{ at: lastKeyAt, count: baseline }, ...after];
}

/**
 * The verdict of the idle button order: ABC stands before Send in the row. Both labels must be present.
 * @param labels the texts of the buttons of the send row, in page order
 */
export function abcOrderIdleVerdict(labels: string[]): { pass: boolean; value: string } {
  const abc = labels.indexOf('ABC');
  const send = labels.indexOf('Send');
  return { pass: abc >= 0 && send >= 0 && abc < send, value: `order ${labels.join(', ')}` };
}

/**
 * The verdict of the working button order: ABC stands before Stop, and Stop before Queue. All three labels must be present.
 * @param labels the texts of the buttons of the send row, in page order
 */
export function abcOrderWorkingVerdict(labels: string[]): { pass: boolean; value: string } {
  const abc = labels.indexOf('ABC');
  const stop = labels.indexOf('■ Stop');
  const queue = labels.indexOf('Queue');
  return { pass: abc >= 0 && stop > abc && queue > stop, value: `order ${labels.join(', ')}` };
}

/**
 * The verdict of the ABC menu: it holds exactly the two switches in order, and no button of the page names a microphone
 * (the words mic, microphone, dictate or voice, in its text, title or aria-label, in any case).
 * @param switchTexts the texts of the menu's switch buttons, in order
 * @param buttons every button of the page, with its text, title and aria-label
 */
export function abcMenuVerdict(
  switchTexts: string[],
  buttons: { text?: string; title?: string; ariaLabel?: string }[],
): { pass: boolean; value: string } {
  const exact =
    switchTexts.length === 2 &&
    switchTexts[0] === 'Words from my list' &&
    switchTexts[1] === 'Sentences from the model';
  const microphone = buttons.some((b) => /mic|dictat|voice/i.test(`${b.text ?? ''} ${b.title ?? ''} ${b.ariaLabel ?? ''}`));
  return { pass: exact && !microphone, value: `menu ${switchTexts.join(' | ')}, microphone button ${microphone ? 'yes' : 'no'}` };
}

/**
 * The verdict of the switches kept: the two switches read back equal to the values that were set, in order.
 * @param set the values that were set, in order
 * @param read the values read back after closing and reopening, in order
 */
export function abcSwitchesKeptVerdict(set: boolean[], read: boolean[]): { pass: boolean; value: string } {
  const equal = set.length > 0 && set.length === read.length && set.every((v, i) => v === read[i]);
  return { pass: equal, value: `set ${set.join(',')}, read ${read.join(',')}` };
}

/**
 * The number of completion requests the engine logged during a typing: the lines of `after` beyond the first `before.length`
 * that contain `complete-timing`, one such line per request.
 * @param before the engine log lines before the typing
 * @param after the engine log lines after the typing
 */
export function completionRequestsAdded(before: string[], after: string[]): number {
  return after.slice(before.length).filter((line) => line.includes('complete-timing')).length;
}

/**
 * The verdict of the switches both off: the grey text is empty and no completion request was logged during the typing.
 * @param grey the grey text read while typing
 * @param requests the completion requests logged during the typing (completionRequestsAdded)
 */
export function abcNoGreyNoRequestVerdict(grey: string, requests: number): { pass: boolean; value: string } {
  const words = greyWordCount(grey);
  return { pass: words === 0 && requests === 0, value: `grey words ${words}, completion lines ${requests}` };
}

/**
 * True when the grey text holds at least `minimum` words: the words are counted as greyWordCount counts them.
 * @param grey the grey text read from the page
 * @param minimum the least number of words that counts as enough
 */
export function greyHasWords(grey: string, minimum: number): boolean {
  return greyWordCount(grey) >= minimum;
}

/**
 * The number of model load lines in the whole log of one engine, counted from its first line: each line that contains the text
 * `completion model loaded: `, the line the engine writes when it loads the completion model. The whole log is counted, not the lines after
 * a position, because a model load can come at the chat connection's open, before any position a test could read first.
 * @param log the engine log lines, from the first line the engine wrote
 */
export function modelLoadsInLog(log: string[]): number {
  return log.filter((line) => line.includes('completion model loaded: ')).length;
}

/**
 * The verdict of the model switch off: no model load line is in the whole log of an engine whose chat had the model switch off from the start.
 * It passes exactly when `loads` is 0.
 * @param loads the model load lines counted by modelLoadsInLog over that whole log
 */
export function abcModelOffNoLoadVerdict(loads: number): { pass: boolean; value: string } {
  return { pass: loads === 0, value: `model load lines ${loads}` };
}
