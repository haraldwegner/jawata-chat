import { useEffect, useRef, useState } from 'react';
import { useEscape } from './escape.js';
import { MODE_OPTION, type ViewIntent, type ViewSession } from '@jawata/chat-core/view';

/** The option that holds the principal's brain, sent by the agent with the session. */
const PRINCIPAL_BRAIN = 'principal-brain';

type RawChoice = { value?: string; name?: string; agent?: string };
type RawOption = { id: string; currentValue?: string; options?: unknown[]; groupBy?: string };

/** One brain the principal can run on. */
export interface BrainChoice { value: string; name: string; agent?: string }

/** The principal's brain as the agent reports it: what it is now and what it could be; null when the agent reports none. */
export function principalBrainOf(session: ViewSession | null | undefined): { current: string; label: string; choices: BrainChoice[]; grouped: boolean; configId: string } | null {
  const options = (session?.configOptions ?? []) as unknown as RawOption[];
  const option = options.find(o => o?.id === PRINCIPAL_BRAIN);
  if (!option) { return null; }
  const choices = ((option.options ?? []) as RawChoice[]).filter(Boolean).map(c => ({ value: c.value ?? '', name: c.name || c.value || '', agent: c.agent }));
  const current = option.currentValue ?? '';
  // The agent marks a long menu to be grouped by the field every row then carries (28h z49).
  const grouped = option.groupBy === 'agent' && choices.every(c => c.agent);
  return { current, label: choices.find(c => c.value === current)?.name || current, choices, grouped, configId: PRINCIPAL_BRAIN };
}

/**
 * The principal's brain as a control: a button with the brain in use, and a menu of what the agent offers for it. A choice other than the
 * one in use sends the agent's own config option, the one request the agent knows for it; the agent applies it from the next message.
 * Agent Control's principal row and the chat's input row both use this one control, so both offer the same and send the same.
 */
export function PrincipalBrainPicker({ brain, open, onToggle, send, className }: {
  brain: NonNullable<ReturnType<typeof principalBrainOf>>;
  open: boolean;
  onToggle: () => void;
  send: (intent: ViewIntent) => void;
  /** Classes added to the button, for the place it stands in. */
  className?: string;
}) {
  const choose = (value: string) => {
    onToggle();
    if (value !== brain.current) { send({ type: 'setConfigOption', configId: brain.configId, value }); }
  };
  // A long menu shows one head per agent; the running one starts unfolded, and a click on a head shows or hides that agent's models.
  const running = brain.choices.find(c => c.value === brain.current)?.agent ?? '';
  const [toggled, setToggled] = useState<string[]>([]);
  const unfolded = (agent: string) => toggled.includes(agent) !== (agent === running);
  const fold = (agent: string) => setToggled(now => now.includes(agent) ? now.filter(a => a !== agent) : [...now, agent]);
  // Each opening starts over: the running agent unfolded, whichever agent was running or unfolded the last time.
  useEffect(() => setToggled([]), [open, running]);
  const agents = brain.grouped ? [...new Set(brain.choices.map(c => c.agent as string))] : [];
  const row = (c: BrainChoice, shown: string) => (
    <div className="brain-item" role="option" aria-selected={c.value === brain.current} tabIndex={0} key={c.value}
      title={c.value === brain.current ? `${c.name} is in use.` : `Use ${c.name} from your next message.`}
      onClick={() => choose(c.value)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(c.value); } }}>
      <span className="brain-check">{c.value === brain.current ? '✓' : ''}</span>{shown}
    </div>
  );
  // The list closes on Esc (the topmost open thing first) and on a click beside it, being a dropdown (his words, 2026-11-17 and 2026-11-18).
  const wrap = useRef<HTMLSpanElement>(null);
  useEscape(open, onToggle);
  useEffect(() => {
    if (!open) { return undefined; }
    const onPress = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) { onToggle(); } };
    document.addEventListener('mousedown', onPress);
    return () => document.removeEventListener('mousedown', onPress);
  }, [open, onToggle]);
  return (
    <span className="brain-wrap" ref={wrap}>
      <button className={'brain-btn' + (className ? ' ' + className : '')} aria-haspopup="listbox" aria-expanded={open}
        title="The brain of the principal. Click to choose another; it takes over from your next message. Its default is set in jawata studio, Seats view." onClick={onToggle}>{brain.label + ' ▾'}</button>
      {open ? (
        <div className="brain-menu" role="listbox" aria-label="Brain for the principal">
          {brain.grouped ? agents.map(agent => {
            const own = brain.choices.filter(c => c.agent === agent);
            return (
              <div className="brain-group" role="group" aria-label={agent} key={agent}>
                <div className="brain-group-head" role="button" tabIndex={0} aria-expanded={unfolded(agent)} title={`Show or hide the models of ${agent}.`}
                  onClick={() => fold(agent)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fold(agent); } }}>
                  {`${unfolded(agent) ? '▾' : '▸'} ${agent} (${own.length})`}
                </div>
                {unfolded(agent) ? own.map(c => row(c, c.name.startsWith(agent + ' · ') ? c.name.slice(agent.length + 3) : c.name)) : null}
              </div>
            );
          }) : brain.choices.map(c => row(c, c.name))}
        </div>
      ) : null}
    </span>
  );
}

/** What the switch says on hover: the mock-up's words, copied (28i-S27-ux-workflow-control-mockup-v2.html, the `switch` element). */
const MODE_TITLE = 'Team: jawata hands the work to its agents (project manager, chief engineers, developers, testers). Single: main works alone and hires only reviewers and, on your release word, the release manager. Holds until you change it. A marked range runs in both.';

/**
 * The Team / Single switch: two parts, the one in use marked. Pressing the unmarked part sends its value, once; the mark moves only when the
 * agent answers with the new value, so a press alone shows nothing changed.
 */
export function ModeSwitch({ team, onPress }: { team: boolean; onPress: (value: 'team' | 'single') => void }) {
  const part = (value: 'team' | 'single', label: string) => {
    const on = team === (value === 'team');
    return (
      <button type="button" className={'switch-part' + (on ? ' on' : '')} aria-pressed={on}
        style={on ? { background: 'var(--jc-accent)', color: 'var(--jc-on-accent)', fontWeight: 'bold' } : undefined}
        onClick={e => { e.stopPropagation(); if (!on) { onPress(value); } }}>{label}</button>
    );
  };
  return <span className="switch" title={MODE_TITLE} data-config-id={MODE_OPTION}>{part('single', 'Single')}{part('team', 'Team')}</span>;
}

