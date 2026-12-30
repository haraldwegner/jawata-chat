// The window test of the grey words with the built-in model on (28i 3.7r). Copied from s27-z16-lag.test.ts (pause, findChatPage,
// freePort, javaFolder, startResidentEngine, ResidentEngine): the duplication is reported to the lead, not fixed here.
import * as assert from 'assert';
import * as fs from 'fs';
import { ChildProcess, spawn } from 'child_process';
import * as crypto from 'crypto';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { Devtools } from './devtools';
import { engineHeapArgument } from './lag-figures';
import {
  afterCorrectionDelay, checkLine, differentWordContinues, emptyFieldDrawsNothing, greyWordCount, hisWordMessages,
  projectLoaded, projectNameKept, riseChangesAt, riseVerdict, shiftTabTookWhole, tabTookOneWord, tinyJavaProject, toolAnswer, transcriptAppended, transcriptArrived, typoCorrectedAndRestored,
  wireInstallScript, wireSummary,
  abcMenuVerdict, abcNoGreyNoRequestVerdict, completionRequestsAdded, abcOrderIdleVerdict, abcOrderWorkingVerdict, abcSwitchesKeptVerdict,
  greyHasWords, modelLoadsInLog, abcModelOffNoLoadVerdict,
} from './words-window-checks';

/** Wait for a number of milliseconds. */
const pause = (milliseconds: number) => new Promise(r => setTimeout(r, milliseconds));

/** The whole test's own time limit, in ms: 14 minutes, under the 15 the config and the row allow. */
const LIMIT_TOTAL_MS = 14 * 60 * 1000;

/** How long the grey text may take to appear after the keys that asked for it, in ms. */
const GREY_WAIT_MS = 120000;

/**
 * Sprint 28i Stage 3.7r window test: the grey words with the built-in model on. Types the first letters, waits for the grey words,
 * presses Tab once and Shift+Tab once, and writes one CHECK line per check into JAWATA_WORDS_CHECKS_FILE. Stand-in agents only.
 */
suite('Visual: the grey words with the built-in model on (28i 3.7r window test)', function () {
  this.timeout(900000);

  test('grey words appear, Tab takes one word, Shift+Tab takes the whole grey text', async function () {
    const checksFile = process.env.JAWATA_WORDS_CHECKS_FILE;
    if (!checksFile) { this.skip(); }
    const engineJar = process.env.JAWATA_ENGINE_JAR;
    assert.ok(engineJar, 'JAWATA_ENGINE_JAR names the engine jar');
    const port = Number(process.env.JAWATA_WORDS_PORT ?? 9334);
    const started = Date.now();
    fs.writeFileSync(checksFile!, '');
    const record = (name: string, pass: boolean, value: string) => {
      fs.appendFileSync(checksFile!, checkLine(name, pass, value) + '\n');
    };
    const overTime = () => Date.now() - started > LIMIT_TOTAL_MS;

    let resident: ResidentEngine | undefined;
    let devtools: Devtools | undefined;
    try {
      // The resident engine of the same jar, its brain the stand-in; the chat's agent connects to it.
      resident = await startResidentEngine(engineJar!, path.join(os.tmpdir(), 'jawata-words-window-engine'), 'model-on');
      await seedResidentEngine(resident);
      await vscode.workspace.getConfiguration('jawataChat').update('agent', {
        command: 'java', args: ['-jar', engineJar!, '--acp'], env: resident.env,
      }, vscode.ConfigurationTarget.Global);
      await vscode.commands.executeCommand('jawataChat.disconnectAgent');
      await vscode.commands.executeCommand('jawataChat.openChat');
      await vscode.commands.executeCommand('jawataChat.connectAgent', 'agent');
      // A model that loads at connect has loaded by the end of the warm-up.
      await waitWithProgress('warm-up', 20000);

      devtools = await Devtools.open(port);
      const page = await findChatPage(devtools, Date.now() + 60000);
      assert.ok(page, 'no webview holds the chat input');
      const dt = devtools;
      const evaluate = async (expression: string) => {
        const answer = await dt.call('Runtime.evaluate', { contextId: page.contextId, returnByValue: true, awaitPromise: true, expression }, page.sessionId);
        if (answer.exceptionDetails) { throw new Error(JSON.stringify(answer.exceptionDetails)); }
        return answer.result.value;
      };
      const readField = () => evaluate(`document.querySelector('.input-area textarea').value`) as Promise<string>;
      const readGrey = () => evaluate(`document.querySelector('.phrase-ghost-phrase')?.textContent ?? ''`) as Promise<string>;

      // Wait until the field exists and is enabled, then focus it from the page: no pixel click, no window tool.
      const fieldDeadline = Date.now() + 120000;
      for (;;) {
        const ready = await evaluate(`(() => { const t = document.querySelector('.input-area textarea'); return !!t && !t.disabled; })()`);
        if (ready || Date.now() > fieldDeadline) { break; }
        await pause(1000);
      }
      await evaluate(`document.querySelector('.input-area textarea').focus()`);
      const focused = await evaluate(`document.activeElement && document.activeElement.tagName`);
      assert.strictEqual(focused, 'TEXTAREA', `the input field did not take the focus: the active element is ${focused}`);

      // The wire and grey capture: one install in the page, read back by the helpers below.
      await evaluate(wireInstallScript());
      const readWire = async (): Promise<{ type: string; at: number; requestId: number; index?: number }[]> =>
        JSON.parse(String(await evaluate(`JSON.stringify(window.__w6wire || [])`)));
      const readGreyChanges = async (): Promise<{ at: number; count: number }[]> =>
        JSON.parse(String(await evaluate(`JSON.stringify(window.__w6grey || [])`)));
      /** One WIRE line of a check: the wire events at or after `from`, summarised since `since`. */
      const wireLine = async (name: string, from: number, since: number) => {
        const events = (await readWire()).filter((e) => e.at >= from) as
          { type: 'phraseStart' | 'phraseWord' | 'phraseCorrection'; at: number; requestId: number; index?: number }[];
        fs.appendFileSync(checksFile!, `WIRE ${name} ${wireSummary(events, since)}\n`);
      };

      // Trusted key events through the debugging port, to the chat's page.
      const sendKey = async (params: Record<string, unknown>) => {
        await dt.call('Input.dispatchKeyEvent', { type: 'keyDown', ...params }, page.sessionId);
        await dt.call('Input.dispatchKeyEvent', { type: 'keyUp', key: params.key }, page.sessionId);
      };
      const typeText = async (text: string) => {
        for (const character of text) {
          await sendKey({ key: character, text: character, unmodifiedText: character });
          await pause(150);
        }
        return Date.now();
      };

      /** Poll the grey text every 100 ms for up to 120 s; undefined when it never came or the total limit passed. */
      const waitForGrey = async (step: string): Promise<{ text: string; firstAt: number } | undefined> => {
        const stepStart = Date.now();
        let lastLog = stepStart;
        while (Date.now() - stepStart < GREY_WAIT_MS && !overTime()) {
          const text = await readGrey();
          if (text.trim() !== '') { return { text, firstAt: Date.now() }; }
          if (Date.now() - lastLog >= 10000) {
            lastLog = Date.now();
            console.log(`words-window: ${step} ${Math.round((Date.now() - stepStart) / 1000)} s`);
          }
          await pause(100);
        }
        return undefined;
      };
      const noGreyValue = () => (overTime() ? 'the 14 minute limit passed' : 'no grey text after 120 s');

      // Step 0: the empty field draws nothing before the first key.
      const emptyField = await readField();
      const emptyGrey = await readGrey();
      record('empty-draws-nothing', emptyFieldDrawsNothing(emptyField, emptyGrey),
        `field \"${emptyField}\" grey \"${emptyGrey}\"`);

      // Step 1: type the first letters, wait for the grey words.
      const step1FirstKey = Date.now();
      const lastKeyAt1 = await typeText('I would like');
      const grey1 = await waitForGrey('grey-appeared');
      if (!grey1) {
        record('grey-appeared', false, noGreyValue());
        record('words-rise-one-by-one', false, noGreyValue());
        record('tab-one-word', false, noGreyValue());
        record('shift-tab-whole', false, noGreyValue());
      } else {
        // Wait 3 s, then read the grey changes and the phrase words received since the last key of step 1.
        await pause(3000);
        // the count at the last key is the baseline of the rise; the words received are counted from the first key of the step
        const changes: { at: number; count: number }[] = riseChangesAt(await readGreyChanges(), lastKeyAt1);
        const arrivals: number[] = (await readWire())
          .filter((w) => w.type === 'phraseWord' && w.at >= step1FirstKey)
          .map((w) => w.at);
        const laterCount = changes.length > 0 ? changes[changes.length - 1].count : 0;
        record('grey-appeared', true,
          `first grey word ${grey1.firstAt - lastKeyAt1} ms after the last key; ${greyWordCount(grey1.text)} grey words at once, ${laterCount} after 3 s`);
        const verdict = riseVerdict(changes, arrivals);
        record('words-rise-one-by-one', verdict.pass, verdict.value);
        await wireLine('words-rise-one-by-one', step1FirstKey, lastKeyAt1);

        // Step 2: Tab once takes exactly the next word.
        const grey2 = await readGrey();
        const before2 = await readField();
        await sendKey({ key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        await pause(500);
        const after2 = await readField();
        const taken2 = after2.startsWith(before2) ? after2.slice(before2.length) : after2;
        record('tab-one-word', tabTookOneWord(before2, after2, grey2),
          `before "${before2}" after "${after2}" taken "${taken2}"`);

        // Step 2b: a word other than the grey one: the grey text goes on from his new word.
        const greyBeforeOther = await readGrey();
        const zebraFirstKey = Date.now();
        const zebraLastKey = await typeText(' zebra ');
        const greyAfterOther = await waitForGrey('different-word');
        record('different-word-continues',
          greyAfterOther !== undefined && differentWordContinues(greyBeforeOther, greyAfterOther.text),
          `grey before "${greyBeforeOther}" after "${greyAfterOther?.text ?? ''}"`);

        await wireLine('different-word-continues', zebraFirstKey, zebraLastKey);

        // Step 2c: "teh" then a space becomes "the"; Backspace brings "teh" back.
        const fieldBefore2c = await readField();
        const tehFirstKey = Date.now();
        await typeText('teh');
        const beforeSpace = await readField();
        await sendKey({ key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ', unmodifiedText: ' ' });
        const spaceAt = Date.now();
        let changedAt: number | undefined;
        while (Date.now() - spaceAt < 15000) {
          if ((await readField()) !== beforeSpace + ' ') { changedAt = Date.now(); break; }
          await pause(100);
        }
        const afterSpace = await readField();
        await sendKey({ key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        await pause(500);
        const afterBackspace = await readField();
        const tehValue = `after space "${afterSpace}" after Backspace "${afterBackspace}"`;
        record('teh-the-backspace', typoCorrectedAndRestored('teh ', afterSpace.slice(-4), afterBackspace.slice(-4)),
          `${tehValue} ${afterCorrectionDelay(spaceAt, changedAt)}`);
        await wireLine('teh-the-backspace', tehFirstKey, spaceAt);

        // Step 2d: a project name one keystroke from a common word stays as typed.
        for (let i = 0; i < 4; i++) {
          await sendKey({ key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        }
        const afterDelete = await readField();
        const deleteNote = afterDelete.trimEnd().endsWith(fieldBefore2c.trimEnd())
          ? '' : ` (after the 4 Backspace the field was "${afterDelete}")`;
        await typeText('Forn ');
        await pause(3000);
        const projectField = await readField();
        record('project-name-kept', projectNameKept('Forn ', projectField.slice(-5)), `field "${projectField}"${deleteNote}`);
      }

      // Step 3: select all, type a new text, wait for the grey words, Shift+Tab takes the whole grey text.
      await sendKey({ key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
      await sendKey({ key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
      await typeText('We need to');
      // three grey words at least, so Shift+Tab and Tab cannot be told apart by one word
      const waitForThreeWords = async (): Promise<boolean> => {
        const stepStart = Date.now();
        while (Date.now() - stepStart < GREY_WAIT_MS) {
          if (greyHasWords(await readGrey(), 3)) { return true; }
          await pause(100);
        }
        return false;
      };
      const threeWords = await waitForThreeWords();
      if (!threeWords) {
        record('shift-tab-whole', false, `fewer than three grey words after the wait: ${greyWordCount(await readGrey())}`);
      } else {
        const grey = await readGrey();
        const before3 = await readField();
        await sendKey({ key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
        await pause(500);
        const after3 = await readField();
        record('shift-tab-whole', shiftTabTookWhole(before3, after3, grey), `${greyWordCount(grey)} grey words taken`);
      }

      // The ABC button checks (28i D6 amendment (f)): the button in the send row, its menu of two switches, the choice kept per window.
      const onChat: Evaluator = evaluate;
      /** Select all and delete, as step 3 does. */
      const clearField = async () => {
        await sendKey({ key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
        await sendKey({ key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
      };

      // A1: chat idle: ABC stands before Send in the send row.
      await clearField();
      const idle = abcOrderIdleVerdict(await abcLabels(onChat));
      record('abc-left-of-send-idle', idle.pass, idle.value);

      // A3: the menu holds exactly the two switches, and no button of the page is a microphone (menu open).
      await openMenu(onChat);
      await pause(300);
      const menu = abcMenuVerdict(await menuSwitchTexts(onChat), await pageButtons(onChat));
      record('abc-menu-two-switches-no-mic', menu.pass, menu.value);
      await openMenu(onChat);
      await pause(300);

      // A2: a message is sent while the stand-in holds its prompt (the hold file exists): ABC stands before Stop and Queue.
      fs.writeFileSync(resident.holdFile, '');
      let workingLabels: string[] = [];
      try {
        await evaluate(`document.querySelector('.input-area textarea').focus()`);
        await typeText('hello');
        await sendKey({ key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
        const queueDeadline = Date.now() + 30000;
        for (;;) {
          workingLabels = await abcLabels(onChat);
          if (workingLabels.includes('Queue') || Date.now() > queueDeadline) { break; }
          await pause(500);
        }
        if (workingLabels.includes('Queue')) {
          const working = abcOrderWorkingVerdict(workingLabels);
          record('abc-left-of-stop-queue-working', working.pass, working.value);
        } else {
          record('abc-left-of-stop-queue-working', false, `no Queue button after 30 s, labels: ${workingLabels.join(', ')}`);
        }
      } finally {
        fs.rmSync(resident.holdFile, { force: true });
        const sendDeadline = Date.now() + 60000;
        while (!(await abcLabels(onChat)).includes('Send') && Date.now() < sendDeadline) { await pause(500); }
      }

      // A4: a positive control with both switches on (grey text and a request line), then both off: no grey text, no request line.
      // the engine log lines, or none when the log cannot be read (A4 then counts the requests on the wire)
      const logLines = (): string[] => { try { return resident?.logTail(10000000) ?? []; } catch { return []; } };
      // the text both typings use: the positive control with the switches on and the A4 typing with both off
      const A4_TEXT = 'We need to';
      await clearField();
      const beforeOn = logLines();
      await typeText(A4_TEXT);
      const positiveGrey = await waitForGrey('abc-positive');
      if (!positiveGrey) {
        record('abc-model-off-no-grey-both-off-no-request', false, 'positive control: no grey text with both switches on');
      } else {
        const positive = logLines().slice(beforeOn.length);
        await openMenu(onChat);
        await pause(300);
        const onStates = await menuSwitches(onChat);
        for (let i = 0; i < onStates.length; i++) {
          if (onStates[i]) { await clickSwitch(onChat, i); await pause(300); }
        }
        const offStates = await menuSwitches(onChat);
        await openMenu(onChat);
        await pause(300);
        if (offStates.some((v) => v)) {
          record('abc-model-off-no-grey-both-off-no-request', false, 'switches did not turn off');
        } else {
          await clearField();
          const beforeOff = logLines();
          const typingFrom = Date.now();
          await typeText(A4_TEXT);
          await pause(8000);
          const greyText = await readGrey();
          const afterOff = logLines();
          let requests: number;
          let note = '';
          if (afterOff.length === 0) {
            requests = (await readWire()).filter((e) => e.at >= typingFrom && e.type === 'phraseStart').length;
            note = '; counted on the wire, the engine log could not be read';
          } else {
            requests = completionRequestsAdded(beforeOff, afterOff);
          }
          const none = abcNoGreyNoRequestVerdict(greyText, requests);
          record('abc-model-off-no-grey-both-off-no-request', none.pass, `${none.value}${note}`);
          fs.appendFileSync(checksFile!, `LOG requests ${requests}\n`);
          fs.appendFileSync(checksFile!, `LOG positive-lines ${positive.length}\n`);
        }
      }

      // A5: the choice is kept: Words on, Sentences off; the editor closes, the chat opens again, the switches read back the same.
      await openMenu(onChat);
      await pause(300);
      const set = await setSwitchesTo(onChat, [true, false]);
      await openMenu(onChat);
      await pause(300);
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await pause(2000);
      await vscode.commands.executeCommand('jawataChat.openChat');
      const reopened = await findChatPage(dt, Date.now() + 60000);
      assert.ok(reopened, 'the chat did not open again: no webview holds the chat input');
      const onReopened: Evaluator = (expression) => evaluateOn(dt, reopened!, expression);
      const reopenedFieldDeadline = Date.now() + 60000;
      while (Date.now() < reopenedFieldDeadline && !(await onReopened(`!!document.querySelector('.input-area textarea')`))) {
        await pause(1000);
      }
      await openMenu(onReopened);
      await pause(300);
      const read = await menuSwitches(onReopened);
      await openMenu(onReopened);
      const kept = abcSwitchesKeptVerdict(set, read);
      record('abc-switches-kept-on-reopen', kept.pass, kept.value);
      await pause(5000);
      // The first resident engine has the model switch on, so it loads the model legitimately and a count over its log can never be 0.
      // The check therefore runs on a SECOND engine that starts with the model switch off and sends no request (audit R2-1): a model load
      // at that engine's connection open is in its whole log, which is counted from the first line.
      await resident?.stop();
      resident = await startResidentEngine(engineJar!, path.join(os.tmpdir(), 'jawata-words-window-engine-off'), 'model-off');
      await seedResidentEngine(resident);
      await vscode.workspace.getConfiguration('jawataChat').update('agent', {
        command: 'java', args: ['-jar', engineJar!, '--acp'], env: resident.env,
      }, vscode.ConfigurationTarget.Global);
      await vscode.commands.executeCommand('jawataChat.disconnectAgent');
      await vscode.commands.executeCommand('jawataChat.openChat');
      await vscode.commands.executeCommand('jawataChat.connectAgent', 'agent');
      const offPage = await findChatPage(dt, Date.now() + 60000);
      assert.ok(offPage, 'the chat did not open for the model-off engine: no webview holds the chat input');
      const onOff: Evaluator = (expression) => evaluateOn(dt, offPage!, expression);
      const offFieldDeadline = Date.now() + 60000;
      while (Date.now() < offFieldDeadline && !(await onOff(`!!document.querySelector('.input-area textarea')`))) {
        await pause(1000);
      }
      // The switches are set to [true, false] as A5 sets them; setSwitchesTo clicks only a switch that differs, so a chat that keeps them changes nothing.
      await openMenu(onOff);
      await pause(300);
      await setSwitchesTo(onOff, [true, false]);
      await openMenu(onOff);
      // No text is typed into the field here, so no request wants the model.
      await pause(5000);
      const wholeLog = logLines();
      if (wholeLog.length === 0) {
        record('abc-model-off-no-model-load', false, 'the engine log could not be read');
      } else {
        const noLoad = abcModelOffNoLoadVerdict(modelLoadsInLog(wholeLog));
        record('abc-model-off-no-model-load', noLoad.pass, noLoad.value);
      }

      const failed = fs.readFileSync(checksFile!, 'utf8').split('\n')
        .filter(line => line.startsWith('CHECK ') && line.split(' ')[2] === 'fail');
      assert.deepStrictEqual(failed, [], `CHECK lines failed: ${failed.join(' | ')}`);
    } finally {
      devtools?.close();
      await resident?.stop();
    }
  });
});

/** Wait for a number of milliseconds, writing a progress line to the console every 10 seconds. */
async function waitWithProgress(step: string, milliseconds: number): Promise<void> {
  const start = Date.now();
  let lastLog = start;
  while (Date.now() - start < milliseconds) {
    await pause(1000);
    if (Date.now() - lastLog >= 10000) {
      lastLog = Date.now();
      console.log(`words-window: ${step} ${Math.round((Date.now() - start) / 1000)} s`);
    }
  }
}

/**
 * Find the webview whose document holds the chat's input field, by probing each webview target over the debugging port until one
 * answers; gives up at the deadline and answers undefined.
 */
async function findChatPage(devtools: Devtools, deadline: number): Promise<{ sessionId: string; contextId: number; url: string } | undefined> {
  while (Date.now() < deadline) {
    const { targetInfos } = await devtools.call('Target.getTargets');
    for (const target of targetInfos.filter((t: any) => String(t.url).startsWith('vscode-webview://'))) {
      const { sessionId } = await devtools.call('Target.attachToTarget', { targetId: target.targetId, flatten: true });
      const before = devtools.events.length;
      await devtools.call('Runtime.enable', {}, sessionId);
      await pause(300);
      const contexts = devtools.events.slice(before)
        .filter(e => e.sessionId === sessionId && e.method === 'Runtime.executionContextCreated')
        .map(e => e.params.context.id as number);
      for (const contextId of contexts) {
        const probe = await devtools.call('Runtime.evaluate', {
          contextId, returnByValue: true, expression: `document.querySelector('.input-area textarea') ? 1 : -1`,
        }, sessionId).catch(() => undefined);
        if (probe?.result?.value === 1) { return { sessionId, contextId, url: String(target.url) }; }
      }
    }
    await pause(1000);
  }
  return undefined;
}

/** A resident engine the test started for the chat's agent setting: the address and key the bridge needs, the process and its log. */
interface ResidentEngine {
  env: Record<string, string>;
  /** The file whose existence holds the stand-in's prompt (the hold mode of p1-hold-standin.py); created and deleted by the test. */
  holdFile: string;
  logTail(count?: number): string[];
  stop(): Promise<void>;
}

/** Runs one expression in a page of the chat, the same way the test body's evaluate does (Runtime.evaluate, returned by value). */
async function evaluateOn(dt: Devtools, page: { sessionId: string; contextId: number }, expression: string): Promise<any> {
  const answer = await dt.call('Runtime.evaluate', { contextId: page.contextId, returnByValue: true, awaitPromise: true, expression }, page.sessionId);
  if (answer.exceptionDetails) { throw new Error(JSON.stringify(answer.exceptionDetails)); }
  return answer.result.value;
}

/** Runs one expression in the chat's page and answers its value. */
type Evaluator = (expression: string) => Promise<any>;

/** The texts of the buttons of the send row, in page order, menu closed. */
async function abcLabels(ev: Evaluator): Promise<string[]> {
  return JSON.parse(String(await ev(
    `JSON.stringify(Array.from(document.querySelectorAll('.input-send-row button')).map(b => (b.textContent || '').trim()))`)));
}

/** Clicks the ABC button, which opens the menu when it is closed and closes it when it is open. */
async function openMenu(ev: Evaluator): Promise<void> {
  await ev(`document.querySelector('.completion-abc')?.click()`);
}

/** The texts of the menu's switch buttons, in order. */
async function menuSwitchTexts(ev: Evaluator): Promise<string[]> {
  return JSON.parse(String(await ev(
    `JSON.stringify(Array.from(document.querySelectorAll('.completion-menu [role=switch]')).map(b => (b.textContent || '').trim()))`)));
}

/** The menu's switches as booleans (aria-checked), in order. */
async function menuSwitches(ev: Evaluator): Promise<boolean[]> {
  return JSON.parse(String(await ev(
    `JSON.stringify(Array.from(document.querySelectorAll('.completion-menu [role=switch]')).map(b => b.getAttribute('aria-checked') === 'true'))`)));
}

/** Clicks the menu's switch with this index (the menu open). */
async function clickSwitch(ev: Evaluator, index: number): Promise<void> {
  await ev(`document.querySelectorAll('.completion-menu [role=switch]')[${index}]?.click()`);
}

/** Clicks each switch whose value differs from the desired one, then answers the switches read back (menu open). */
async function setSwitchesTo(ev: Evaluator, desired: boolean[]): Promise<boolean[]> {
  const now = await menuSwitches(ev);
  for (let i = 0; i < desired.length; i++) {
    if (now[i] !== desired[i]) { await clickSwitch(ev, i); await new Promise(r => setTimeout(r, 300)); }
  }
  return menuSwitches(ev);
}

/** Every button of the page with its text, title and aria-label. */
async function pageButtons(ev: Evaluator): Promise<{ text: string; title: string; ariaLabel: string }[]> {
  return JSON.parse(String(await ev(
    `JSON.stringify(Array.from(document.querySelectorAll('button')).map(b => ({ text: (b.textContent || '').trim(), title: b.getAttribute('title') || '', ariaLabel: b.getAttribute('aria-label') || '' })))`)));
}

/** A free TCP port on the loopback address: listen on port 0, read the number the system gave, and close again. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as net.AddressInfo;
      server.close(() => resolve(address.port));
    });
  });
}

/** The folder of the java program on the test process's PATH; the /usr/bin folder when none of them holds it. */
function javaFolder(): string {
  const folders = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  return folders.find(folder => fs.existsSync(path.join(folder, 'java'))) ?? '/usr/bin';
}

/**
 * Starts ONE resident engine of the same jar the chat's bridge uses, so the bridge finds a resident engine at JAWATA_URL. The engine
 * runs in a clean environment, its brain is the P1 stand-in agent (never a real agent program), its data folder and its log sit in
 * the scratch folder, and it is answered once `health_check` answers. Stopped with `stop()`: only the child the test started is
 * killed, first by a plain kill, then by SIGKILL after 10 s.
 */
async function startResidentEngine(engineJar: string, scratch: string, label: string): Promise<ResidentEngine> {
  const standIn = '/home/harald/CursorProjects/jawata-plans/sprint-28/mcp/28i-evidence/b1-cut/proof-evidence/p1-standin.py';
  if (!fs.existsSync(standIn)) { throw new Error('the stand-in p1-standin.py is missing'); }
  fs.rmSync(scratch, { recursive: true, force: true });
  for (const folder of ['bin', 'home', 'root', 'seats', 'logs']) { fs.mkdirSync(path.join(scratch, folder), { recursive: true }); }
  // The stand-in is copied into the scratch bin and only read from the evidence folder, never written there.
  const standInCopy = path.join(scratch, 'bin', 'p1-standin.py');
  fs.copyFileSync(standIn, standInCopy);
  fs.chmodSync(standInCopy, 0o755);
  // The hold wrapper (packages/vscode/p2/p1-hold-standin.py) loads the plain copy beside it; it is the chat's brain.
  const holdWrapper = path.resolve(__dirname, '..', '..', 'p2', 'p1-hold-standin.py');
  const holdCopy = path.join(scratch, 'bin', 'p1-hold-standin.py');
  fs.copyFileSync(holdWrapper, holdCopy);
  fs.chmodSync(holdCopy, 0o755);
  const holdFile = path.join(scratch, 'hold.flag');

  const port = await freePort();
  const token = crypto.randomBytes(16).toString('hex');
  const home = path.join(scratch, 'home');
  const standInEnv = {
    P1_LOGDIR: path.join(scratch, 'logs'), P1_SEATDIR: path.join(scratch, 'seats'), P1_HIRE_LIMIT: '150',
    P1_HOLD_FILE: holdFile, P1_HOLD_MAX: '90',
  };
  const env: Record<string, string> = {
    HOME: home,
    PATH: `${javaFolder()}:/usr/bin:/bin`,
    LANG: 'C.UTF-8',
    JAVA_TOOL_OPTIONS: `-Duser.home=${home}`,
    JAWATA_AGENT_BRAIN: JSON.stringify({ command: [holdCopy], env: standInEnv }),
    JAWATA_AGENT_HIRE_BRAINS: JSON.stringify({ cursor: { command: ['python3', standInCopy], env: standInEnv, vendor: 'Standin', model: '' } }),
    JAWATA_AGENT_SEATS_DIR: path.join(scratch, 'seats'),
  };

  const logPath = path.join(scratch, 'engine.log');
  const log = fs.openSync(logPath, 'w');
  const child: ChildProcess = spawn('java', [
    engineHeapArgument(process.env.JAWATA_Z16_ENGINE_HEAP), '-Djawata.embed.disabled=true', '-jar', engineJar,
    '-data', path.join(scratch, 'root'), '-port', String(port), '-token', token,
  ], { env, stdio: ['ignore', log, log] });
  child.on('error', () => undefined);
  fs.closeSync(log);

  function logTail(count = 60): string[] {
    try { return fs.readFileSync(logPath, 'utf8').split('\n').slice(-count); } catch { return []; }
  }
  const exited = () => child.exitCode !== null || child.signalCode !== null;

  const deadline = Date.now() + 120000;
  for (;;) {
    if (exited()) { throw new Error(`the resident engine for ${label} exited before it answered: ${logTail().join('\n')}`); }
    try {
      const answer = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Mcp-Session-Id': `words-window-${label}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'health_check', arguments: {} } }),
        signal: AbortSignal.timeout(60000),
      });
      if ((await answer.text()).includes('status')) { break; }
    } catch {
      // not up yet: asked again below
    }
    if (Date.now() > deadline) { throw new Error(`the resident engine for ${label} did not answer in 120 s: ${logTail().join('\n')}`); }
    await pause(1000);
  }

  return {
    env: { JAWATA_URL: `http://127.0.0.1:${port}`, JAWATA_KEY: token },
    holdFile,
    logTail,
    stop: async () => {
      if (exited()) { return; }
      child.kill();
      await Promise.race([new Promise<void>(resolve => child.once('exit', () => resolve())), pause(10000)]);
      if (!exited()) { child.kill('SIGKILL'); }
    },
  };
}

/**
 * One tools/call over the resident engine's HTTP door. Throws with the raw answer text when the call fails, the tool answers
 * success false or the result is an error; otherwise answers the parsed tool answer (see toolAnswer).
 */
async function callResident(resident: ResidentEngine, name: string, args: Record<string, unknown>): Promise<Record<string, any>> {
  const answer = await fetch(`${resident.env.JAWATA_URL}/mcp`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${resident.env.JAWATA_KEY}`, 'Mcp-Session-Id': 'words-window-seed', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    signal: AbortSignal.timeout(60000),
  });
  const text = await answer.text();
  const parsed = toolAnswer(text);
  if (!answer.ok || parsed.success === false || /"isError"\s*:\s*true/.test(text)) {
    throw new Error(`${name} refused (${answer.status}): ${text}`);
  }
  return parsed;
}

/**
 * Loads the tiny Java project into the resident engine, stores the his texts of the word 'the' through transcript_append, and
 * waits until transcript_verify finds the first of them, at most 30 s. Throws naming what did not arrive.
 */
async function seedResidentEngine(resident: ResidentEngine): Promise<void> {
  const projectDir = path.join(os.tmpdir(), 'jawata-words-window-project');
  fs.rmSync(projectDir, { recursive: true, force: true });
  for (const file of tinyJavaProject('Forn')) {
    const target = path.join(projectDir, file.relativePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }
  const loaded = await callResident(resident, 'load_project', { projectPath: projectDir });
  if (!projectLoaded(loaded)) {
    throw new Error(`load_project did not load the project: ${JSON.stringify(loaded)}`);
  }

  const texts = hisWordMessages('the', 3);
  const base = Date.now();
  for (let index = 0; index < texts.length; index++) {
    const appended = await callResident(resident, 'experience', {
      kind: 'transcript_append', session: 'words-window-his', key: `words-window-${index}`, client: 'claude-code',
      capture: 'turn', his: texts[index], ts: new Date(base + index * 1000).toISOString(),
    });
    const stored = transcriptAppended(appended);
    if (!stored.ok) {
      throw new Error(`transcript_append did not store message ${index}: ${stored.why}`);
    }
  }

  const deadline = Date.now() + 30000;
  for (;;) {
    const answer = await callResident(resident, 'experience', { kind: 'transcript_verify', quote: texts[0] });
    if (transcriptArrived(answer)) { return; }
    if (Date.now() > deadline) {
      throw new Error(`the his texts did not arrive in the resident engine within 30 s (the first one, "${texts[0]}"): ${JSON.stringify(answer)}`);
    }
    await pause(1000);
  }
}
