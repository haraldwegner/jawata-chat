// JAWATA_NR_OUT, JAWATA_NR_SCENARIO (s1 or s2) and the other JAWATA_NR_* settings are read in the suite below.
import * as assert from 'assert';
import * as fs from 'fs';
import { ChildProcess, spawn } from 'child_process';
import * as path from 'path';
import { pathToFileURL } from 'url';
import * as vscode from 'vscode';
import { Devtools } from './devtools';
import { BlockProbe, CpuProfile, cpusInList, renderTable, summarizeProfile, verdictLine } from './cpu-profile';

/** Wait for a number of milliseconds. */
const pause = (milliseconds: number) => new Promise(r => setTimeout(r, milliseconds));

/** The whole test's limit, in ms: fifteen minutes. */
const DEADLINE_MS = 900000;

/** The page's busy-loop length of one block probe, in ms. */
const PROBE_MS = 400;

/** The number of block probes of the profiled page. */
const PROBES = 3;

/** The probe that finds the chat page: its input field is drawn. */
const CHAT_PROBE = `document.querySelector('.input-area textarea') ? 1 : -1`;

/** The probe that finds the Agent Control page: its body carries the role agents (packages/vscode/src/ui/chatPage.ts line 24). */
const AGENT_CONTROL_PROBE = `document.body.dataset.role === 'agents' ? 1 : -1`;

/** One working card of the Agent Control panel: the element with this class is drawn once per working card (Agents.tsx line 247). */
const AGENT_CARD_SELECTOR = '.hire-fact-state';

/** The title of the Agent Control panel, such as `13 agents working` (Agents.tsx lines 709-711). */
const AGENT_TITLE_SELECTOR = '.agents-title';

/** The attributes of one page the measurement holds: the page's session, its execution context (when known) and its address. */
interface PageRef {
  sessionId: string;
  contextId?: number;
  url: string;
}

/** One reading of the Agent Control page: when (seconds from the start), the number of working cards and the title text. */
interface CardReading {
  at: number;
  cards: number;
  title: string;
}

/** Figures of one scenario, written as data (the .json next to the .md). */
interface Figures {
  scenario: string;
  parameters: Record<string, string | number>;
  pageLongTasks: { count: number; longestMs: number };
  workbenchLongTasks: { count: number; longestMs: number };
  pageProfileRefused?: string;
  workbenchProfileRefused?: string;
  heap: { at: number; usedJSHeapSize: number | null; messages: number | null; elements: number | null }[];
  agentCards: CardReading[];
  probe: BlockProbe;
  verdict: string;
  warning?: string;
  contextLost: boolean;
}

/**
 * The page under load (Sprint 28i Stage R1.2): one scenario, s1 (a long past session of JAWATA_NR_TURNS turns, opened in the chat page)
 * or s2 (the Agent Control page of JAWATA_NR_HIRES working hires, opened as its own editor tab), in one isolated window with a stand-in
 * agent, under a busy-loop load. It records a CPU profile of the profiled page and of the workbench page, the long tasks of each, and a
 * probe of whether the profiled page's work blocks the window itself. Skipped unless JAWATA_NR_OUT names a folder. Evidence, not a gate.
 */
suite('Visual: the page under load (28i-nr)', function () {
  this.timeout(DEADLINE_MS);

  test('one scenario: profiles, long tasks and the block probe of the profiled page', async function () {
    const out = process.env.JAWATA_NR_OUT;
    if (!out) { this.skip(); }
    const scenario = process.env.JAWATA_NR_SCENARIO ?? '';
    assert.ok(scenario === 's1' || scenario === 's2', `JAWATA_NR_SCENARIO is s1 or s2, got '${scenario}'`);
    const turns = Number(process.env.JAWATA_NR_TURNS ?? 2000);
    const hires = Number(process.env.JAWATA_NR_HIRES ?? 12);
    const team = process.env.JAWATA_NR_TEAM ?? 'changing';
    assert.ok(team === 'changing' || team === 'seconds-only', `JAWATA_NR_TEAM is changing or seconds-only, got '${team}'`);
    const seconds = Number(process.env.JAWATA_NR_SECONDS ?? 60);
    const load = process.env.JAWATA_NR_LOAD ?? 'cpuset';
    assert.ok(load === 'cpuset' || load === 'none', `JAWATA_NR_LOAD is cpuset or none, got '${load}'`);
    const port = Number(process.env.JAWATA_NR_PORT ?? 9334);
    fs.mkdirSync(out!, { recursive: true });

    const deadline = Date.now() + DEADLINE_MS;
    const started = Date.now();
    let phase = 'start';
    /** Fails the test, naming the phase, once the fifteen minutes are over. */
    const check = () => {
      if (Date.now() > deadline) { throw new Error(`nr-load ${scenario}: the 15 minute limit passed in phase '${phase}'`); }
    };
    /** Waits until the predicate holds, checking the deadline on each poll. */
    const waitUntil = async (predicate: () => Promise<boolean>, maxMs: number) => {
      const until = Math.min(deadline, Date.now() + maxMs);
      while (Date.now() < until) {
        check();
        if (await predicate()) { return true; }
        await pause(500);
      }
      return false;
    };
    const progress = setInterval(() => {
      console.log(`nr-load ${scenario}: ${phase} ${Math.round((Date.now() - started) / 1000)} s`);
    }, 10000);

    const children: ChildProcess[] = [];
    const busyPids: number[] = [];
    let devtools: Devtools | undefined;
    const figures: Partial<Figures> = { scenario, heap: [], agentCards: [], contextLost: false };

    try {
      // (2) The stand-in: a copy of the stand-in agent in the scratch folder, configured as the chat's agent. Never a real agent program.
      phase = 'stand-in';
      const scratch = '/tmp/jawata-nr-load';
      fs.mkdirSync(path.join(scratch, 'bin'), { recursive: true });
      const standInSource = path.resolve(__dirname, '..', '..', 'p2', 'nr-stand-in-agent.mjs');
      const standIn = path.join(scratch, 'bin', 'nr-stand-in-agent.mjs');
      fs.copyFileSync(standInSource, standIn);
      const sdkUrl = pathToFileURL(require.resolve('@agentclientprotocol/sdk')).href;
      const agent = {
        command: process.env.npm_node_execpath || 'node',
        args: [standIn],
        env: { NR_SDK_URL: sdkUrl, NR_TURNS: String(turns), NR_HIRES: String(hires), NR_TEAM_MODE: team },
      };
      await vscode.workspace.getConfiguration('jawataChat').update('agent', agent, vscode.ConfigurationTarget.Global);

      // (3) The load: one busy process per cpu this process may run on, never any other process.
      phase = 'load';
      if (load === 'cpuset') {
        const status = fs.readFileSync('/proc/self/status', 'utf8');
        const list = /Cpus_allowed_list:\s*(\S+)/.exec(status)?.[1] ?? '0';
        const cpus = cpusInList(list);
        const busy = path.join(scratch, 'busy.js');
        fs.writeFileSync(busy, 'const end = Date.now() + 15 * 60 * 1000; for (;;) { if (Date.now() > end) { process.exit(0); } }\n');
        for (let i = 0; i < cpus; i++) {
          const child = spawn(process.execPath, [busy], { stdio: 'ignore' });
          children.push(child);
          if (child.pid !== undefined) { busyPids.push(child.pid); }
        }
        fs.writeFileSync(path.join(scratch, 'load.pids'), busyPids.join('\n') + '\n');
      }

      // (4) The chat, then the page to profile: the chat page in s1, the Agent Control page in s2.
      phase = 'open chat';
      devtools = await Devtools.open(port);
      await vscode.commands.executeCommand('jawataChat.disconnectAgent');
      await vscode.commands.executeCommand('jawataChat.openChat');
      if (scenario === 's2') {
        await vscode.commands.executeCommand('jawataChat.connectAgent', 'agent');
        await vscode.commands.executeCommand('jawataChat.openAgentControl');
      }
      phase = 'find pages';
      const page = await findPage(devtools, scenario === 's1' ? CHAT_PROBE : AGENT_CONTROL_PROBE, Date.now() + 120000);
      assert.ok(page, scenario === 's1' ? 'no webview holds the chat input' : 'no webview is the Agent Control page');
      const workbench = await findWorkbench(devtools);
      assert.ok(workbench, 'the workbench page is not found');
      const evalPage = (expression: string) => evaluateIn(devtools!, page!, expression);
      const evalWorkbench = (expression: string) => evaluateIn(devtools!, workbench!, expression);

      // (5) Observers and profiles, installed before the scenario starts.
      phase = 'observers';
      await evalPage(OBSERVE_PAGE);
      await evalWorkbench(OBSERVE_WORKBENCH);
      const pageSession = page.sessionId;
      const benchSession = workbench.sessionId;
      const profileRefused = async (session: string, label: 'page' | 'workbench') => {
        try {
          await devtools!.call('Profiler.enable', {}, session);
          await devtools!.call('Profiler.setSamplingInterval', { interval: 200 }, session);
          await devtools!.call('Profiler.start', {}, session);
          return undefined;
        } catch (error) {
          const text = String((error as Error).message ?? error);
          (figures as any)[`${label}ProfileRefused`] = text;
          return text;
        }
      };
      await profileRefused(pageSession, 'page');
      await profileRefused(benchSession, 'workbench');

      // (6) The scenario.
      phase = scenario === 's1' ? 'open session' : 'agent panel';
      const heapPoint = async (at: number) => {
        const heap = await evalPage(`({ used: performance.memory ? performance.memory.usedJSHeapSize : null,
          messages: document.querySelectorAll('.messages > *').length, elements: document.querySelectorAll('*').length })`);
        figures.heap!.push({ at, usedJSHeapSize: heap.used, messages: heap.messages, elements: heap.elements });
      };
      if (scenario === 's1') {
        await heapPoint(0);
        await vscode.commands.executeCommand('jawataChat.openSession', 'nr-long');
        phase = 'turns';
        // Wait until the message count stops growing for 3 seconds, at most 120 s.
        let last = -1;
        let stableSince = Date.now();
        await waitUntil(async () => {
          const count = Number(await evalPage(`document.querySelectorAll('.messages > *').length`));
          if (count !== last) { last = count; stableSince = Date.now(); return false; }
          return Date.now() - stableSince >= 3000;
        }, 120000);
        await heapPoint(Math.round((Date.now() - started) / 1000));
      }
      // s2: the Agent Control page is already shown (its own tab, opened above); nothing is clicked.
      phase = 'hold';
      const scenarioStart = Date.now();
      let lastReadingAt = -10000;
      let cardsChecked = false;
      while (Date.now() - scenarioStart < seconds * 1000) {
        check();
        if (Date.now() - lastReadingAt >= 10000) {
          lastReadingAt = Date.now();
          const at = Math.round((Date.now() - started) / 1000);
          if (scenario === 's2') {
            const reading = await evalPage(`({ cards: document.querySelectorAll(${JSON.stringify(AGENT_CARD_SELECTOR)}).length,
              title: (document.querySelector(${JSON.stringify(AGENT_TITLE_SELECTOR)}) || {}).textContent || '' })`);
            figures.agentCards!.push({ at, cards: Number(reading.cards), title: String(reading.title) });
            // The first reading at or after 20 s with no card drawn: the hires were not shown. Written as a warning, the run goes on.
            if (!cardsChecked && Date.now() - scenarioStart >= 20000) {
              cardsChecked = true;
              if (Number(reading.cards) === 0) {
                figures.warning = 'WARNING no agent cards were drawn: the scenario did not show the hires';
                console.log(figures.warning);
              }
            }
            const heap = await evalPage(`({ used: performance.memory ? performance.memory.usedJSHeapSize : null })`);
            figures.heap!.push({ at, usedJSHeapSize: heap.used, messages: null, elements: null });
          }
        }
        await pause(500);
      }
      if (scenario === 's1') { await heapPoint(Math.round((Date.now() - started) / 1000)); }

      // (7) Stop the profiles and write them.
      phase = 'profiles';
      const stopProfile = async (session: string) => (await devtools!.call('Profiler.stop', {}, session)).profile as CpuProfile;
      const pageProfile = await stopProfile(pageSession).catch(() => undefined);
      const benchProfile = await stopProfile(benchSession).catch(() => undefined);
      if (pageProfile) { fs.writeFileSync(path.join(out!, `${scenario}-page.cpuprofile`), JSON.stringify(pageProfile)); }
      if (benchProfile) { fs.writeFileSync(path.join(out!, `${scenario}-workbench.cpuprofile`), JSON.stringify(benchProfile)); }

      // Long tasks of each page, read from the marks the observer wrote.
      const pageLong = JSON.parse(await evalPage(`JSON.stringify(window.__nrLong || [])`)) as { start: number; duration: number }[];
      const benchLong = JSON.parse(await evalWorkbench(`JSON.stringify(window.__nrLong || [])`)) as { start: number; duration: number }[];
      figures.pageLongTasks = { count: pageLong.length, longestMs: round1(Math.max(0, ...pageLong.map(l => l.duration))) };
      figures.workbenchLongTasks = { count: benchLong.length, longestMs: round1(Math.max(0, ...benchLong.map(l => l.duration))) };

      // (8) The block probe. Baseline first: the largest gap of the workbench ticks over one second without a probe.
      phase = 'probe';
      await pause(1000);
      const baselineGapMs = await largestTickGap(evalWorkbench, 1000);
      let pageProcess: { id: number | null; type: string | null } = { id: null, type: null };
      let workbenchGapMs = 0;
      let pageProbeMs = 0;
      for (let i = 0; i < PROBES; i++) {
        phase = `probe ${i + 1}`;
        const before = await processInfo(devtools);
        const tickCount = Number(await evalWorkbench(`(window.__nrTicks || []).length`));
        const t0 = await evalPage(`(() => { const t = performance.now(); while (performance.now() - t < ${PROBE_MS}) {} return performance.now() - t; })()`);
        pageProbeMs = Math.max(pageProbeMs, round1(Number(t0)));
        const after = await processInfo(devtools);
        const gap = Number(await evalWorkbench(`(() => { const t = (window.__nrTicks || []).slice(${tickCount}); let m = 0; for (let i = 1; i < t.length; i++) { m = Math.max(m, t[i] - t[i - 1]); } return m; })()`));
        workbenchGapMs = Math.max(workbenchGapMs, round1(gap));
        const picked = renderersThatRose(before, after, 0.3);
        // Set only when exactly one renderer rose: an earlier probe's pick stays when a later probe picks none.
        if (picked.length === 1) { pageProcess = picked[0]; }
      }
      // The workbench's own busy loop, after the three page probes.
      phase = 'probe workbench';
      const wbBefore = await processInfo(devtools);
      await evalWorkbench(`(() => { const t = performance.now(); while (performance.now() - t < ${PROBE_MS}) {} return 1; })()`);
      const wbAfter = await processInfo(devtools);
      const wbPicked = renderersThatRose(wbBefore, wbAfter, 0.3);
      const workbenchProcess = wbPicked.length === 1 ? wbPicked[0] : { id: null, type: null };

      const probe: BlockProbe = {
        probeBlockMs: pageProbeMs,
        baselineGapMs: round1(baselineGapMs),
        workbenchGapMs,
        chatProcess: pageProcess,
        workbenchProcess,
      };
      figures.probe = probe;
      // In s2 the profiled page is the Agent Control page, so its name replaces the chat page's in the verdict line.
      figures.verdict = scenario === 's2' ? verdictLine(probe).replace('chat page', 'Agent Control page') : verdictLine(probe);
      figures.parameters = {
        turns: scenario === 's1' ? turns : 'n/a', hires: scenario === 's2' ? hires : 'n/a', team, seconds,
        load, busyProcesses: busyPids.length,
      };

      // (9) The report: the markdown and the data.
      phase = 'report';
      const pageTitle = scenario === 's2' ? 'Agent Control page' : 'chat page';
      const lines = [
        ...(figures.warning ? [figures.warning, ''] : []),
        `# nr-load ${scenario}`,
        '',
        `Parameters: ${Object.entries(figures.parameters).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
        '',
        renderTable(pageTitle, summarizeProfile(pageProfile ?? emptyProfile())),
        '',
        renderTable('VS Code workbench page', summarizeProfile(benchProfile ?? emptyProfile())),
        '',
        `Long tasks: ${pageTitle} ${figures.pageLongTasks.count}, longest ${figures.pageLongTasks.longestMs} ms; ` +
          `workbench ${figures.workbenchLongTasks.count}, longest ${figures.workbenchLongTasks.longestMs} ms.`,
        '',
        `Verdict: ${figures.verdict}`,
        '',
        `Figures: ${JSON.stringify({ heap: figures.heap, agentCards: figures.agentCards }, null, 1)}`,
      ];
      fs.writeFileSync(path.join(out!, `${scenario}.md`), lines.join('\n') + '\n');
      fs.writeFileSync(path.join(out!, `${scenario}.json`), JSON.stringify(figures, null, 1));
      console.log(figures.verdict);
      console.log(path.join(out!, `${scenario}.md`));
    } finally {
      clearInterval(progress);
      for (const child of children) { child.kill(); }
      devtools?.close();
    }
  });
});

/** Rounds to one decimal, the precision the figures are written with. */
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** An empty profile, used when a profile could not be stopped, so the table still renders. */
function emptyProfile(): CpuProfile {
  return { nodes: [], startTime: 0, endTime: 0, samples: [], timeDeltas: [] };
}

/** Evaluates an expression in one page and answers its value, throwing on an exception. */
async function evaluateIn(devtools: Devtools, page: PageRef, expression: string): Promise<any> {
  const answer = await devtools.call('Runtime.evaluate', {
    contextId: page.contextId, returnByValue: true, awaitPromise: true, expression,
  }, page.sessionId);
  if (answer.exceptionDetails) { throw new Error(JSON.stringify(answer.exceptionDetails)); }
  return answer.result.value;
}

/**
 * Finds a webview page by a probe: each webview target is attached and each of its execution contexts is asked the probe expression,
 * until one answers 1 (the wanted page). Gives up at the deadline and answers undefined.
 */
async function findPage(devtools: Devtools, probeExpression: string, deadline: number): Promise<PageRef | undefined> {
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
          contextId, returnByValue: true, expression: probeExpression,
        }, sessionId).catch(() => undefined);
        if (probe?.result?.value === 1) { return { sessionId, contextId, url: String(target.url) }; }
      }
    }
    await pause(1000);
  }
  return undefined;
}

/** Attaches to the workbench page (the target of type page whose address contains workbench) and answers its session. */
async function findWorkbench(devtools: Devtools): Promise<PageRef | undefined> {
  const { targetInfos } = await devtools.call('Target.getTargets');
  const target = targetInfos.find((t: any) => t.type === 'page' && String(t.url).includes('workbench'));
  if (!target) { return undefined; }
  const { sessionId } = await devtools.call('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  return { sessionId, url: String(target.url) };
}

/** The profiled page's observer: long tasks into window.__nrLong. Installed before the scenario. */
const OBSERVE_PAGE = `(() => {
  window.__nrLong = [];
  new PerformanceObserver(list => { for (const e of list.getEntries()) { window.__nrLong.push({ start: e.startTime, duration: e.duration }); } })
    .observe({ type: 'longtask', buffered: true });
  return 'installed';
})()`;

/** The workbench page's observers: long tasks into window.__nrLong and a tick every 20 ms into window.__nrTicks. */
const OBSERVE_WORKBENCH = `(() => {
  window.__nrLong = [];
  window.__nrTicks = [];
  new PerformanceObserver(list => { for (const e of list.getEntries()) { window.__nrLong.push({ start: e.startTime, duration: e.duration }); } })
    .observe({ type: 'longtask', buffered: true });
  setInterval(() => { window.__nrTicks.push(performance.now()); }, 20);
  return 'installed';
})()`;

/**
 * The largest gap between two consecutive workbench ticks over the given time, with no probe running: the baseline the probe is read
 * against. Answers the gap in ms.
 */
async function largestTickGap(evalWorkbench: (expression: string) => Promise<any>, windowMs: number): Promise<number> {
  const from = Number(await evalWorkbench(`(window.__nrTicks || []).length`));
  await pause(windowMs);
  const gap = await evalWorkbench(`(() => { const t = (window.__nrTicks || []).slice(${from}); let m = 0; for (let i = 1; i < t.length; i++) { m = Math.max(m, t[i] - t[i - 1]); } return m; })()`);
  return Number(gap);
}

/** A process as the browser reports it: its id, type and the cpu time it has used, in seconds. */
interface ProcessRow { id: number; type: string; cpuTime: number }

/** The browser's process list, read through SystemInfo on the browser endpoint. */
async function processInfo(devtools: Devtools): Promise<ProcessRow[]> {
  const answer = await devtools.call('SystemInfo.getProcessInfo');
  return (answer.processInfo ?? []) as ProcessRow[];
}

/**
 * The renderer processes whose cpu time rose by at least the given seconds between two reads. Answers them with their ids and type.
 * A probe whose renderer is not one process alone is judged by the caller as null.
 */
function renderersThatRose(before: ProcessRow[], after: ProcessRow[], seconds: number): { id: number; type: string }[] {
  return after
    .filter(p => p.type === 'renderer')
    .filter(p => {
      const earlier = before.find(b => b.id === p.id);
      return earlier !== undefined && p.cpuTime - earlier.cpuTime >= seconds;
    })
    .map(p => ({ id: p.id, type: p.type }));
}
