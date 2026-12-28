// JAWATA_Z16_ENGINE_HEAP sets the heap of the resident engine this test starts: default 768m, such as 3g.
// JAWATA_Z16_LAG_SLASH=1 types the same text with a leading / so the chat asks the engine for nothing (the baseline of the lag figures); the label is then model-asked-nothing.
import * as assert from 'assert';
import * as fs from 'fs';
import { ChildProcess, spawn } from 'child_process';
import * as crypto from 'crypto';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { Devtools } from './devtools';
import { Keystroke, Outcome, Shown, Summary, engineHeapArgument, labelAllowed, phraseOutcomes, summarize, typedText, verdict } from './lag-figures';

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
    const slash = process.env.JAWATA_Z16_LAG_SLASH === '1';
    assert.ok(labelAllowed(label, slash), `JAWATA_Z16_LABEL is model-on or model-off, or model-asked-nothing with JAWATA_Z16_LAG_SLASH=1, got '${label}'`);
    const engineJar = process.env.JAWATA_ENGINE_JAR;
    assert.ok(engineJar, 'JAWATA_ENGINE_JAR names the engine jar');
    const port = Number(process.env.JAWATA_Z16_PORT ?? 9333);
    const spacing = Number(process.env.JAWATA_Z16_SPACING ?? 200);
    const warmup = Number(process.env.JAWATA_Z16_WARMUP_MS ?? 20000);
    const text = typedText(process.env.JAWATA_Z16_TEXT ?? 'fix the failing build and run the tests again after that ', slash);
    const engineArgs: string[] = JSON.parse(process.env.JAWATA_Z16_ENGINE_ARGS ?? '[]');
    const engineEnv: Record<string, string> = JSON.parse(process.env.JAWATA_Z16_ENGINE_ENV ?? '{}');

    // The engine's own agent face, so the completion requests reach the real engine.
    // Without a JAWATA_URL the agent's bridge needs a resident engine: start one of the same jar, with the stand-in as its brain.
    const resident = engineEnv.JAWATA_URL ? undefined
      : await startResidentEngine(engineJar, path.join(os.tmpdir(), `jawata-z16-lag-engine-${label}`), label);
    await vscode.workspace.getConfiguration('jawataChat').update('agent', {
      command: 'java', args: ['-jar', engineJar, '--acp', ...engineArgs], env: resident ? { ...engineEnv, ...resident.env } : engineEnv,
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

      // Wait until the field exists and is enabled (a disabled field cannot take the focus), polling once a second and recording a timeline.
      const focusWait = Number(process.env.JAWATA_Z16_FOCUS_WAIT_MS ?? 120000);
      const focusStart = Date.now();
      const timeline: { atMs: number; disabled: boolean | null; textareaExists: boolean; hasFocus: boolean; visibilityState: string }[] = [];
      const firstDiagnostic = await focusDiagnostics(evaluate);
      let poll = firstDiagnostic;
      for (;;) {
        timeline.push({
          atMs: Date.now() - focusStart, disabled: poll.disabled, textareaExists: poll.textareaExists,
          hasFocus: poll.hasFocus, visibilityState: poll.visibilityState,
        });
        if (poll.textareaExists && !poll.disabled) { break; }
        if (Date.now() - focusStart >= focusWait) { break; }
        await pause(1000);
        poll = await focusDiagnostics(evaluate);
      }

      // Focus the field from the page, and assert it took: no pixel click, no window tool.
      await evaluate(`document.querySelector('.input-area textarea').focus()`);
      const focused = await evaluate(`document.activeElement && document.activeElement.tagName`);

      // The diagnostic JSON is written before the assertion, on success and on failure.
      const lastDiagnostic = await focusDiagnostics(evaluate);
      const focusFile = path.join(out!, `${label}-focus.json`);
      fs.mkdirSync(out!, { recursive: true });
      fs.writeFileSync(focusFile, JSON.stringify({
        first: firstDiagnostic, last: lastDiagnostic, timeline, focused, hostLogs: hostLogTails(),
        engineLog: resident ? resident.logTail() : null,
      }, null, 1));
      console.log(`z16-lag ${label} focus: ${JSON.stringify({
        disabled: lastDiagnostic.disabled, hasFocus: lastDiagnostic.hasFocus, visibilityState: lastDiagnostic.visibilityState,
        timelineFirst: timeline[0], timelineLast: timeline[timeline.length - 1],
      })}`);
      assert.strictEqual(focused, 'TEXTAREA',
        `the input field did not take the focus: the active element is ${focused}; diagnostics in ${focusFile}`);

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
        leadingSlash: slash,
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
        engineLogAfter: resident ? resident.logTail(200) : null,
      };
      fs.mkdirSync(out!, { recursive: true });
      fs.writeFileSync(path.join(out!, `${label}.json`), JSON.stringify(result, null, 1));
      console.log(`z16-lag ${label}: keystroke to character median ${figure1.median} slowest5 ${figure1.slowest5} ms; ` +
        `whole phrase median ${figure2.median} slowest5 ${figure2.slowest5} ms of ${asks} asks (drawn ${counts['drawn-in-time']})`);
    } finally {
      devtools.close();
      await resident?.stop();
    }
  });
});

/**
 * What the chat's page shows about the input field, read inside the page: whether the field exists, its disabled and read-only state,
 * its parent's class list (the class `disabled` is drawn when the field is disabled), its placeholder, its rectangle, its computed
 * display, visibility and opacity, whether an ancestor is display:none or hidden, the document's focus and visibility, whether the
 * page is the top window and its address, the active element's path (and the same inside an iframe when readable), and the messages drawn.
 */
const DIAGNOSE = `(() => {
  const t = document.querySelector('.input-area textarea');
  const parent = t ? t.closest('.input-area') : document.querySelector('.input-area');
  const hiddenAncestor = (el) => { for (let n = el; n; n = n.parentElement) { if (n.hidden || getComputedStyle(n).display === 'none') { return true; } } return false; };
  const nodePath = (el) => { const out = []; for (let n = el; n && n.nodeType === 1; n = n.parentElement) { out.push({ tag: n.tagName, id: n.id || null, cls: n.getAttribute('class') }); } return out; };
  const active = document.activeElement;
  let inner = null;
  if (active && active.tagName === 'IFRAME') { try { inner = active.contentDocument ? nodePath(active.contentDocument.activeElement) : null; } catch (e) { inner = 'unreadable'; } }
  const style = t ? getComputedStyle(t) : null;
  const r = t ? t.getBoundingClientRect() : null;
  return {
    textareaExists: !!t,
    disabled: t ? t.disabled : null,
    readOnly: t ? t.readOnly : null,
    parentClass: parent ? parent.getAttribute('class') : null,
    placeholder: t ? t.getAttribute('placeholder') : null,
    rect: r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null,
    display: style ? style.display : null,
    visibility: style ? style.visibility : null,
    opacity: style ? style.opacity : null,
    hiddenAncestor: t ? hiddenAncestor(t) : null,
    hasFocus: document.hasFocus(),
    visibilityState: document.visibilityState,
    isTopWindow: window === window.top,
    href: location.href,
    activeElementPath: nodePath(active),
    activeIframeInner: inner,
    messageChildren: document.querySelectorAll('.messages > *').length,
  };
})()`;

/** The page's diagnostic answer for the input field, read through the page's own evaluate helper. */
async function focusDiagnostics(evaluate: (expression: string) => Promise<any>): Promise<any> {
  return evaluate(DIAGNOSE);
}

/**
 * The tails of the window's host logs: the last 60 lines of each file, at most 6 files, found by walking the user-data folder's logs
 * (the same folder .vscode-test.z16-lag.mjs empties), the exthost and jawata logs first, then newest first. Diagnosis only.
 */
function hostLogTails(): { file: string; tail: string[] }[] {
  const root = path.join(os.tmpdir(), 'jawata-z16-lag-user', 'logs');
  const found: { file: string; mtime: number }[] = [];
  const walk = (folder: string) => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) { walk(full); }
      else if (entry.isFile() && entry.name.endsWith('.log')) { found.push({ file: full, mtime: fs.statSync(full).mtimeMs }); }
    }
  };
  walk(root);
  const rank = (file: string) => /exthost|jawata/.test(file) ? 0 : 1;
  found.sort((a, b) => rank(a.file) - rank(b.file) || b.mtime - a.mtime);
  return found.slice(0, 6).map(({ file }) => ({ file, tail: fs.readFileSync(file, 'utf8').split('\n').slice(-60) }));
}

/** A resident engine the test started for the chat's agent setting: the address and key the bridge needs, the process and its log. */
interface ResidentEngine {
  env: Record<string, string>;
  logTail(count?: number): string[];
  stop(): Promise<void>;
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
 * Starts ONE resident engine of the same jar the chat's bridge uses (JAWATA_Z16_LAG's engine jar), so the bridge finds a resident engine
 * at JAWATA_URL and does not exit with `no resident named`. The engine runs in a clean environment (no inherited variables: HOME, LANG,
 * JAVA_TOOL_OPTIONS and a PATH of the java folder and /usr/bin and /bin), its brain is the P1 stand-in agent (never a real agent program),
 * its data folder and its log sit in the scratch folder, and it is answered once `health_check` answers. Stopped with `stop()`: only
 * the child the test started is killed, first by a plain kill, then by SIGKILL after 10 s.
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

  const port = await freePort();
  const token = crypto.randomBytes(16).toString('hex');
  const home = path.join(scratch, 'home');
  const standInEnv = { P1_LOGDIR: path.join(scratch, 'logs'), P1_SEATDIR: path.join(scratch, 'seats'), P1_HIRE_LIMIT: '150' };
  const env: Record<string, string> = {
    HOME: home,
    PATH: `${javaFolder()}:/usr/bin:/bin`,
    LANG: 'C.UTF-8',
    JAVA_TOOL_OPTIONS: `-Duser.home=${home}`,
    JAWATA_AGENT_BRAIN: JSON.stringify({ command: [standInCopy], env: standInEnv }),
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
        headers: { 'Authorization': `Bearer ${token}`, 'Mcp-Session-Id': `z16-lag-${label}`, 'Content-Type': 'application/json' },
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
    logTail,
    stop: async () => {
      if (exited()) { return; }
      child.kill();
      await Promise.race([new Promise<void>(resolve => child.once('exit', () => resolve())), pause(10000)]);
      if (!exited()) { child.kill('SIGKILL'); }
    },
  };
}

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
