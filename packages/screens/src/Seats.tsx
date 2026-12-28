import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import {
  ADAPTER_HINT, adapterNotice, BRAIN_HINT, brainOptions, canConnect, CONVERSATION_BRAIN_HINT, conversationOptions, firstSentence, invocationHint, isConversation, onHint, probeSentence, RESET_HINT,
  seatGroups, seatName, WHEN_HINT,
} from './seats-model.js';
import type { BrainStatus, ConversationBrain, ProbeResult, SeatRow, SeatsState } from './seats-model.js';
import type { ScreenProps } from './screen.js';
import type { Json } from '@jawata/screens-port';

const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

/**
 * Which seats are on and which brain each one runs on (Sprint 28k, Amendment 3, Stage 25j). Every change is held by the host until the page's
 * Apply and dropped by its Cancel; the host's answer is the seats as they would be, so what the page shows is what Apply would store.
 */
export function Seats({ port, handle }: ScreenProps): ReactElement {
  const [state, setState] = useState<SeatsState | null>(null);
  const [brains, setBrains] = useState<readonly BrainStatus[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState<Readonly<Record<string, boolean>>>({});
  const [lastTest, setLastTest] = useState<Readonly<Record<string, ProbeResult>>>({});
  const [conversation, setConversation] = useState<readonly ConversationBrain[]>([]);
  const [models, setModels] = useState<Readonly<Record<string, readonly string[]>>>({});
  /** The brains whose models were asked already: each is asked once per page, as the first ask opens a session of it. */
  const modelsAsked = useRef(new Set<string>());
  /** The brains a Connect has been asked for, shown as connecting until the next reading of the brains. */
  const [connecting, setConnecting] = useState<Readonly<Record<string, boolean>>>({});
  /** Whether the name field of Save as… is open, the name typed in it, and the sentence said after a configuration action. */
  const [naming, setNaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [configNote, setConfigNote] = useState('');

  /** The brains the chat runs on; reading them starts no program. A host that cannot answer leaves the list to the hire brains' check. */
  const readConversation = useCallback((): void => {
    port.conversationBrains().then(answer => { setConversation(answer as unknown as ConversationBrain[]); }, (error: unknown) => {
      setActionError(`chat brains: ${message(error)}`);
    });
  }, [port]);

  /**
   * Asked when the person opens any seat's row, or its list (28h D57 (c): every seat takes the one catalogue), never as the page is read: each brain's first ask opens one session of
   * it. Opening the row asks before the list is clicked, because a list the browser has already opened does not show options that arrive later.
   */
  const askModels = (): void => {
    for (const brain of conversation.filter(one => one.ready && !modelsAsked.current.has(one.id))) {
      modelsAsked.current.add(brain.id);
      // a brain whose session could not be opened offers its default model only; the row says nothing more, as the studio's does
      port.conversationModels(brain.id).then(answer => { setModels(now => ({ ...now, [brain.id]: answer as unknown as string[] })); }, () => undefined);
    }
  };

  /** The brains are asked after the list is shown, so a slow program never holds the page; the last answer stays shown meanwhile. */
  const readBrains = useCallback((): void => {
    port.brainsStatus([]).then(answer => { setBrains(answer as unknown as BrainStatus[]); }, (error: unknown) => {
      setBrains(now => now ?? []);
      setActionError(`brain check: ${message(error)}`);
    });
  }, [port]);

  /** A fresh reading of the seats and of the brains, as the page opens and each time it is focused. */
  const refresh = useCallback(async (): Promise<void> => {
    readBrains();
    readConversation();
    try {
      setState(await port.seatsView() as unknown as SeatsState);
      setLoadError('');
    } catch (error) {
      setLoadError(message(error));
    }
  }, [port, readBrains, readConversation]);

  useEffect(() => {
    handle.refresh = refresh;
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 1000);
    (timer as unknown as { unref?: () => void }).unref?.();
    return () => clearInterval(timer);
  }, [handle, refresh]);

  /** Asks the host to deploy the seats after a change that it accepted; a failure is said on the page like the other action errors. */
  const deploy = async (): Promise<void> => {
    try {
      await port.deploySeats();
    } catch (error) {
      setActionError(`deploySeats: ${message(error)}`);
    }
  };

  const change = async (seat: SeatRow, proposed: Json): Promise<void> => {
    setBusy(true);
    setActionError('');
    try {
      setState(await port.seatChange(seat.name, proposed) as unknown as SeatsState);
      await deploy();
    } catch (error) {
      setActionError(`${seat.name}: ${message(error)}`);
    } finally {
      setBusy(false);
    }
  };

  /** Test first, hold only if the brain answered: a choice that cannot run is never kept for Apply. */
  const chooseBrain = async (seat: SeatRow, value: string): Promise<void> => {
    const [brain, model] = value.split('|');
    setTesting(now => ({ ...now, [seat.name]: true }));
    try {
      const result = await port.brainProbe(brain, isConversation(seat) || !model ? null : model) as unknown as ProbeResult;
      setLastTest(now => ({ ...now, [seat.name]: result }));
      if (result.ok) { await change(seat, { setting: 'brain', brain, model: model || null }); }
    } catch (error) {
      setActionError(`${seat.name}: ${message(error)}`);
    } finally {
      setTesting(now => ({ ...now, [seat.name]: false }));
    }
  };

  /** Asks the host to connect a brain that is not logged in; the page shows it as connecting, and a failure is said with the brain's label. */
  const connect = async (brainId: string, label: string): Promise<void> => {
    setConnecting(now => ({ ...now, [brainId]: true }));
    setActionError('');
    try {
      await port.brainConnect(brainId);
    } catch (error) {
      setActionError(`${label}: ${message(error)}`);
    } finally {
      setConnecting(now => ({ ...now, [brainId]: false }));
    }
  };

  /** Applies a saved configuration to the seats, then deploys them; the page says which one the next hire uses. */
  const applyConfiguration = async (name: string): Promise<void> => {
    setActionError('');
    try {
      setState(await port.seatConfigApply(name) as unknown as SeatsState);
      await deploy();
      setConfigNote(`The next hire uses “${name}”.`);
    } catch (error) {
      setActionError(`${name}: ${message(error)}`);
    }
  };

  /** Saves the seats under the name typed in the field; an empty name asks nothing and says so. */
  const saveConfiguration = async (): Promise<void> => {
    const name = draftName.trim();
    if (!name) { setConfigNote('Give it a name first.'); return; }
    setActionError('');
    try {
      setState(await port.seatConfigSave(name) as unknown as SeatsState);
      setNaming(false);
      setDraftName('');
      setConfigNote(`Saved “${name}”.`);
    } catch (error) {
      setActionError(`${name}: ${message(error)}`);
    }
  };

  if (loadError && !state) { return <p className="screen-error">Could not read the seats: {loadError}</p>; }
  if (!state) { return <p>Loading seats…</p>; }

  const labelOf = (id: string): string => brains?.find(one => one.id === id)?.label ?? id;
  return (
    <div className="screen">
      {loadError ? <p className="screen-error">Could not read the seats: {loadError}</p> : null}
      {actionError ? <p className="screen-error">{actionError}</p> : null}
      {state.configurations ? (
        <div className="seat-configs">
          <label>Configuration{' '}
            <select className="seat-config" value={state.current ?? ''} disabled={busy}
              onChange={event => { void applyConfiguration(event.currentTarget.value); }}>
              {state.configurations.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          {naming
            ? (
              <>
                <input className="seat-config-name" value={draftName} onChange={event => { setDraftName(event.currentTarget.value); }} />
                <button type="button" onClick={() => { void saveConfiguration(); }}>Save</button>
                <button type="button" onClick={() => { setNaming(false); setDraftName(''); }}>Cancel</button>
              </>
            )
            : <button type="button" onClick={() => { setNaming(true); }}>Save as…</button>}
          {configNote ? <span className="seat-note">{configNote}</span> : null}
        </div>
      ) : null}
      {state.errors.map(error => <p key={error} className="screen-error">{error}</p>)}
      {seatGroups(state).map(group => (
        <section key={group.title} className="seat-group">
          <h3 title={group.hint}>{group.title}</h3>
          {group.seats.map(seat => {
            const status = brains?.find(one => one.id === seat.brain);
            const test = lastTest[seat.name];
            const brainHint = isConversation(seat) ? CONVERSATION_BRAIN_HINT : BRAIN_HINT;
            return (
              <div key={seat.name} className={seat.on ? 'seat-line' : 'seat-line seat-off'}>
                {seat.command
                  ? (
                    <label className="screen-check seat-on" title={onHint(seat)}>
                      <input type="checkbox" checked={seat.on} disabled={busy}
                        onChange={event => { void change(seat, { setting: 'enabled', value: event.currentTarget.checked }); }} />
                      <span>On</span>
                    </label>
                  )
                  : <span className="seat-on" />}
                <details className="screen-fold seat-row" onToggle={event => { if (event.currentTarget.open) { askModels(); } }}>
                  <summary>
                    <span className="seat-name" title={invocationHint(seat)}>{seatName(seat)}</span>
                    <span className="seat-first">{firstSentence(seat.purpose)}</span>
                  </summary>
                  <p>{seat.purpose}</p>
                  <dl className="seat-facts">
                    <dt title={WHEN_HINT}>When</dt>
                    <dd title={WHEN_HINT}>{seat.when}</dd>
                    <dt title={brainHint}>Brain</dt>
                    <dd title={brainHint}>
                      {brains === null
                        ? 'checking which brains this machine has…'
                        : (
                          <select className="seat-brain" value={`${seat.brain}|${seat.model ?? ''}`} disabled={busy || testing[seat.name] === true}
                            onFocus={askModels} onMouseDown={askModels}
                            onChange={event => { void chooseBrain(seat, event.currentTarget.value); }}>
                            {(isConversation(seat) ? conversationOptions(seat, conversation, brains, models) : brainOptions(seat, brains, conversation, models))
                              .map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                          </select>
                        )}
                      {testing[seat.name] ? <span className="seat-note">Testing — one word through the brain…</span> : null}
                      {!testing[seat.name] && test ? <span className={test.ok ? 'seat-note' : 'seat-note screen-error'}>{probeSentence(test, labelOf(test.brain))}</span> : null}
                      {!testing[seat.name] && test && !test.ok
                        ? <span className="seat-note">To log in, run <code>{test.loginCommand}</code> in a terminal, then choose it again. The previous choice is kept.</span>
                        : null}
                      {!test && status && status.installed && status.login === 'notLoggedIn'
                        ? (
                          <>
                            <span className="seat-note screen-error">{status.label} is not logged in: {status.reason}</span>
                            <span className="seat-note">To log in, run <code>{status.loginCommand}</code> in a terminal, then open this page again.</span>
                          </>
                        )
                        : null}
                      {!test && status && canConnect(status)
                        ? (
                          <>
                            <button type="button" disabled={connecting[status.id] === true} onClick={() => { void connect(status.id, status.label); }}>{`Connect ${status.label}`}</button>
                            <button type="button" onClick={readBrains}>Check again</button>
                          </>
                        )
                        : null}
                      {!test && status && !status.installed ? <span className="seat-note screen-error">{status.reason}</span> : null}
                      {isConversation(seat)
                        ? conversation.map(adapterNotice).filter(notice => notice !== null).map(notice => (
                          <span key={notice.command} className="seat-note" title={ADAPTER_HINT}>{notice.before} <code>{notice.command}</code> {notice.after}</span>
                        ))
                        : null}
                    </dd>
                  </dl>
                  {seat.customised
                    ? <button type="button" disabled={busy} title={RESET_HINT} onClick={() => { void change(seat, { setting: 'reset' }); }}>Reset to shipped</button>
                    : null}
                </details>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
