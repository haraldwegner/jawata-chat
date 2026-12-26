import { useEffect, useMemo, useRef, useState } from 'react';
import { callSignal, everRan, isWorking, latestAttempts, latestTeam, workingTree } from '@jawata/chat-core/view';
import type { HireFacts, HireView, JawataAnswer, ToolCallView, ToolUseView, ViewIntent, ViewState } from '@jawata/chat-core/view';
import { StatusMark, Tool } from './Calls.js';
import { Diff } from './Messages.js';
import { PrincipalBrainPicker, principalBrainOf } from './Pickers.js';
import { useRunningSeconds } from './Working.js';
import { doneGroups, endedChecks, splitObservers, unhandledFailed, unshownChecks } from './team-sections.js';
import type { DoneGroup } from './team-sections.js';

/** Elapsed time as the person reads it: seconds under a minute, then minutes and seconds. */
const elapsed = (ms: number): string => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};
const tokensOf = (n: number): string => (n < 1000 ? String(n) : `${(n / 1000).toFixed(1)}k`);
const costOf = (usd: number): string => `$${usd < 0.01 ? usd.toFixed(3) : usd.toFixed(2)}`;
/** A brain's name, with its model where one is known. */
const brainName = (brain: string, model: string | undefined): string => (model ? `${brain} · ${model}` : brain);

const STATE_WORDS: Record<string, string> = {
  running: 'The agent is working.',
  compacting: 'The agent is shortening its own conversation so it can go on.',
  stalled: 'The agent has shown no sign of life for five minutes; the engine stops it at the second ceiling.',
  done: 'The agent has finished.',
  failed: 'The agent ended with a failure.',
  refused: 'The engine refused to start this agent, so it never ran. The reason is shown under it.',
  unnamed: 'The engine never gave this agent a name, which it does when a hire starts, and a later hire has one. No hire of this card runs.',
};
/** The states whose word on the row is not the state's own. */
const STATE_LABELS: Record<string, string> = { unnamed: 'never named' };

/** The brain and model of one agent as a control. The label is what this run was started with. A pick is stored for the next hire of the seat. */
function BrainPicker({ hire, state, send, open, onToggle }: { hire: HireView; state: ViewState; send: (intent: ViewIntent) => void; open: boolean; onToggle: () => void }) {
  // 28h-bugfixes D4: the program by the name a person reads (Claude Code), where the engine sends it; its id otherwise
  const label = brainName(hire.brainTitle ?? hire.brain, hire.model);
  const stored = state.seatChoices[hire.seat];
  // 28h z64: a hire that never ran has no run to describe, and its brain is not chosen here.
  if (!everRan(hire)) {
    return (
      <span className="brain-fixed"
        title={`The program and model the engine was asked for. To change what the next ${hire.seat} runs on, use the Seats page.`}>{label}</span>
    );
  }
  // 28hb-138, his words 2026-12-08: "The earlier ones are history. So the current hires should be changeable. But the history should be fixed."
  // An ended run shows the program and model of its record as text; only a working hire keeps the menu.
  if (!isWorking(hire)) {
    return (
      <span className="brain-fixed"
        title={`The program and model this run used, from its record. The run has ended and is not changed. To change what the next ${hire.seat} runs on, use the Seats page.`}>{label}</span>
    );
  }
  return (
    <span className="brain-wrap">
      <button className="brain-btn" aria-haspopup="listbox" aria-expanded={open}
        title="The program and model this run was started with. Click to choose what the next hire of this seat starts on. This run is not changed."
        onClick={onToggle}>{label + ' ▾'}</button>
      {open ? (
        <div className="brain-menu" role="listbox" aria-label={`Brain for ${hire.seat}`}>
          <div className="brain-menu-note">applies from the next hire of this seat</div>
          {state.brains === null ? <div className="brain-menu-wait">Loading…</div> : state.brains.map(b => {
            const current = stored !== undefined && b.brain === stored.brain && b.model === stored.model;
            return (
              <div className="brain-item" role="option" aria-selected={current} tabIndex={0} key={`${b.brain}/${b.model}`}
                title={current ? `${brainName(b.brain, b.model)} is what the next hire of ${hire.seat} starts on.` : `The next hire of ${hire.seat} starts on ${brainName(b.brain, b.model)}.`}
                onClick={() => { onToggle(); if (!current) { send({ type: 'chooseBrain', planId: hire.planId, brain: b.brain, model: b.model }); } }}
                onKeyDown={e => { if (e.key === 'Enter') { (e.currentTarget as HTMLElement).click(); } }}>
                <span className="brain-check">{current ? '✓' : ''}</span>{brainName(b.brain, b.model)}
              </div>
            );
          })}
        </div>
      ) : null}
    </span>
  );
}

/** The level of the first hire: the principal is level 0, its "Hires" line level 1, and a hire of the principal stands at level 2. */
const HIRES_DEPTH = 2;

/**
 * What is wrong with one agent's use of jawata, and nothing when nothing is: a call on a .java file outside jawata, a call that failed or
 * was refused, a step whose gate did not pass; a run whose calls nobody could name says so, because that is not a run that used none.
 */
function UseMark({ use }: { use: ToolUseView }) {
  const shell = use.shellOnJava.length;
  const failed = use.failed.length;
  const open = use.stepsOpen;
  const own = use.ownAgents.length;
  const parts = [
    // 28h-bugfixes H34: an agent its program started on its own works outside jawata, which neither sees nor reports it
    ...(own > 0 ? [own === 1 ? `started 1 agent of its own (${use.ownAgents[0]})` : `started ${own} agents of its own (${[...new Set(use.ownAgents)].join(', ')})`] : []),
    ...(own === 0 && use.ownAgentsUnheld ? [`${use.ownAgentsUnheld} can start agents of its own; jawata cannot switch that off`] : []),
    ...(use.observed ? [] : ['calls not observed']),
    ...(shell > 0 ? [shell === 1 ? '1 call on Java outside jawata' : `${shell} calls on Java outside jawata`] : []),
    ...(failed > 0 ? [failed === 1 ? '1 call failed or refused' : `${failed} calls failed or refused`] : []),
    ...(open > 0 ? [open === 1 ? '1 step with no passed gate' : `${open} steps with no passed gate`] : []),
  ];
  if (parts.length === 0) { return null; }
  return (
    <span className={'hire-use' + (shell > 0 || failed > 0 || open > 0 || own > 0 ? ' shell' : '')}
      title="What to look at in how this agent worked. A call on Java outside jawata is a shell command on a .java file, or the agent program's own Read, Grep or Find on Java: the agent worked on Java without the jawata tools. A failed or refused call is a call the engine refused or answered with an error; it does not mean the agent's work failed, which its state and its steps say. A step with no passed gate is a step whose check did not pass. Calls not observed means the agent's program did not name its calls, which does not mean it used no jawata tool. Unfold the agent to see each one.">
      {parts.join(' · ')}
    </span>
  );
}

/**
 * The exceptions of one run, before everything else the agent said: each call on Java outside jawata with the reason it declared, then each
 * jawata call that failed or was refused with its tool and error code.
 */
function ShellOnJavaList({ use }: { use: ToolUseView }) {
  return (
    <div className="hire-exceptions" aria-label="Calls on Java outside jawata and failed calls"
      title="Shell commands this agent ran on a .java file, and its own reads and searches of Java, instead of using a jawata tool (the reason is what the agent wrote in a command: jawata-fallback or jawata-author), and jawata calls the engine answered with an error or refused.">
      {use.shellOnJava.map((s, i) => (
        <div className="hire-exception" key={'shell-' + i}>
          <code className="hire-exception-command">{s.command}</code>{' '}
          <span className="hire-exception-reason">{s.declared ? `— ${s.declared}` : '— no reason declared'}</span>
        </div>
      ))}
      {use.stepsOpen > 0 ? (
        <div className="hire-exception" key="steps-open">
          <code className="hire-exception-command">{use.stepsOpen === 1 ? '1 step' : `${use.stepsOpen} steps`}</code>{' '}
          <span className="hire-exception-reason">— no gate passed for this step: its check failed, did not run, or was not reached</span>
        </div>
      ) : null}
      {use.failed.map((f, i) => (
        <div className="hire-exception" key={'failed-' + i}>
          <code className="hire-exception-command">{f.tool}</code>{' '}
          <span className="hire-exception-reason">{`— failed or refused: ${f.code}${f.said ? ` · ${f.said}` : ''}`}</span>
        </div>
      ))}
    </div>
  );
}

/** How many agents still work under this one, at any depth: Stop ends them with it (28h z130). */
function workingUnder(hires: readonly HireView[], planId: string): number {
  return hires.filter(h => h.parentPlanId === planId).reduce((n, h) => n + (isWorking(h) ? 1 : 0) + workingUnder(hires, h.planId), 0);
}

/** What Stop on this agent ends, said before it is pressed. */
function stopWords(hire: HireView, hires: readonly HireView[]): string {
  const who = hire.name || 'this agent';
  const under = workingUnder(hires, hire.planId);
  return under === 0 ? `Ends ${who}. The other agents go on.`
    : `Ends ${who} and the ${under} agent${under === 1 ? '' : 's'} working under it. Agents outside it go on.`;
}

/** One tree level of the panel: the fold column (14px) and the gap after it (4px), as in the agreed mockup (28h-bugfixes D4). */
const FOLD_COLUMN_PX = 18;

/** How long a second task of an agent is marked as new on its card. */
const NEW_TASK_MS = 5 * 60_000;

/**
 * The agents among the hires (28h-bugfixes D4): a hire that continues an agent (the same role and name, which the engine keeps for a continued
 * session) is that agent's new task, so each agent is shown once, by its latest task, with its earlier tasks newest first. A hire hired under an
 * earlier task of an agent stands under the agent.
 */
function agentsOf(hires: readonly HireView[]): { agents: HireView[]; earlier: Map<string, HireView[]> } {
  const tasksOf = new Map<string, HireView[]>();
  for (const h of hires) {
    const key = h.name ? `${h.seat}\n${h.name}` : `\n${h.planId}`;
    tasksOf.set(key, [...(tasksOf.get(key) ?? []), h]);
  }
  const agentOf = new Map<string, string>();
  const earlier = new Map<string, HireView[]>();
  const latest: HireView[] = [];
  for (const tasks of tasksOf.values()) {
    const now = tasks[tasks.length - 1];
    tasks.forEach(t => agentOf.set(t.planId, now.planId));
    earlier.set(now.planId, tasks.slice(0, -1).reverse());
    latest.push(now);
  }
  const agents = latest.map(h => (h.parentPlanId !== undefined && agentOf.has(h.parentPlanId) && agentOf.get(h.parentPlanId) !== h.parentPlanId
    ? { ...h, parentPlanId: agentOf.get(h.parentPlanId) } : h));
  return { agents, earlier };
}

/** One earlier task of an agent as its fold lists it: what it was, how it ended, how long it took, its cost and the files it changed. */
function earlierTaskLine(task: HireView): string {
  return [
    task.workingOn ?? firstWords(task.task),
    STATE_LABELS[task.state] ?? task.state,
    elapsed(task.elapsedMs),
    ...(task.costUsd !== undefined ? [costOf(task.costUsd)] : []),
    ...(task.changedFileCount !== undefined ? [task.changedFileCount === 1 ? '1 file changed' : `${task.changedFileCount} files changed`] : []),
  ].join(' · ');
}

/** The third line of a card: what the agent works on, or did, in its hirer's words; a card from an engine that sends no task shows its brief's first line. */
function TaskLine({ hire, workingMs, earlier }: { hire: HireView; workingMs: number; earlier: readonly HireView[] }) {
  const working = isWorking(hire);
  if (hire.workingOn) {
    const fresh = working && earlier.length > 0 && workingMs < NEW_TASK_MS;
    return (
      <div className="hire-line hire-task" title={working
        ? `What this agent is working on, in the words of the agent that hired it. A new task replaces this line.${hire.step && !hire.facts?.lastSaid ? `\n\nThe latest line it wrote: ${hire.step}` : ''}`
        : 'The last task this agent had. How it ended is on the line above.'}>
        <span className="hire-task-words"><span className="hire-brief-label">{working ? 'Working on:' : 'Did:'}</span>{' '}<span className="hire-task-text">{hire.workingOn}</span></span>
        {fresh ? <span className="hire-new-task" title={`${hire.name || 'This agent'} got this task ${elapsed(workingMs)} ago. The earlier task is in the fold.`}>new task</span> : null}
      </div>
    );
  }
  return hire.task ? (
    <div className="hire-line hire-task" title="The first line of what this agent was asked to do">
      <span className="hire-task-words"><span className="hire-brief-label">Brief:</span>{' '}<span className="hire-task-text">{hire.task.trim().split('\n')[0]}</span></span>
    </div>
  ) : null;
}

/** A separator between the figures of a card's second line. */
const dot = <span className="hire-dot" aria-hidden="true">{' · '}</span>;

/** Whether the page is shown: true while the document is not hidden, following its visibilitychange event. */
function usePageShown(): boolean {
  const [shown, setShown] = useState(() => !document.hidden);
  useEffect(() => {
    const onChange = () => setShown(!document.hidden);
    document.addEventListener('visibilitychange', onChange);
    onChange();
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return shown;
}

/**
 * Seconds since this value last changed. Counted on each second only while on (a folded card or a hidden page takes no ticks); when on
 * turns true again the count is current at once. The engine's figures are told when they change, and the page counts on.
 */
function useSecondsSince(value: unknown, on: boolean): number {
  const [since, setSince] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { setSince(Date.now()); setNow(Date.now()); }, [value]);
  useEffect(() => {
    if (!on) { return undefined; }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return Math.max(0, Math.round((now - since) / 1000));
}

/** Where the person asks the team what each agent is doing, said in the mouseovers that tell what an answer will be. */
const WHERE_TO_ASK = 'To ask what it is doing, press Ask the team on the principal\'s row, or ask the principal in the chat.';

/**
 * What the engine itself saw a working agent do (Phase 1b H5), from what ran and not from what the agent wrote: working in a turn or waiting
 * for its own hires and for how long, the call it is on, how many steps of its plan passed, a missing kick-off; then its own last sentence,
 * marked as its words.
 */
function FactsLines({ hire, shown = true }: { hire: HireView; shown?: boolean }) {
  const f: HireFacts | undefined = hire.facts;
  const working = !!f && isWorking(hire);
  // 8d: the figures count on only while the card is shown; a card not shown takes no ticks and is current again when shown
  const later = useSecondsSince(f, working && shown);
  if (!f || !working) { return null; }
  const waiting = f.state === 'waiting';
  return (
    <>
      <div className="hire-line hire-facts" title="What the engine itself saw this agent do, from what ran. Nothing on this line is written by the agent.">
        <span className="hire-fact-state" title={waiting
          ? `How long its turn has been over while it waits for the reports of the agents it hired. ${WHERE_TO_ASK} A waiting agent answers in its own words.`
          : `How long it has been inside this turn: its program is thinking or running a call. ${WHERE_TO_ASK} A working agent is described from this line at once, and answers in its own words when the turn ends.`}>
          {`${waiting ? 'Waiting' : 'In a turn'} ${elapsed((f.sinceSeconds + later) * 1000)}`}
        </span>
        {waiting && f.waitingFor && f.waitingFor.length > 0
          ? <>{dot}<span className="hire-fact-waits" title="The agents it hired that have not reported yet. Open their cards to see what they do.">{`on ${f.waitingFor.join(', ')}`}</span></> : null}
        {waiting && f.waitingForLead
          ? <>{dot}<span className="hire-fact-lead" title="It ended its turn with an Upward message to the agent that hired it, which has not answered yet. Open that agent's card to see what it does.">{`for its lead ${f.waitingForLead}`}</span></> : null}
        {!waiting && f.currentCall
          ? <>{dot}<span className="hire-fact-call" title="The last call its program began, and how long ago. A long time is a call still running, or a turn that is thinking after it. Stop ends this call and the turn.">
            {`now: ${f.currentCall} (${elapsed(((f.currentCallSeconds ?? 0) + later) * 1000)})`}</span></> : null}
        {f.steps ? <>{dot}<span className="hire-fact-steps" title="How many steps of its plan passed their checks, as the plan ledger records them">{`steps: ${f.steps}`}</span></> : null}
        {f.session ? <>{dot}<span className="hire-fact-session" title="How this agent's session started: new; continued, the same agent going on with its earlier session; or from a handover, a clean session given the report of the earlier agent of its role, which had reached its size.">{`session: ${f.session}`}</span></> : null}
        {f.kickOff ? <>{dot}<span className="hire-fact-kickoff" title="It has written no STEP line saying what it is doing since it began. It may still be working; ask the team, or open the card to see its calls.">no word yet on what it does</span></> : null}
      </div>
      {f.lastSaid ? (
        <div className="hire-line hire-said" title={`${f.lastSaid}\n\nThe last sentence this agent wrote, in its own words: its claim, not checked by the engine. The line above is what the engine saw.`}>
          <span className="hire-brief-label">Says:</span> {f.lastSaid}{typeof f.lastSaidSeconds === 'number' ? (f.lastSaidSeconds < 60 ? ` (${f.lastSaidSeconds} s ago)` : ` (${Math.floor(f.lastSaidSeconds / 60)} min ago)`) : ''}
        </div>
      ) : null}
    </>
  );
}

/** A jawata answer as a person reads it: a test run as its counts, anything else as its first words; the whole answer is in the opened call. */
function readableAnswer(a: JawataAnswer): string {
  try {
    const parsed = JSON.parse(a.answer) as { summary?: { total?: number; failed?: number; passed?: number } };
    if (parsed && parsed.summary && typeof parsed.summary.total === 'number') {
      const failed = parsed.summary.failed ?? 0;
      return `${parsed.summary.total} tests, ${failed === 0 ? 'all passed' : `${failed} failed`}`;
    }
  } catch { /* not whole JSON: shown as its first words */ }
  return a.answer.startsWith('failed:') ? a.answer : a.answer.length > 80 ? `${a.answer.slice(0, 80)}…` : a.answer;
}

/**
 * A hire's call from its transcript, when the engine sent its status, diff or output: drawn as the principal's call is, its mark first, the diff and the output opened under the line.
 */
function TranscriptCall({ turn }: { turn: { text: string; status?: 'completed' | 'failed' | 'in_progress'; diff?: { path: string; oldText?: string | null; newText: string }; output?: string } }) {
  return (
    <details className="tool-call-inline hire-turn-call">
      <summary title="Click to see what this call changed and what came out">
        {turn.status ? <StatusMark status={turn.status} /> : null}
        <span className="tc-title">{turn.text}</span>
      </summary>
      {turn.diff ? <Diff path={turn.diff.path} oldText={turn.diff.oldText} newText={turn.diff.newText} /> : null}
      {turn.output !== undefined ? <><div className="tc-label">Output</div><pre className="tc-output">{turn.output}</pre></> : null}
    </details>
  );
}

/**
 * The calls of a running agent as the engine keeps them, each jawata call with its input and answer where the engine tied an answer to it
 * (C1b round 2): by the call's position, so a call still running shows no answer, never an earlier call's.
 */
function EngineCalls({ calls, answers }: { calls: readonly string[]; answers: readonly JawataAnswer[] }) {
  const paired: (JawataAnswer | undefined)[] = calls.map(() => undefined);
  for (const a of answers) {
    if (a.callIndex !== undefined && a.callIndex >= 0 && a.callIndex < calls.length) { paired[a.callIndex] = a; }
  }
  return (
    <>
      {calls.map((c, i) => {
        const a = paired[i];
        return a ? (
          <details className="hire-turn tool hire-call-answered" key={i}>
            <summary title="A jawata call: open it to see its input and the whole answer jawata gave"><StatusMark status={a.answer.startsWith('failed:') ? 'failed' : 'completed'} />{c}<span className="hire-answer-short">{` → ${readableAnswer(a)}`}</span></summary>
            {a.input ? <div className="hire-answer-input"><span className="hire-brief-label">Input:</span> <code>{a.input}</code></div> : null}
            <div className="hire-answer"><span className="hire-brief-label">Answer:</span> <code>{a.answer}</code></div>
          </details>
        ) : <div className="hire-turn tool" key={i}>{c}</div>;
      })}
    </>
  );
}

/** `shown` (8d): false while the card is folded away or the page is hidden; its clocks then take no ticks and are current when shown again. */
function Row({ hire, depth, state, send, unfolded, onFold, menuOpen, onMenu, earlier = [], observers = [], shown = true }: {
  hire: HireView; depth: number; state: ViewState; send: (intent: ViewIntent) => void;
  unfolded: boolean; onFold: () => void; menuOpen: boolean; onMenu: () => void; earlier?: readonly HireView[]; observers?: readonly HireView[]; shown?: boolean;
}) {
  const turns = unfolded ? state.transcripts[hire.planId] : undefined;
  // The fold shows the agent's calls only: what it said is not drawn.
  const calls = (turns ?? []).filter(t => t.role === 'tool');
  // Phase 1b H5: the latest calls the engine keeps for a running hire, for an agent the transcript does not list (one hired by a hire)
  const engineCalls = hire.calls ?? [];
  // 28hb-2c-C26-25: a transcript whose calls carry a status, diff or output replaces the engine's list for this hire; with none, the engine's calls come first as before.
  const detailed = calls.some(t => t.status !== undefined || t.diff !== undefined || t.output !== undefined);
  const engineShown = engineCalls.length > 0 && !detailed;
  // The agent's own figures arrive with its tool calls, so between them the clock runs here.
  const seconds = useRunningSeconds(isWorking(hire), !shown);
  // An opened agent is asked again when its card changes or a call of it arrives (the signal of callSignal), so the calls it has made so far
  // show (28h D57 (i), z97); the first ask is the fold's own. Not on a clock.
  const card = `${hire.state}/${hire.elapsedMs}/${hire.tokens}/${callSignal(hire)}`;
  const firstCard = useRef(card);
  useEffect(() => {
    if (!unfolded) { firstCard.current = card; return; }
    if (card !== firstCard.current) { firstCard.current = card; send({ type: 'openTranscript', planId: hire.planId }); }
  }, [unfolded, card, hire.planId, send]);
  const workingMs = Math.max(hire.elapsedMs, seconds * 1000);
  const level = Math.max(0, depth - (HIRES_DEPTH - 1));
  const who = hire.name || hire.seat;
  const lead = hire.parentPlanId === undefined ? undefined : state.hires.find(h => h.planId === hire.parentPlanId);
  const leadName = lead ? (lead.name || lead.seat) : 'the principal';
  return (
    <div className={'hire hire-grid ' + hire.state} data-plan-id={hire.planId} data-depth={depth} style={{ paddingLeft: `${level * FOLD_COLUMN_PX}px` }}>
      <span className="hire-fold-cell">
        {!everRan(hire) ? null : <button className="hire-fold" aria-expanded={unfolded} aria-label={`Show or fold the brief, earlier tasks and calls of ${who}`}
          title="Show the full brief, earlier tasks and calls of this agent. Read only: nothing in it is typed into." onClick={onFold}>{unfolded ? '▾' : '▸'}</button>}
      </span>
      <div className={'hire-line hire-head hire-row ' + hire.state} title="Who this agent is: its name in this conversation, its role and the command of that role">
        <span className="hire-seat" title={hire.seatCommand ? `The role this agent plays. Type ${hire.seatCommand} in a message to use the same role yourself.` : 'The role this agent plays'}>
          {hire.name ? <><span className="hire-name" title="The name this agent has in this conversation, so that several of one role can be told apart">{hire.name}</span>{' · '}</> : null}{hire.seat}{hire.seatCommand ? <> <span className="hire-cmd">{`(${hire.seatCommand})`}</span></> : null}
        </span>
        {observers.length > 0 ? (
          <details className="hire-observers" title="The checks an observer made of this agent's work, one line each. Open to see them.">
            <summary title="How many observers checked this agent's work. Each observer is a check the engine ran on it; they are not agents of their own in the list.">
              {`${observers.length} check${observers.length === 1 ? '' : 's'}`}
            </summary>
            {observers.map(o => (
              <div className="hire-observer" key={o.planId} title="One check an observer made of this agent's work, with its state and what it cost">
                {[`check on ${hire.name || hire.seat}`, STATE_LABELS[o.state] ?? o.state, ...(o.costUsd !== undefined ? [costOf(o.costUsd)] : [])].join(' · ')}
              </div>
            ))}
          </details>
        ) : null}
        {isWorking(hire)
          // 28h-bugfixes H9 (main's addition to his F24 choice): a card with agents working under it asks twice, with its own count; one with none stops at once
          ? <TwoStepStop className="hire-stop" idle="Stop" ask={workingUnder(state.hires, hire.planId) > 0}
              question={`Stop ${workingUnder(state.hires, hire.planId) + 1} agents?`} title={stopWords(hire, state.hires)}
              onStop={() => send({ type: 'stopHire', planId: hire.planId })} />
          : null}
      </div>
      <div className={'hire-line hire-figures hire-row ' + hire.state} title="The program and model this agent runs on, its state, how long it has worked and what it reports it cost">
        <BrainPicker hire={hire} state={state} send={send} open={menuOpen} onToggle={onMenu} />
        {/* 28hb-96: the figures after the control are cut with an ellipsis in a span of their own, so the line itself hides nothing and the control's open menu is seen */}
        <span className="hire-figures-rest">
        {dot}<span className="hire-state" title={STATE_WORDS[hire.state] ?? hire.state}>{hire.outcome && !isWorking(hire) ? hire.outcome.words : STATE_LABELS[hire.state] ?? hire.state}</span>
        {!everRan(hire) ? null : <>{dot}<span className="hire-time" title="How long this agent has been at it">{elapsed(workingMs)}</span></>}
        {hire.tokens > 0 ? <>{dot}<span className="hire-tokens" title="Tokens this agent has used so far">{tokensOf(hire.tokens)} tokens</span></> : null}
        {hire.costUsd !== undefined
          ? <>{dot}<span className="hire-cost" title="What this agent reports it has cost, in US dollars at API prices. On a subscription nothing is charged for it.">{costOf(hire.costUsd)}</span></>
          : null}
        {!isWorking(hire) && hire.changedFileCount !== undefined
          ? <>{dot}<span className="hire-files" title="How many files this agent's run changed, counted by what the files held before and after. 0 means it changed nothing, whatever it said.">{hire.changedFileCount === 1 ? '1 file changed' : `${hire.changedFileCount} files changed`}</span></>
          : null}
        {hire.engineVersion
          ? <>{dot}<span className="hire-engine" title="The version of the jawata engine this agent's run went through. After an update and a restart, a newer run says the newer version.">{`engine ${hire.engineVersion}`}</span></>
          : null}
        {hire.toolUse && (hire.toolUse.shellOnJava.length > 0 || hire.toolUse.failed.length > 0 || hire.toolUse.stepsOpen > 0 || hire.toolUse.ownAgents.length > 0 || !!hire.toolUse.ownAgentsUnheld || !hire.toolUse.observed)
          ? <>{dot}<UseMark use={hire.toolUse} /></> : null}
        </span>
      </div>
      <TaskLine hire={hire} workingMs={workingMs} earlier={earlier} />
      <FactsLines hire={hire} shown={shown} />
      {hire.refusal ? (
        <div className="hire-refusal" title="The engine's own words for why it did not start this agent">
          <span className="hire-brief-label">Refused:</span> {hire.refusal}
        </div>
      ) : null}
      {hire.endedBecause && hire.state === 'failed' ? (
        <div className="hire-ended" title="Why this agent failed, in the engine's own words, and the check that did not pass">
          <span className="hire-brief-label">Ended because:</span> {hire.endedBecause}
        </div>
      ) : null}
      {!hire.workingOn && hire.step && isWorking(hire) && !hire.facts?.lastSaid ? (
        <div className="hire-step" title={`${hire.step}\n\nThe latest line this agent wrote about what it is doing. Nothing makes an agent write one, so an agent without it may still be working.`}>
          <span className="hire-brief-label">Now:</span> {hire.step}
        </div>
      ) : null}
      {unfolded && hire.toolUse && (hire.toolUse.shellOnJava.length > 0 || hire.toolUse.failed.length > 0 || hire.toolUse.stepsOpen > 0) ? <ShellOnJavaList use={hire.toolUse} /> : null}
      {unfolded ? (
        <div className="hire-opened">
          {hire.task ? (
            <div className="hire-section" data-section="brief" title={`The whole brief ${leadName} gave ${who} for the task it works on now, or worked on last. Read only.`}>
              <div className="hire-section-title">{`Brief from ${leadName}`}</div>
              <div className="hire-brief-text">{hire.task}</div>
            </div>
          ) : null}
          {earlier.length > 0 ? (
            <div className="hire-section" data-section="earlier" title="The tasks this agent had before, newest first, and how each ended.">
              <div className="hire-section-title">{`Earlier tasks of ${who}`}</div>
              {earlier.map(t => <div className="hire-earlier-task" key={t.planId}>{earlierTaskLine(t)}</div>)}
            </div>
          ) : null}
          <div className="hire-section" data-section="calls" title={`The calls ${who} made for this task. Read only: nothing here is typed into.`}>
            <div className="hire-section-title">{engineShown ? `Calls (latest ${engineCalls.length})` : calls.length > 0 ? `Calls (${calls.length})` : 'Calls'}</div>
            <div className="hire-transcript" role="log" aria-label="Calls, read only" title="Read only">
              {engineShown ? <EngineCalls calls={engineCalls} answers={hire.answers ?? []} />
                : turns === undefined ? <div className="hire-transcript-wait">Loading…</div>
                : turns.length > 0 && turns[0].role === 'missing' ? <div className="hire-transcript-empty hire-transcript-missing" title={turns[0].text}>This agent has no transcript for this hire.</div>
                : calls.length === 0 ? <div className="hire-transcript-empty" title="This agent has made no calls so far.">No calls recorded for this agent.</div>
                : calls.map((t, i) => (t.status !== undefined || t.diff !== undefined || t.output !== undefined)
                  ? <TranscriptCall turn={t} key={i} />
                  : <div className="hire-turn tool" key={i}>{t.text}</div>)}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** The principal's tool calls, turn by turn as they were made, the conversation's first turn first. */
function principalCalls(state: ViewState): ToolCallView[][] {
  return state.entries.flatMap(e => {
    if (e.kind !== 'turn') { return []; }
    const calls = e.turn.parts.flatMap(p => (p.kind === 'tool' ? [p.tool] : []));
    return calls.length > 0 ? [calls] : [];
  });
}

const countOf = (n: number): string => `${n} tool call${n === 1 ? '' : 's'}`;

/** Below the principal: the calls of its latest turn that made any, folded and each one line that opens. No log of earlier turns' calls is kept here. */
function PrincipalCalls({ state }: { state: ViewState }) {
  const turns = principalCalls(state);
  if (turns.length === 0) { return null; }
  const latest = turns[turns.length - 1];
  return (
    <div className="principal-calls">
      <details className="principal-calls-latest">
        <summary className="principal-calls-title" title="The calls the principal made in its latest turn; a click shows them">{countOf(latest.length)}</summary>
        {latest.map(t => <Tool tool={t} key={t.toolCallId} />)}
      </details>
    </div>
  );
}

/** What the Ask the team button sends the principal: the ask the team tool answers (28h-bugfixes 1b H4; it left the hire tool in Phase 2b_1 item 6). */
const ASK_THE_TEAM = 'Ask the team what each agent is really doing right now (the team tool, action ask), then give me one summary with the engine\'s counts.';

/** How long an armed Stop all waits for its second click before it falls back. */
const STOP_ALL_ARMED_MS = 3_000;

/**
 * A Stop that asks twice (28h-bugfixes H9, F24; his words: "The stop all button should get a confirmation pop up or be red or so", and his choice
 * of the inline two-step with a red border): one click arms it as a solid red question with the count, which falls back after a few seconds or on
 * a click elsewhere; the second click stops. No pop-up window, so it is the same in every host. With {@code ask} false it stops at once.
 */
function TwoStepStop({ className, idle, question, title, ask, onStop }: {
  className: string; idle: string; question: string; title: string; ask: boolean; onStop: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!armed) { return; }
    const fallBack = setTimeout(() => setArmed(false), STOP_ALL_ARMED_MS);
    const elsewhere = (event: MouseEvent) => { if (!button.current?.contains(event.target as Node)) { setArmed(false); } };
    document.addEventListener('mousedown', elsewhere);
    return () => { clearTimeout(fallBack); document.removeEventListener('mousedown', elsewhere); };
  }, [armed]);
  return (
    <button ref={button} className={className + (armed ? ' armed' : '')} title={ask ? `${title} Click once to arm it, a second time to stop.` : title}
      onClick={() => { if (armed || !ask) { setArmed(false); onStop(); } else { setArmed(true); } }}>
      {armed ? question : idle}
    </button>
  );
}

/** Stop all: idle it reads "Stop all (N)" in red, and it always asks twice. */
function StopAllButton({ count, send }: { count: number; send: (intent: ViewIntent) => void }) {
  return (
    <TwoStepStop className="hire-stop-all" idle={`Stop all (${count})`} question={`Stop ${count} agent${count === 1 ? '' : 's'}?`} ask
      title="Stops every agent of this conversation, the principal's running turn and the agents they hired included, and ends every program they started, background ones too. The number counts the principal while it works."
      onStop={() => send({ type: 'stopAll' })} />
  );
}

/** The principal, from the moment a message is sent: its brain is a control, and a change holds from the next message. */
function PrincipalRow({ state, send, menuOpen, onMenu }: { state: ViewState; send: (intent: ViewIntent) => void; menuOpen: boolean; onMenu: () => void }) {
  // 8d: the principal's running time counts on only while the page is shown
  const pageShown = usePageShown();
  const seconds = useRunningSeconds(state.processing, !pageShown);
  const brain = principalBrainOf(state.session);
  const asked = [...state.entries].reverse().find(e => e.kind === 'user');
  return (
    <div className="hire principal hire-grid" data-depth={0} style={{ paddingLeft: '0px' }}>
      <span className="hire-fold-cell" />
      <div className={'hire-line hire-head hire-row' + (state.processing ? ' running' : '')} title="jawata itself: it reads your message and hands the work to the other agents.">
        <span className="hire-seat" title="jawata itself: it reads your message and hands the work to the other agents.">principal <span className="hire-cmd">(/main)</span></span>
        {state.hires.some(isWorking)
          ? <button className="hire-ask-team" title="Asks every working agent what it is really doing: the principal asks the team, a waiting agent answers in its own words, a working one is described from what the engine saw, and the principal writes you one summary. If the principal is busy, your question waits for its turn to end."
              onClick={() => send({ type: 'sendPrompt', text: ASK_THE_TEAM })}>Ask the team</button>
          : null}
        {/* 28hb-139: Stop all ends the principal's turn too, so it counts the principal while it works, and is not shown while nothing works */}
        {state.processing || state.hires.some(isWorking)
          ? <StopAllButton count={state.hires.filter(isWorking).length + (state.processing ? 1 : 0)} send={send} /> : null}
      </div>
      <div className={'hire-line hire-figures hire-row' + (state.processing ? ' running' : '')} title="The program and model the principal runs on, its state and how long it has been at your message">
        {brain ? <PrincipalBrainPicker brain={brain} open={menuOpen} onToggle={onMenu} send={send} /> : null}
        <span className="hire-figures-rest">
          {brain ? dot : null}
          {state.processing ? <span className="hire-state" title={STATE_WORDS.running}>running</span> : <span className="hire-state" title="The principal is waiting for your next message.">waiting for you</span>}
          {state.processing ? <>{dot}<span className="hire-time" title="How long the principal has been at this message">{elapsed(seconds * 1000)}</span></> : null}
        </span>
      </div>
      {state.processing && asked && asked.kind === 'user' ? (
        <div className="hire-line hire-task" title="Your message the principal is answering now.">
          <span className="hire-task-words"><span className="hire-brief-label">Working on:</span>{' '}<span className="hire-task-text">{`your message “${firstWords(asked.text)}”`}</span></span>
        </div>
      ) : null}
      <PrincipalCalls state={state} />
    </div>
  );
}

/** One earlier run: what the person asked, the agents it hired that have ended, and what they cost. */
interface EarlierRun { key: string; task: string; hires: HireView[]; cost: number; unreported: number }

const TASK_WORDS = 10;

/** How many earlier runs are listed before "more..." is asked for. */
const EARLIER_RUNS_SHOWN = 10;

/** The first words of a message or brief, its first line only, with an ellipsis where words were left out. */
function firstWords(text: string): string {
  const words = (text.trim().split('\n')[0] ?? '').split(/\s+/).filter(w => w.length > 0);
  return words.length > TASK_WORDS ? words.slice(0, TASK_WORDS).join(' ') + '…' : words.join(' ');
}

/**
 * The runs before the latest team, newest first: each turn that hired anyone, with the message of the person it answered and the hires under
 * them that have ended. A hire no turn of this conversation names (one a reloaded conversation brought back) forms a last run of its own.
 */
function earlierRuns(state: ViewState, team: ReadonlySet<string>): EarlierRun[] {
  const byPlan = new Map(state.hires.map(h => [h.planId, h]));
  const taken = new Set<string>(team);
  const groups: { ids: Set<string>; asked: string }[] = [];
  let asked = '';
  for (const entry of state.entries) {
    if (entry.kind === 'user') { asked = entry.text; continue; }
    if (entry.kind !== 'turn') { continue; }
    const ids = new Set<string>();
    for (const part of entry.turn.parts) {
      if (part.kind === 'tool' && part.tool.planId && byPlan.has(part.tool.planId) && !taken.has(part.tool.planId)) { ids.add(part.tool.planId); }
    }
    ids.forEach(id => taken.add(id));
    for (let grown = true; grown;) {
      grown = false;
      for (const h of state.hires) {
        if (h.parentPlanId && ids.has(h.parentPlanId) && !taken.has(h.planId)) { ids.add(h.planId); taken.add(h.planId); grown = true; }
      }
    }
    if (ids.size > 0) { groups.push({ ids, asked }); }
  }
  // The hires the engine's runs put in a turn (sessionRuns) and no entry names: one run per turn, older than every run the entries name, newest
  // turn first. A hire with no turn of its own joins the turn of its parent.
  const turnOf = (h: HireView): number | undefined => state.runTurns[h.planId] ?? (h.parentPlanId ? state.runTurns[h.parentPlanId] : undefined);
  const byTurn = new Map<number, Set<string>>();
  for (const h of state.hires) {
    const turn = turnOf(h);
    if (taken.has(h.planId) || turn === undefined) { continue; }
    byTurn.set(turn, (byTurn.get(turn) ?? new Set<string>()).add(h.planId));
  }
  // a hire no turn names, the engine's runs not having it either, forms the last run of its own, as before
  const unnamed = state.hires.filter(h => !taken.has(h.planId) && turnOf(h) === undefined).map(h => h.planId);
  const runs = groups.map(g => ({ ids: g.ids, asked: g.asked })).reverse();
  for (const turn of [...byTurn.keys()].sort((a, b) => b - a)) { runs.push({ ids: byTurn.get(turn) ?? new Set<string>(), asked: '' }); }
  if (unnamed.length > 0) { runs.push({ ids: new Set(unnamed), asked: '' }); }
  return runs.flatMap(g => {
    const hires = state.hires.filter(h => g.ids.has(h.planId) && !isWorking(h) && everRan(h));
    if (hires.length === 0) { return []; }
    const reported = hires.filter(h => h.costUsd !== undefined);
    // 28h-bugfixes H25 (e): a run is titled with what it did, the task of the hire the turn started, not with the first line of the message it
    // answered (his screenshot of 2026-12-04: runs read "Resume 2a" and "Waiting for my commit by hand: …"); the message only when no task came.
    // The few words the hirer gave come first, as on the agent's own card: a brief that continues an agent opens with the same sentence every
    // time, and ten runs read "You continue Emil 2's run (same seat, your session is…" (his screenshot of 2026-12-06)
    const started = hires.find(h => !h.parentPlanId || !g.ids.has(h.parentPlanId)) ?? hires[0];
    return [{
      key: hires[0].planId,
      task: started.workingOn || firstWords(started.task) || firstWords(g.asked),
      hires,
      cost: reported.reduce((sum, h) => sum + (h.costUsd ?? 0), 0),
      unreported: hires.length - reported.length,
    }];
  });
}

/** The line of one earlier run: its task, its agents and what they cost; a cost nobody reported is said, never shown as zero. */
function earlierLine(run: EarlierRun): string {
  const agents = `${run.hires.length} agent${run.hires.length === 1 ? '' : 's'}`;
  const cost = run.unreported === 0 ? costOf(run.cost)
    : run.unreported === run.hires.length ? 'cost not reported'
    : `${costOf(run.cost)} and ${run.unreported} not reported`;
  return `${run.task} · ${agents} · ${cost}`;
}

/** The engine's outcome kinds in the order the Done line counts them; any other kind follows in the order first seen, and `failed` (the legacy key) is last. */
const OUTCOME_ORDER = ['DONE', 'NOT_PROVEN', 'LIMIT_KEPT', 'LIMIT_NOTHING', 'NOTHING_DONE', 'CUT_OFF'];

/**
 * The line of one lead in Done (this run): the lead, its hires, how many of them ended in each way (in the engine's words) and what they cost; a
 * cost nobody reported is said, never shown as zero. Two neighbouring counts with the same counted text are one count (28hb-235, FX-C5).
 */
function doneLine(group: DoneGroup): string {
  const hires = group.hires.length;
  const cost = group.unreported === 0 ? costOf(group.cost)
    : group.unreported === hires ? 'cost not reported'
    : `${costOf(group.cost)} and ${group.unreported} not reported`;
  const kinds = [...group.byOutcome.keys()];
  const order = [
    ...OUTCOME_ORDER.filter(k => group.byOutcome.has(k)),
    ...kinds.filter(k => !OUTCOME_ORDER.includes(k) && k !== 'failed'),
    ...(group.byOutcome.has('failed') ? ['failed'] : []),
  ];
  const counts: { count: number; counted: string }[] = [];
  for (const kind of order) {
    const at = group.byOutcome.get(kind);
    if (!at || at.count === 0) { continue; }
    const last = counts[counts.length - 1];
    if (last && last.counted === at.counted) { last.count += at.count; } else { counts.push({ count: at.count, counted: at.counted }); }
  }
  const middle = counts.length === 0 ? '0 failed' : counts.map(c => `${c.count} ${c.counted}`).join(' · ');
  const attempted = group.attempted > 0 ? ` · ${group.attempted} attempted` : '';
  return `${group.lead} · ${hires} hire${hires === 1 ? '' : 's'} · ${middle}${attempted} · ${cost}`;
}

/**
 * The latest team with the agents above each of its hires added (28h-bugfixes C2): the team holds the hires the principal made and those
 * under them, not the agents that hired those, so an ended agent whose hired agent is in the team stands in Done with its own lead.
 */
function teamWithAncestors(team: ReadonlySet<string>, hires: readonly HireView[]): Set<string> {
  const parentOf = new Map(hires.map(h => [h.planId, h.parentPlanId]));
  const out = new Set(team);
  for (const id of team) {
    let up = parentOf.get(id);
    while (up !== undefined && !out.has(up)) { out.add(up); up = parentOf.get(up); }
  }
  return out;
}

// 8b: how many times the row derivation of AgentsPanel has run; read through rowsDerivedCount()
let rowsDerivations = 0;

/**
 * Counts how many times the Agent Control rows have been derived since the page loaded. It exists so a test can prove that a re-render
 * which changes no hire does not derive the rows again (8b: Agent Control re-derived every row on each state change).
 */
export function rowsDerivedCount(): number {
  return rowsDerivations;
}

/**
 * The Agent Control panel: always shown, the principal from the moment a message is sent, and the agents that work as the tree they were
 * hired in. Each agent's talk is folded until asked for, and its brain is a control that replaces it. Nothing here is typed into.
 */
export function AgentsPanel({ state, send }: { state: ViewState; send: (intent: ViewIntent) => void }) {
  const [unfolded, setUnfolded] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<string | null>(null);
  // 8f-b: the notice lines the user closed, page-local: an agent's closed words stay closed while the engine says the same words again
  const [closedNotices, setClosedNotices] = useState<Record<string, string>>({});
  // 8d: the Hires list is open while any hire works (and follows that when it changes); the cards' clocks count on only while it is open and the page is shown
  const anyWorking = state.hires.some(isWorking);
  const [hiresOpen, setHiresOpen] = useState(anyWorking);
  const pageShown = usePageShown();
  useEffect(() => { setHiresOpen(anyWorking); }, [anyWorking]);
  // 8b: Agent Control re-rendered and re-derived every row on each state change; the rows depend only on the hires and the entries
  const derived = useMemo(() => {
    rowsDerivations++;
    const team = latestTeam(state);
    const ran = state.hires.filter(everRan);
    // Phase 1b H6: only the refusals of this run are counted; an older one is said once, apart (his words 2026-12-03: "7 releases and 10 restarts")
    const thisRun = latestAttempts(state);
    const neverStarted = state.hires.filter(h => !everRan(h) && thisRun.has(h.planId));
    const earlierNeverStarted = state.hires.filter(h => !everRan(h) && !thisRun.has(h.planId));
    // 28h-bugfixes D4: one card per agent; a hire that continues an agent is its new task, and its earlier tasks are in its fold
    const { agents, earlier } = agentsOf(ran);
    // 28h-bugfixes C2: the observers are checks on an agent, not rows; a failed hire of the latest team stays in Hires until it is handled
    const { others, checks } = splitObservers(agents);
    // 8f-c: an ended check of an agent no longer shown is listed once under Earlier, with the name of the hire it judged
    const orphanChecks = endedChecks(agents, others, state.hires);
    const rows = workingTree(others, unhandledFailed(others, ran, team));
    const shownIds = new Set(rows.map(r => r.hire.planId));
    // 28h z42: a hire refused or never started under a team lead is in the team (latestTeam grows through parents), so it is this run's attempt
    const done = doneGroups(others, shownIds, teamWithAncestors(team, others), state.hires.filter(h => !everRan(h) && team.has(h.planId)));
    const runs = earlierRuns(state, team);
    return { neverStarted, earlierNeverStarted, agents, earlier, others, checks, orphanChecks, rows, done, runs };
  }, [state.hires, state.entries]);
  const { neverStarted, earlierNeverStarted, agents, earlier, others, checks, orphanChecks, rows, done, runs } = derived;
  const [openAttempts, setOpenAttempts] = useState(false);
  const [openRuns, setOpenRuns] = useState<Record<string, boolean>>({});
  const [allRuns, setAllRuns] = useState(false);
  const hired = state.hires.filter(isWorking).length;
  const working = hired + (state.processing ? 1 : 0);
  // 28hb-233: the ended hires of the latest team, the same set Hires and Done show, so the three figures of the line belong to one run
  const finished = rows.filter(r => !isWorking(r.hire)).length + done.reduce((n, g) => n + g.hires.length, 0);
  const attempts = neverStarted.length === 1 ? '1 hire never started' : `${neverStarted.length} hires never started`;
  // 8f-b: a notice the user closed stays closed for the same words; other words of the same agent show again
  const noticesShown = Object.entries(state.notLoaded).filter(([agent, why]) => closedNotices[agent] !== why);
  const fold = (planId: string) => {
    const opening = !unfolded[planId];
    setUnfolded(u => ({ ...u, [planId]: opening }));
    if (opening) { send({ type: 'openTranscript', planId }); }
  };
  const toggleMenu = (planId: string) => {
    if (menu === planId) { setMenu(null); return; }
    setMenu(planId);
    send({ type: 'listBrains' }); // asked each time the list opens: a brain the agent gained since shows
  };
  return (
    <div className="agents agents-panel">
      <div className="agents-title" title="The agents of this conversation. The numbers are what the agent last reported.">
        {working === 1 ? '1 agent working' : `${working} agents working`}{finished > 0 ? ` · ${finished} finished` : ''}{neverStarted.length > 0 ? ` · ${neverStarted.length} never started` : ''}
      </div>
      {noticesShown.length > 0 ? (
        // 28hb-135: what keeps an agent from loading, and each seat of the working chain whose hire cannot start, in the engine's words
        <div className="agents-not-loaded" role="alert"
          title="Agents the engine says cannot be loaded or hired, and why. A seat named here is refused when it is hired; set its program on the Seats page. A line goes when its agent can be loaded again, or when you close it.">
          {noticesShown.map(([agent, why]) => (
            // 8f-b: the close control has no text of its own; its × is drawn by the stylesheet, so the line's text is the reason alone
            <div className="agents-not-loaded-line" key={agent}>{why}
              <button type="button" className="agents-not-loaded-close" aria-label="Close this notice" title="Close this notice"
                onClick={() => setClosedNotices(c => ({ ...c, [agent]: why }))} />
            </div>
          ))}
        </div>
      ) : null}
      {!state.session && !state.processing && rows.length === 0 && done.length === 0 ? <div className="agents-none">No agents are working.</div> : null}
      {state.session || state.processing ? <PrincipalRow state={state} send={send} menuOpen={menu === 'principal'} onMenu={() => setMenu(m => (m === 'principal' ? null : 'principal'))} /> : null}
      {rows.length > 0 ? (
        <details className="agents-hires" open={hiresOpen} onToggle={e => setHiresOpen(e.currentTarget.open)}>
          <summary className="agents-hires-title hire-grid" title="The agents the principal hired in its latest team, and the agents they hired. Open while any of them works.">
            <span className="hire-fold-cell fold-mark" aria-hidden="true" /><span className="hire-line">{`Hires (${rows.length})`}</span>
          </summary>
          {rows.map(({ hire, depth }) => (
            <Row key={hire.planId} hire={hire} depth={depth + HIRES_DEPTH} state={state} send={send} earlier={earlier.get(hire.planId) ?? []} observers={checks.get(hire.planId) ?? []}
              unfolded={!!unfolded[hire.planId]} onFold={() => fold(hire.planId)} menuOpen={menu === hire.planId} onMenu={() => toggleMenu(hire.planId)} shown={hiresOpen && pageShown} />
          ))}
        </details>
      ) : null}
      {unshownChecks(agents, others).map(o => (
        <div className="hire-observer-alone" key={o.planId} title="A check on an agent that is not shown in this panel: one check an observer made, with its state and what it cost">
          {['observer check', STATE_LABELS[o.state] ?? o.state, ...(o.costUsd !== undefined ? [costOf(o.costUsd)] : [])].join(' · ')}
        </div>
      ))}
      {done.length > 0 ? (
        <div className="agents-done">
          <div className="agents-done-title" title={`${done.length === 1 ? 'One lead' : `${done.length} leads`} listed. The ended agents of the latest team, grouped by the agent that hired them; a folded line gives its count, how its hires ended in the engine's words and what they cost.`}>Done (this run)</div>
          {done.map(group => (
            <details className="agents-done-lead" key={group.leadId ?? 'principal'}>
              <summary title="The lead, how many agents it hired that ended in this run, how many ended in each way in the engine's words, and what they cost. A cost an agent did not report is not counted as zero.">{doneLine(group)}</summary>
              {group.hires.map(hire => (
                <Row key={hire.planId} hire={hire} depth={HIRES_DEPTH} state={state} send={send} earlier={earlier.get(hire.planId) ?? []} observers={checks.get(hire.planId) ?? []}
                  unfolded={!!unfolded[hire.planId]} onFold={() => fold(hire.planId)} menuOpen={menu === hire.planId} onMenu={() => toggleMenu(hire.planId)} />
              ))}
            </details>
          ))}
        </div>
      ) : null}
      {neverStarted.length > 0 ? (
        <details className="agents-attempts" open={openAttempts}
          onToggle={e => setOpenAttempts((e.currentTarget as HTMLDetailsElement).open)}>
          <summary className="agents-attempts-title" title="Hires of this conversation that never started: the engine refused them, or never named them. They did no work. Open to read each.">{attempts}</summary>
          {openAttempts ? neverStarted.map(hire => (
            <Row key={hire.planId} hire={hire} depth={HIRES_DEPTH} state={state} send={send}
              unfolded={!!unfolded[hire.planId]} onFold={() => fold(hire.planId)} menuOpen={menu === hire.planId} onMenu={() => toggleMenu(hire.planId)} />
          )) : null}
        </details>
      ) : null}

      {runs.length > 0 || earlierNeverStarted.length > 0 || orphanChecks.length > 0 ? (
        <div className="agents-earlier">
          <div className="agents-earlier-title" title="Runs of this conversation before the latest team, newest first. Each line gives what you asked, how many agents it used and what they cost; open one to see its team.">Earlier</div>
          {orphanChecks.map(({ check, judged }) => (
            <div className="agents-earlier-check" key={check.planId} title="An observer check of an agent no longer in the running list: one check an observer made, with its state and what it cost">
              {['check on ' + judged, STATE_LABELS[check.state] ?? check.state, ...(check.costUsd !== undefined ? [costOf(check.costUsd)] : [])].join(' · ')}
            </div>
          ))}
          {(allRuns ? runs : runs.slice(0, EARLIER_RUNS_SHOWN)).map(run => (
            <details className="agents-earlier-run" key={run.key} open={!!openRuns[run.key]}
              onToggle={e => { const now = (e.currentTarget as HTMLDetailsElement).open; setOpenRuns(o => (!!o[run.key] === now ? o : { ...o, [run.key]: now })); }}>
              <summary title={`${run.task} — the agents of this run that have ended. A cost an agent did not report is not counted as zero.`}>{earlierLine(run)}</summary>
              {openRuns[run.key] ? workingTree(run.hires, new Set(run.hires.map(h => h.planId))).map(({ hire, depth }) => (
                <Row key={hire.planId} hire={hire} depth={depth + HIRES_DEPTH} state={state} send={send}
                  unfolded={!!unfolded[hire.planId]} onFold={() => fold(hire.planId)} menuOpen={menu === hire.planId} onMenu={() => toggleMenu(hire.planId)} />
              )) : null}
            </details>
          ))}
          {earlierNeverStarted.length > 0 ? (
            <details className="agents-earlier-attempts">
              <summary title="Hires of earlier runs of this conversation that the engine refused or never named. They did no work. Open to read each.">
                {earlierNeverStarted.length === 1 ? '1 earlier hire never started' : `${earlierNeverStarted.length} earlier hires never started`}
              </summary>
              {earlierNeverStarted.map(hire => (
                <Row key={hire.planId} hire={hire} depth={HIRES_DEPTH} state={state} send={send}
                  unfolded={!!unfolded[hire.planId]} onFold={() => fold(hire.planId)} menuOpen={menu === hire.planId} onMenu={() => toggleMenu(hire.planId)} />
              ))}
            </details>
          ) : null}
          {!allRuns && runs.length > EARLIER_RUNS_SHOWN
            ? <button className="agents-earlier-more" title="Show the earlier runs that are not listed." onClick={() => setAllRuns(true)}>more...</button>
            : null}
        </div>
      ) : null}
    </div>
  );
}
