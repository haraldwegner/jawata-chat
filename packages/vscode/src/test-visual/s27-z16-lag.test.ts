import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Devtools } from './devtools';
import { Keystroke, Outcome, Shown, Summary, phraseOutcomes, summarize, verdict } from './lag-figures';

/** Wait for a number of milliseconds. */
const pause = (milliseconds: number) => new Promise(r => setTimeout(r, milliseconds));

/** The limit the phrase and the keystroke are judged against, in ms: the 200 ms of Sprint 28i Stage 3.7r. */
const LIMIT_MS = 200;

/** Ninety percent of the keys must be marked on the page, or there is nothing to measure. */
const MARKED_SHARE = 0.9;

/**
 * The page's own side of the measurement, installed before typing: a mark on each trusted keystroke and on the frame after its input,
 * the long tasks, each phrase drawn (with the text the field held and the time it was drawn), and how often a phrase was still shown
 * when a later key went down.
 */
const INSTALL = `(() => {
  const z = window.__z16lag = { keys: [], long: [], shown: [], kept: 0 };
  addEventListener('keydown', e => {
    if (!e.isTrusted || e.key.length !== 1) { return; }
    if (document.querySelector('.phrase-ghost-phrase')?.textContent) { z.kept++; }
    z.keys.push({ down: e.timeStamp, key: e.key });
  }, true);
  addEventListener('input', () => {
    const k = z.keys[z.keys.length - 1];
    if (!k || k.input !== undefined) { return; }
    k.input = performance.now();
    requestAnimationFrame(() => {
      k.raf = performance.now();
      const channel = new MessageChannel();
      channel.port1.onmessage = () => { k.afterFrame = performance.now(); };
      channel.port2.postMessage(0);
    });
  }, true);
  new PerformanceObserver(list => { for (const e of list.getEntries()) { z.long.push({ start: e.startTime, duration: e.duration }); } }).observe({ type: 'longtask', buffered: true });
  let last = '';
  new MutationObserver(() => {
    const phrase = document.querySelector('.phrase-ghost-phrase')?.textContent ?? '';
    if (!phrase) { last = ''; return; }
    if (phrase === last) { return; }
    last = phrase;
    const entry = { text: document.querySelector('.input-area textarea').value, phrase, at: performance.now() };
    z.shown.push(entry);
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => { entry.at = performance.now(); };
      channel.port2.postMessage(0);
    });
  }).observe(document.querySelector('.input-editor-wrap'), { subtree: true, childList: true, characterData: true });
  return 'installed';
})()`;

/** The marks the page wrote, as the test reads them back. */
interface Marks {
  keys: { down: number; key: string; input?: number; raf?: number; afterFrame?: number }[];
  long: { start: number; duration: number }[];
  shown: Shown[];
  kept: number;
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

/**
 * Sprint 28i Stage 3.7r: the typing lag of the chat's reply input, with the engine's built-in model on or off (JAWATA_Z16_LABEL).
 * Figure 1 is the keystroke to the character on the next frame; figure 2 is the blank that asks for a phrase to the whole grey phrase
 * drawn after the caret. The keys are trusted key events sent through the debugging port to the chat's page, one every
 * JAWATA_Z16_SPACING ms. Evidence for a person to read, not a gate: it fails only when it could not measure.
 */
suite('Visual: the chat input typing lag with the built-in model (z16 lag)', function () {
  this.timeout(300000);

  test('one key every spacing: keystroke to character and the phrase to the whole phrase', async function () {
    const out = process.env.JAWATA_Z16_LAG_OUT;
    if (!out) { this.skip(); }
    const label = process.env.JAWATA_Z16_LABEL ?? '';
    assert.ok(label === 'model-on' || label === 'model-off', `JAWATA_Z16_LABEL is model-on or model-off, got '${label}'`);
    const engineJar = process.env.JAWATA_ENGINE_JAR;
    assert.ok(engineJar, 'JAWATA_ENGINE_JAR names the engine jar');
    const port = Number(process.env.JAWATA_Z16_PORT ?? 9333);
    const spacing = Number(process.env.JAWATA_Z16_SPACING ?? 200);
    const warmup = Number(process.env.JAWATA_Z16_WARMUP_MS ?? 20000);
    const text = process.env.JAWATA_Z16_TEXT ?? 'fix the failing build and run the tests again after that ';
    const engineArgs: string[] = JSON.parse(process.env.JAWATA_Z16_ENGINE_ARGS ?? '[]');
    const engineEnv: Record<string, string> = JSON.parse(process.env.JAWATA_Z16_ENGINE_ENV ?? '{}');

    // The engine's own agent face, so the completion requests reach the real engine.
    await vscode.workspace.getConfiguration('jawataChat').update('agent', {
      command: 'java', args: ['-jar', engineJar, '--acp', ...engineArgs], env: engineEnv,
    }, vscode.ConfigurationTarget.Global);
    await vscode.commands.executeCommand('jawataChat.disconnectAgent');
    await vscode.commands.executeCommand('jawataChat.openChat');
    await vscode.commands.executeCommand('jawataChat.connectAgent', 'agent');
    // A model that loads at connect has loaded by the end of the warm-up.
    await pause(warmup);

    const devtools = await Devtools.open(port);
    try {
      const page = await findChatPage(devtools, Date.now() + 60000);
      assert.ok(page, 'no webview holds the chat input');
      const evaluate = async (expression: string) => {
        const answer = await devtools.call('Runtime.evaluate', { contextId: page.contextId, returnByValue: true, awaitPromise: true, expression }, page.sessionId);
        if (answer.exceptionDetails) { throw new Error(JSON.stringify(answer.exceptionDetails)); }
        return answer.result.value;
      };

      // Focus the field from the page, and assert it took: no pixel click, no window tool.
      await evaluate(`document.querySelector('.input-area textarea').focus()`);
      const focused = await evaluate(`document.activeElement && document.activeElement.tagName`);
      assert.strictEqual(focused, 'TEXTAREA', `the input field did not take the focus: the active element is ${focused}`);

      // Diagnosis, read once before typing: the focus, the visibility, the field's and the chat frame's rectangles in the window.
      const fieldRect = await evaluate(`(() => { const r = document.querySelector('.input-area textarea').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
      const focusState = await evaluate(`({ hasFocus: document.hasFocus(), visibilityState: document.visibilityState })`);
      const iframeRect = await chatFrameRect(devtools, page.url);

      await evaluate(INSTALL);

      // Every key is a trusted key event to the page, due at start + i * spacing on a schedule that does not drift.
      const dispatch = (type: 'keyDown' | 'keyUp', character: string) => devtools.call('Input.dispatchKeyEvent',
        type === 'keyDown' ? { type, key: character, text: character, unmodifiedText: character } : { type, key: character },
        page.sessionId);
      const start = Date.now();
      const schedule: { due: number; dispatched: number }[] = [];
      const sends: Promise<unknown>[] = [];
      for (let i = 0; i < text.length; i++) {
        const due = start + i * spacing;
        const wait = due - Date.now();
        if (wait > 0) { await pause(wait); }
        schedule.push({ due, dispatched: Date.now() });
        sends.push(dispatch('keyDown', text[i]).then(() => dispatch('keyUp', text[i])));
      }
      await Promise.all(sends);
      await pause(2000);

      const found = await evaluate(`document.querySelector('.input-area textarea').value`);
      assert.strictEqual(found, text, `the typed text did not all reach the field: typed '${text}', found '${found}'`);

      const marks: Marks = JSON.parse(await evaluate(`JSON.stringify(window.__z16lag)`));
      const marked = marks.keys.filter(k => k.afterFrame !== undefined);
      assert.ok(marked.length >= MARKED_SHARE * text.length,
        `only ${marked.length} of ${text.length} keystrokes were marked on the page`);

      // Figure 1: the keystroke to the character on the next frame, over every marked key.
      const figure1: Summary = summarize(marked.map(k => round1(k.afterFrame! - k.down)));

      // Figure 2: the blank that asks for a phrase to the whole phrase drawn after the caret.
      const keys: Keystroke[] = [];
      text.split('').forEach((character, i) => {
        const down = marks.keys[i];
        if (!down) { return; }
        keys.push({
          index: i,
          downAt: down.down,
          endsWord: character === ' ' && (i === 0 || text[i - 1] !== ' '),
          textAfter: text.slice(0, i + 1),
        });
      });
      const outcomes: Outcome[] = phraseOutcomes(keys, marks.shown, LIMIT_MS);
      const inTime = outcomes.filter(o => o.outcome === 'drawn-in-time').map(o => o.delayMs as number);
      const figure2: Summary = summarize(inTime.map(round1));
      const counts = {
        'drawn-in-time': outcomes.filter(o => o.outcome === 'drawn-in-time').length,
        'drawn-late': outcomes.filter(o => o.outcome === 'drawn-late').length,
        none: outcomes.filter(o => o.outcome === 'none').length,
      };
      const asks = keys.filter(k => k.endsWord).length;

      const longTasks = marks.long.map(l => round1(l.duration));
      const result = {
        label,
        engineArgs,
        keySpacingMs: spacing,
        text,
        keystrokes: text.length,
        marked: marked.length,
        keySchedule: schedule.map(s => ({ dueOffsetMs: s.due - start, dispatchedOffsetMs: s.dispatched - start })),
        figure1KeystrokeToCharacterMs: { summary: figure1, verdict200: verdict(figure1, LIMIT_MS) },
        figure2WholePhraseMs: { summary: figure2, verdict200: verdict(figure2, LIMIT_MS), asks, outcomes: counts },
        phraseVisibleWhenNextKeyWent: marks.kept,
        longTasks: { count: longTasks.length, durationsMs: longTasks },
        diagnostics: { ...focusState, textareaRect: fieldRect, chatFrameRect: iframeRect },
      };
      fs.mkdirSync(out!, { recursive: true });
      fs.writeFileSync(path.join(out!, `${label}.json`), JSON.stringify(result, null, 1));
      console.log(`z16-lag ${label}: keystroke to character median ${figure1.median} slowest5 ${figure1.slowest5} ms; ` +
        `whole phrase median ${figure2.median} slowest5 ${figure2.slowest5} ms of ${asks} asks (drawn ${counts['drawn-in-time']})`);
    } finally {
      devtools.close();
    }
  });
});

/** One decimal place, the precision the figures are written with. */
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * The chat frame's rectangle in the workbench page, found by the frame's source address, or null when the workbench page or the frame
 * cannot be read. Diagnosis only: a missing rectangle does not fail the measurement.
 */
async function chatFrameRect(devtools: Devtools, pageUrl: string): Promise<{ x: number; y: number } | null> {
  try {
    const { targetInfos } = await devtools.call('Target.getTargets');
    const workbench = targetInfos.find((t: any) => t.type === 'page' && String(t.url).includes('workbench'));
    if (!workbench) { return null; }
    const { sessionId } = await devtools.call('Target.attachToTarget', { targetId: workbench.targetId, flatten: true });
    const answer = await devtools.call('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => { const f = [...document.querySelectorAll('iframe.webview')].find(f => f.src === ${JSON.stringify(pageUrl)}); const r = f && f.getBoundingClientRect(); return r ? { x: r.x, y: r.y } : null; })()`,
    }, sessionId);
    return answer.result.value ?? null;
  } catch {
    return null;
  }
}
