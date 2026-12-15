import { useState } from 'react';
import type { AuditGate, AuditRow, AuditState, PersonCommand, ProjectSnapshot, Sprint, Stage } from './types.js';
import { RELEASE_WORD } from './releaseWord.js';
import { IMPORT_PROMPT, SET_UP_PROMPT, STARTUP_PROMPT } from './prompts.js';

/** The five document kinds of a found sprint, in the order the page draws them. */
const FOUND_KINDS = ['raw', 'brainstorm', 'spec', 'plan', 'design'] as const;

const START_SPRINT_PROMPT = 'Start a new sprint: ask me for its name, then make its folder and brainstorm document with the project tool (action sprint_add).';

/** One question: its line, and the command its Confirm sends once. Cancel sends nothing. */
interface Question {
  text: string;
  command: PersonCommand;
}

/** The page's one open question and the row it was asked in: it is drawn there, where the person clicked, and not at the top of the page. */
interface Asked extends Question {
  where: string;
}

/** What a row needs to ask: the page's open question, and how to open one in a row, confirm it and cancel it. */
interface Asking {
  asked: Asked | null;
  ask(where: string, question: Question): void;
  confirm(): void;
  cancel(): void;
}

/** The row of the header, and of the top button that runs the marked stages. */
const IN_HEADER = 'header';
const AT_TOP = 'top';

/**
 * The project page: draws the engine's snapshot and counts nothing itself, except N, the number of marked stages. A button or a mark box
 * hands its command to `onCommand`; starting work hands its text to `onPrompt`. The draw does not change on a click.
 * The page has no style of its own: its look comes from the stylesheet its host puts into the page (the chat's), which reaches it by the
 * class of its root, `project-view`, and gives every button there a look; a Confirm is marked `primary`, the button that sends a decision.
 */
export function ProjectView({ snapshot, onCommand, onPrompt, onOpen, onChoosePlansFolder, onChooseFile }: {
  snapshot: ProjectSnapshot;
  onCommand: (command: PersonCommand) => void;
  onPrompt: (text: string) => void;
  onOpen: (path: string) => void;
  onChoosePlansFolder?: () => Promise<string | null>;
  onChooseFile?: (title: string) => Promise<string | null>;
}) {
  const marked = snapshot.sprints.flatMap(s => s.stages).filter(s => s.mark).length;
  const empty = snapshot.sprints.length === 0;
  // The stage whose Remove stage was pressed and waits for its confirm, as `sprint/stage`; a new snapshot ends the question.
  const [asking, setAsking] = useState<string | null>(null);
  // The release word's question, as the row it was opened in: opened by Release…, ended by Confirm or Cancel, and by a new snapshot like `asking`.
  const [askingRelease, setAskingRelease] = useState<string | null>(null);
  // The one open question of the page (one at a time) and its row: Confirm sends its command once, Cancel sends nothing; a new snapshot ends it.
  const [question, setQuestion] = useState<Asked | null>(null);
  // The folder the person chose, shown until the next start reads it; a new snapshot keeps it while the plans folder is still null.
  const [chosenFolder, setChosenFolder] = useState<string | null>(null);
  // A new snapshot ends every open question, and it ends them while it is drawn. An effect that ran after the draw ended them too late:
  // it also ended a question the person opened between the draw and the effect, so a click straight after a draw seemed to do nothing.
  const [drawn, setDrawn] = useState(snapshot);
  if (drawn !== snapshot) {
    setDrawn(snapshot);
    setAsking(null);
    setAskingRelease(null);
    setQuestion(null);
  }
  const binds = snapshot.releaseWordBindsTo ?? null;
  const chooseFolder = onChoosePlansFolder;
  const chooseFile = onChooseFile;
  const asks: Asking = {
    asked: question,
    ask: (where, asked) => setQuestion({ ...asked, where }),
    confirm: () => { if (question !== null) { onCommand(question.command); setQuestion(null); } },
    cancel: () => setQuestion(null),
  };
  const releaseQuestion = (where: string) => askingRelease === where && binds !== null && (
    <AskRelease binds={binds} onConfirm={() => { onPrompt(RELEASE_WORD); setAskingRelease(null); }} onCancel={() => setAskingRelease(null)} />
  );

  return (
    <div className="project-view" style={{ height: '100vh', overflowY: 'auto', boxSizing: 'border-box' }}>
      <div data-role="header">
        <span data-role="header-line">{headerLine(snapshot)}</span>
        <details data-role="header-menu">
          <summary>⋯</summary>
          <button type="button" data-role="menu-import-existing" title={IMPORT_PROMPT} onClick={() => onPrompt(IMPORT_PROMPT)}>Import existing sprints…</button>
          {binds && <button type="button" data-role="menu-release" onClick={() => setAskingRelease(IN_HEADER)}>Release…</button>}
        </details>
        {releaseQuestion(IN_HEADER)}
        {snapshot.plansFolder === null && chooseFolder && (
          <button type="button" data-role="choose-plans-folder" onClick={() => { void chooseFolder().then(path => { if (path !== null) { setChosenFolder(path); } }); }}>Choose plans folder…</button>
        )}
        {snapshot.plansFolder === null && chosenFolder !== null && (
          <span data-role="plans-folder-chosen">{`Plans folder chosen: ${lastSegment(chosenFolder)} · used from jawata's next start`}</span>
        )}
      </div>

      {marked >= 1 && (
        <div data-role="top-run">
          <button type="button" data-role="run-marked" onClick={() => asks.ask(AT_TOP, runMarkedQuestion(marked))}>{`Run the marked stages (${marked})`}</button>
          <Ask where={AT_TOP} asks={asks} />
        </div>
      )}

      {empty && (
        <div data-role="empty-start">
          No sprints yet. <button type="button" title={START_SPRINT_PROMPT} onClick={() => onPrompt(START_SPRINT_PROMPT)}>Start a sprint</button>{' '}
          <button type="button" data-role="import-existing" title={IMPORT_PROMPT} onClick={() => onPrompt(IMPORT_PROMPT)}>Import existing sprints…</button>{' '}
          <button type="button" data-role="set-up-project" title={SET_UP_PROMPT} onClick={() => onPrompt(SET_UP_PROMPT)}>Set up this project</button>{' '}
          <button type="button" data-role="new-startup-document" title={STARTUP_PROMPT} onClick={() => onPrompt(STARTUP_PROMPT)}>New start-up document</button>
        </div>
      )}

      {byName(snapshot.sprints).map(sprint => {
        const standing = sprint.standing ?? 'open';
        const closed = standing === 'closed';
        const unread = sprint.unread ?? [];
        const audits = sprint.audits ?? [];
        // the engine's lock on the PLAN step: the reason it is refused, or null when the step is open
        const planLock = sprint.phases.find(p => p.phase === 'PLAN')?.lock || null;
        // the add-audit button of a row: it chooses the file, then asks the question with that row's gate and checkpoint
        const canAddAudit = !closed && chooseFile !== undefined && (standing === 'imported' || standing === 'open');
        // the row an audit is added in is the row its button is in: the question comes back there once the file is chosen
        const addAudit = (where: string, gate: AuditGate, checkpoint: string) => {
          if (chooseFile) { void chooseFile('Choose the audit file').then(path => { if (path !== null) { asks.ask(where, addAuditQuestion(sprint, gate, checkpoint, path)); } }); }
        };
        const inHead = `sprint/${sprint.name}`;
        return (
          <section key={sprint.name} data-role="sprint" data-sprint={sprint.name} data-standing={standing}
            style={closed ? { opacity: 0.5 } : undefined}>
            <div data-role="sprint-head">
              <h2>{sprint.name}</h2>
              {!closed && (
                <button type="button" data-role="approve-plan" disabled={planLock !== null} title={planLock ?? undefined}
                  onClick={() => { if (planLock === null) { asks.ask(inHead, approvePlanQuestion(sprint.name)); } }}>Approve plan</button>
              )}
              {!closed && (
                <button type="button" data-role="close-sprint" onClick={() => asks.ask(inHead, closeQuestion(sprint.name))}>Close sprint</button>
              )}
              {standing === 'imported' && (
                <button type="button" data-role="sign-import-sprint" onClick={() => asks.ask(inHead, signOffQuestion(sprint))}>Sign off import</button>
              )}
              <Ask where={inHead} asks={asks} />
            </div>
            {unread.length > 0 && <p data-role="unread">{`Could not read: ${unread.join(', ')}`}</p>}
            <ul data-role="phases">
              {sprint.phases.map(p => {
                const inPhase = `phase/${sprint.name}/${p.phase}`;
                return (
                <li key={p.phase} data-role="phase" data-phase={p.phase} data-state={p.state}>
                  {`${p.phase} ${p.state} ${p.document}`}
                  {p.documentMissing === true && (
                    <>
                      {' '}
                      <span data-role="document-missing" style={WARNING_STYLE}>document missing</span>
                    </>
                  )}
                  {!closed && p.document !== '' && (
                    <>
                      {' '}
                      <button type="button" data-role="sign-off" disabled={!!p.lock} title={p.lock || undefined}
                        onClick={() => { if (!p.lock) { asks.ask(inPhase, signPhaseQuestion(sprint.name, p.phase as 'BRAINSTORM' | 'SPEC' | 'AUDIT' | 'SIGN_OFF' | 'DESIGN' | 'PLAN')); } }}>Sign off</button>
                      {' '}
                      <button type="button" data-role="open-doc" onClick={() => onOpen(p.document)}>Open</button>
                    </>
                  )}
                  {canAddAudit && (p.phase === 'SPEC' || p.phase === 'PLAN') && (
                    <>
                      {' '}
                      <button type="button" data-role="add-audit-from-file" onClick={() => addAudit(inPhase, p.phase === 'SPEC' ? 'RAW_SPEC' : 'SPEC_PLAN', '')}>Add audit from file…</button>
                    </>
                  )}
                  {p.audit && (
                    <AuditParts audit={p.audit} roles={{ audit: 'phase-audit', against: 'phase-audit-against', file: 'audit-file' }} onOpen={onOpen}
                      onOverride={!closed && (p.phase === 'SPEC' || p.phase === 'PLAN')
                        ? () => asks.ask(inPhase, overrideQuestion(sprint.name, p.phase === 'SPEC' ? 'spec' : 'plan'))
                        : undefined} />
                  )}
                  <Ask where={inPhase} asks={asks} />
                </li>
                );
              })}
            </ul>
            {audits.length > 0 && (
              <ul data-role="audits">
                {audits.map(a => <AuditLine key={a.id} audit={a} />)}
              </ul>
            )}
            {!closed && (
              <ol>
                {[...sprint.stages].sort((a, b) => a.order - b.order).map(stage => (
                  <StageRow key={stage.id} stage={stage} sprint={sprint.name} marked={marked} onCommand={onCommand} asks={asks}
                    importedDone={standing === 'imported' && (snapshot.closed.some(c => c.sprint === sprint.name && c.stage === stage.id) || (stage.bar.entered >= 1 && stage.bar.passed === stage.bar.entered))}
                    onAddAudit={canAddAudit ? where => addAudit(where, 'CHECKPOINT', stage.checkpoint) : undefined}
                    asking={asking === `${sprint.name}/${stage.id}`}
                    onAsk={() => setAsking(`${sprint.name}/${stage.id}`)}
                    onCancel={() => setAsking(null)}
                    onOpen={onOpen} />
                ))}
              </ol>
            )}
          </section>
        );
      })}

      {snapshot.waitingForYou.length > 0 && (
        <section data-role="waiting">
          <h3>Waiting for you</h3>
          <ul>
            {snapshot.waitingForYou.map(w => {
              if (w.kind === 'signOff') {
                const inRow = `waiting/signOff/${w.sprint}/${w.phase}`;
                return (
                  <li key={`signOff/${w.sprint}/${w.phase}`} data-role="waiting-row">
                    {`Sign off the ${phaseWord(w.phase)} of ${w.sprint} `}
                    <button type="button" data-role="waiting-sign-off" onClick={() => asks.ask(inRow, signPhaseQuestion(w.sprint, w.phase))}>Sign off</button>
                    <Ask where={inRow} asks={asks} />
                  </li>
                );
              }
              if (w.kind === 'approvePlan') {
                const inRow = `waiting/approvePlan/${w.sprint}`;
                return (
                  <li key={`approvePlan/${w.sprint}`} data-role="waiting-row">
                    {`Approve the plan of ${w.sprint} `}
                    <button type="button" data-role="waiting-approve-plan" onClick={() => asks.ask(inRow, approvePlanQuestion(w.sprint))}>Approve plan</button>
                    <Ask where={inRow} asks={asks} />
                  </li>
                );
              }
              const inRow = `waiting/release/${w.sprint}/${w.stage}`;
              return (
                <li key={`release/${w.sprint}/${w.stage}`} data-role="waiting-row">
                  {`${w.sprint} ${w.stage} ready to release `}
                  {binds && binds.sprint === w.sprint && binds.stage === w.stage && (
                    <button type="button" onClick={() => setAskingRelease(inRow)}>Release…</button>
                  )}
                  {releaseQuestion(inRow)}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {snapshot.closed.length > 0 && (
        <section data-role="closed">
          <h3>Closed</h3>
          <ul>
            {snapshot.closed.map(c => (
              <li key={`${c.sprint}/${c.stage}`} data-role="closed-row">{`${c.sprint} ${c.stage}`}</li>
            ))}
          </ul>
        </section>
      )}

      {snapshot.notInTheRecordYet.count >= 1 && (
        <details data-role="not-in-record">
          <summary>{`Not in the record yet (${snapshot.notInTheRecordYet.count})`}</summary>
          {byName(snapshot.notInTheRecordYet.sprints ?? []).map(found => (
            <div key={found.name} data-role="found-sprint">
              <span>{found.name}</span>{' '}
              <span>{`${found.stageCount} stages`}</span>{' '}
              <span>{`${found.progress.passed} of ${found.progress.entered}`}</span>{' '}
              {found.unread.length > 0 && <span data-role="unread">{`Could not read: ${found.unread.join(', ')}`}</span>}{' '}
              <ul data-role="found-documents">
                {FOUND_KINDS.filter(kind => found.documents[kind] !== '').map(kind => (
                  <li key={kind} data-role="found-document" data-document={kind}>
                    {`${kind}: ${lastSegment(found.documents[kind])}`}{' '}
                    <button type="button" data-role="open-found-document" onClick={() => onOpen(found.documents[kind])}>Open</button>
                  </li>
                ))}
              </ul>
              <button type="button" data-role="import-sprint" onClick={() => asks.ask(`found/${found.name}`, { text: `Import ${found.name}?`, command: { name: 'import_sprint', arguments: { sprint: found.name } } })}>Import</button>{' '}
              <button type="button" data-role="close-found-sprint" onClick={() => asks.ask(`found/${found.name}`, closeQuestion(found.name))}>Close sprint</button>
              <Ask where={`found/${found.name}`} asks={asks} />
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

/** The page's open question, drawn in the row `where` when it was asked there, and nothing otherwise: its line, Confirm and Cancel. */
function Ask({ where, asks }: { where: string; asks: Asking }) {
  const asked = asks.asked;
  if (asked === null || asked.where !== where) { return null; }
  return (
    <div className="ask" data-role="question">
      <span data-role="question-text">{asked.text}</span>{' '}
      <button type="button" className="primary" data-role="confirm-question" onClick={asks.confirm}>Confirm</button>{' '}
      <button type="button" data-role="cancel-question" onClick={asks.cancel}>Cancel</button>
    </div>
  );
}

/** The release word's question, drawn in the row it was opened in: Confirm types the release word into the chat, Cancel sends nothing. */
function AskRelease({ binds, onConfirm, onCancel }: { binds: { sprint: string; stage: string }; onConfirm: () => void; onCancel: () => void }) {
  return (
    <span className="ask" data-role="release-question">
      {`Release ${binds.sprint} ${binds.stage}?`}{' '}
      <button type="button" className="primary" data-role="confirm-release" title={RELEASE_WORD} onClick={onConfirm}>Confirm</button>{' '}
      <button type="button" data-role="cancel-release" onClick={onCancel}>Cancel</button>
    </span>
  );
}

/** The question of an Override… on the SPEC or PLAN step: it lets the refused step through when Confirm sends it. */
function overrideQuestion(sprint: string, step: 'spec' | 'plan'): Question {
  return step === 'spec'
    ? { text: `Override the spec audit of ${sprint}? It will let the spec sign-off through.`, command: { name: 'override', arguments: { sprint, step: 'spec' } } }
    : { text: `Override the plan audit of ${sprint}? It will let the plan approval through.`, command: { name: 'override', arguments: { sprint, step: 'plan' } } };
}

/** The question of an Override… on a stage's checkpoint audit: it lets the stage close and its release through. */
function overrideStageQuestion(sprint: string, stage: string): Question {
  return {
    text: `Override the checkpoint audit of ${stage} of ${sprint}? It will let the stage close and its release through.`,
    command: { name: 'override', arguments: { sprint, step: 'checkpoint', stage } },
  };
}

function closeQuestion(name: string): Question {
  return { text: `Close ${name}?`, command: { name: 'close_sprint', arguments: { sprint: name } } };
}

/** The question of Approve plan: Confirm sends approve_plan for the sprint. */
function approvePlanQuestion(sprint: string): Question {
  return { text: `Approve the plan of ${sprint}?`, command: { name: 'approve_plan', arguments: { sprint } } };
}

/** The question of Sign off on a phase row: Confirm sends sign_off for that phase of the sprint. */
function signPhaseQuestion(sprint: string, phase: 'BRAINSTORM' | 'SPEC' | 'AUDIT' | 'SIGN_OFF' | 'DESIGN' | 'PLAN'): Question {
  return { text: `Sign off ${phase} of ${sprint}?`, command: { name: 'sign_off', arguments: { sprint, phase } } };
}

/** The question of Close plan on a plan under a stage: Confirm sends close_plan with the plan's id. */
function closePlanQuestion(name: string, id: string): Question {
  return { text: `Close plan ${name}?`, command: { name: 'close_plan', arguments: { plan: id } } };
}

/** The question of Run the marked stages, top button or row: Confirm sends run. */
function runMarkedQuestion(marked: number): Question {
  return { text: `Run the marked stages (${marked})?`, command: { name: 'run' } };
}

/** The sign-off question of an imported sprint: it lists the audits of that sprint still waiting for the sign-off. */
function signOffQuestion(sprint: Sprint): Question {
  const waiting = (sprint.audits ?? []).filter(a => a.kind === 'imported' && a.signedAt === null);
  const listed = waiting.map(a => `${lastSegment(a.file ?? '')} (round ${a.round}, ${verdictWord(a.verdict)})`);
  const text = listed.length === 0
    ? `Sign off the import of ${sprint.name}? No audit is waiting for it.`
    : `Sign off the import of ${sprint.name}? It signs: ${listed.join(', ')}.`;
  return { text, command: { name: 'sign_import', arguments: { sprint: sprint.name } } };
}

/**
 * The question of an audit added from a file, for the row that asked: the round is one more than the highest round the sprint holds of that
 * gate, and for CHECKPOINT of that checkpoint too.
 */
function addAuditQuestion(sprint: Sprint, gate: AuditGate, checkpoint: string, path: string): Question {
  const rounds = (sprint.audits ?? [])
    .filter(a => a.gate === gate && (gate !== 'CHECKPOINT' || a.checkpoint === checkpoint))
    .map(a => a.round);
  const round = 1 + (rounds.length > 0 ? Math.max(...rounds) : 0);
  const name = lastSegment(path);
  return {
    text: `Add ${name} as the audit of ${sprint.name}, round ${round}? It counts after you sign off the import.`,
    command: { name: 'add_audit_from_file', arguments: { sprint: sprint.name, gate, checkpoint, file: path, round } },
  };
}

/** One audit of a sprint: its gate, round and verdict, and where it came from. */
function AuditLine({ audit }: { audit: AuditRow }) {
  return (
    <li data-role="audit-row">
      {`${audit.gate} round ${audit.round} ${verdictWord(audit.verdict)} `}
      {audit.kind === 'imported' ? (
        <>
          <span>{`imported from ${lastSegment(audit.file ?? '')}, not run by the engine`}</span>
          {audit.signedAt === null && <span>{' imported, not yet signed'}</span>}
        </>
      ) : (
        <span>{'audited by a hire'}</span>
      )}
    </li>
  );
}

/** The phase in words as a waiting row reads it: lower case, and SIGN_OFF reads sign-off. */
function phaseWord(phase: string): string {
  return phase.toLowerCase().replace('_', '-');
}

/** The verdict word as the page shows it: SIGN_OFF reads SIGN-OFF. */
function verdictWord(verdict: string): string {
  return verdict.replace('_', '-');
}

/** A copy of the items sorted by name, numbers read as numbers (2x before 10x); ties keep their order. The snapshot is not changed. */
function byName<T extends { name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** The percent a stage bar is filled: passed over entered, rounded; 0 when nothing is entered. */
function barPercent(bar: { passed: number; entered: number }): number {
  return bar.entered > 0 ? Math.round((100 * bar.passed) / bar.entered) : 0;
}

/** The last non-empty segment of a path, split on "/" and on "\". */
function lastSegment(path: string): string {
  const parts = path.split(/[\\/]/).filter(part => part !== '');
  return parts.length > 0 ? parts[parts.length - 1] : path;
}

/** The header line by state (R1.1 D13, decision 1): the first rule that fits, in this order. */
function headerLine(snapshot: ProjectSnapshot): string {
  const push = snapshot.pushState;
  if (snapshot.plansFolder === null) { return '⚠ Plans are kept on this machine only.'; }
  const folder = lastSegment(snapshot.plansFolder);
  if (push.state === 'pushed') {
    const time = clockOf(push.at);
    return `Plans: ${folder} · saved and pushed${time === '' ? '' : ` ${time}`}`;
  }
  if (push.state === 'committed, push refused') { return `⚠ Saved, not pushed: ${cutAt60(firstLine(push.reason))}`; }
  if (push.state === 'pushing') { return `Plans: ${folder} · saved, pushing…`; }
  return '⚠ Plans are kept on this machine only.';
}

/** The viewer's local HH:MM of an ISO instant, two digits each, 24-hour; empty when absent or not a date. */
function clockOf(at: string | undefined): string {
  if (at === undefined) { return ''; }
  const when = new Date(at);
  if (Number.isNaN(when.getTime())) { return ''; }
  return `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
}

/** The first line of a reason, trimmed. */
function firstLine(reason: string): string {
  return reason.split('\n')[0].trim();
}

/** A line at most 60 characters long; a longer one is cut at 60 and ended with an ellipsis. */
function cutAt60(line: string): string {
  return line.length > 60 ? `${line.slice(0, 60)}…` : line;
}

const WARNING_STATES: readonly string[] = ['missing', 'refused', 'otherVersion', 'importedUnsigned'];
const WARNING_STYLE = { color: 'var(--jc-warn, #b58900)' };

/**
 * The audit of one row: its words (in the warning colour for the states that are not audited), what it was audited against, the file it came
 * from, and Override… when the engine says the row may be overridden. An audit with a null file draws no file button.
 */
function AuditParts({ audit, roles, onOpen, onOverride }: {
  audit: AuditState;
  roles: { audit: string; against: string; file: string };
  onOpen: (path: string) => void;
  onOverride?: () => void;
}) {
  const warning = WARNING_STATES.includes(audit.state);
  return (
    <>
      {' '}
      <span data-role={roles.audit} data-audit-state={audit.state} data-warning={warning ? 'true' : undefined} style={warning ? WARNING_STYLE : undefined}>{audit.text}</span>
      {audit.against !== '' && <>{' '}<span data-role={roles.against}>{audit.against}</span></>}
      {audit.file !== null && (
        <>{' '}<button type="button" data-role={roles.file} onClick={() => onOpen(audit.file as string)}>{lastSegment(audit.file)}</button></>
      )}
      {onOverride && audit.overridable && <>{' '}<button type="button" data-role="override" onClick={onOverride}>Override…</button></>}
    </>
  );
}

function StageRow({ stage, sprint, marked, onCommand, asks, importedDone, onAddAudit, asking, onAsk, onCancel, onOpen }: {
  stage: Stage;
  sprint: string;
  marked: number;
  onCommand: (command: PersonCommand) => void;
  /** The page's open question and how this row asks one: a question of the stage is drawn in its row, one of a plan in that plan's row. */
  asks: Asking;
  /** The stage of an imported sprint that is done: it reads imported, not seen run. */
  importedDone?: boolean;
  /** Add audit from file for this stage's checkpoint, asked in the given row; drawn only when given and the stage has a checkpoint. */
  onAddAudit?: (where: string) => void;
  asking: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onOpen: (path: string) => void;
}) {
  const args = { sprint, stage: stage.id };
  const inRow = `stage/${sprint}/${stage.id}`;
  return (
    <li data-role="stage-row" data-stage-id={stage.id}>
      <span data-role="stage-id">{stage.id}</span>{' '}
      <span data-role="stage-title">{stage.title}</span>{' '}
      {stage.checkpoint !== '' && <span data-role="checkpoint-mark" title={stage.checkpoint}>{`◆ ${stage.checkpoint}`}</span>}{' '}
      <label>
        <input type="checkbox" data-role="mark" checked={stage.mark}
          onChange={() => onCommand({ name: stage.mark ? 'unmark' : 'mark', arguments: args })} />
        mark
      </label>{' '}
      <span data-role="bar" role="progressbar" aria-valuemin={0} aria-valuemax={stage.bar.entered} aria-valuenow={stage.bar.passed}
        title={`${stage.bar.passed} of ${stage.bar.entered}`}>
        <span data-role="bar-track" style={{ display: 'inline-block', width: '6em', height: '0.6em', border: '1px solid currentColor', verticalAlign: 'middle' }}>
          <span data-role="bar-fill" style={{ display: 'block', height: '100%', background: 'currentColor', width: `${barPercent(stage.bar)}%` }} />
        </span>
      </span>{' '}
      {importedDone && <span data-role="imported-not-seen-run">imported, not seen run</span>}{' '}
      {stage.running && <span data-role="running">running</span>}{' '}
      <span data-role="release">{`release: ${stage.release.row ? 'yes' : 'no'}`}</span>
      {stage.release.reason !== '' && <span data-role="release-reason">{stage.release.reason}</span>}{' '}
      <button type="button" data-role="release-yes" onClick={() => onCommand({ name: 'release_yes', arguments: args })}>Gets a release</button>{' '}
      <button type="button" data-role="release-no" onClick={() => onCommand({ name: 'release_no', arguments: args })}>No release</button>
      <details data-role="row-menu">
        <summary>⋯</summary>
        {stage.mark && (
          <button type="button" data-role="row-run-marked" onClick={() => asks.ask(inRow, runMarkedQuestion(marked))}>{`Run the marked stages (${marked})`}</button>
        )}{' '}
        {asking ? (
          <>
            <button type="button" className="primary" data-role="confirm-remove-stage" onClick={() => { onCommand({ name: 'remove_stage', arguments: args }); onCancel(); }}>Confirm remove stage</button>{' '}
            <button type="button" data-role="cancel-remove-stage" onClick={onCancel}>Cancel</button>
          </>
        ) : (
          <button type="button" data-role="remove-stage" onClick={onAsk}>Remove stage</button>
        )}
        {onAddAudit && stage.checkpoint !== '' && (
          <>{' '}<button type="button" data-role="add-audit-from-file" onClick={() => onAddAudit(inRow)}>Add audit from file…</button></>
        )}
      </details>
      {stage.audit && (
        <AuditParts audit={stage.audit} roles={{ audit: 'stage-audit', against: 'stage-audit-against', file: 'stage-audit-file' }} onOpen={onOpen}
          onOverride={() => asks.ask(inRow, overrideStageQuestion(sprint, stage.id))} />
      )}
      <Ask where={inRow} asks={asks} />
      <ul data-role="plans">
        {stage.plans.map(p => {
          const inPlan = `plan/${sprint}/${stage.id}/${p.id}`;
          return (
            <li key={p.id} data-role="plan-row">
              {p.name}{' '}
              <button type="button" data-role="close-plan" onClick={() => asks.ask(inPlan, closePlanQuestion(p.name, p.id))}>Close plan</button>
              <Ask where={inPlan} asks={asks} />
            </li>
          );
        })}
      </ul>
    </li>
  );
}
