import { useEffect, useState } from 'react';
import type { AuditRow, AuditState, PersonCommand, ProjectSnapshot, Sprint, Stage } from './types.js';
import { RELEASE_WORD } from './releaseWord.js';
import { IMPORT_PROMPT, SET_UP_PROMPT, STARTUP_PROMPT } from './prompts.js';

const START_SPRINT_PROMPT = 'Start a new sprint: ask me for its name, then make its folder and brainstorm document with the project tool (action sprint_add).';

/** One open question: its line, and the command its Confirm sends once. Cancel sends nothing. */
interface Question {
  text: string;
  command: PersonCommand;
}

/**
 * The project page: draws the engine's snapshot and counts nothing itself, except N, the number of marked stages. A button or a mark box
 * hands its command to `onCommand`; starting work hands its text to `onPrompt`. The draw does not change on a click.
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
  // The release word's question: opened by Release…, ended by Confirm or Cancel, and by a new snapshot like `asking`.
  const [askingRelease, setAskingRelease] = useState(false);
  // The one open question of the page (one at a time): Confirm sends its command once, Cancel sends nothing; a new snapshot ends it.
  const [question, setQuestion] = useState<Question | null>(null);
  // The folder the person chose, shown until the next start reads it; a new snapshot keeps it while the plans folder is still null.
  const [chosenFolder, setChosenFolder] = useState<string | null>(null);
  useEffect(() => { setAsking(null); setAskingRelease(false); setQuestion(null); }, [snapshot]);
  const binds = snapshot.releaseWordBindsTo ?? null;
  const chooseFolder = onChoosePlansFolder;
  const chooseFile = onChooseFile;

  return (
    <div className="project-view">
      <div data-role="header">
        {`File: ${snapshot.fileState}. Push: ${snapshot.pushState.state}, ${snapshot.pushState.reason}`}
        {binds && (
          <details data-role="header-menu">
            <summary>⋯</summary>
            <button type="button" data-role="menu-release" onClick={() => setAskingRelease(true)}>Release…</button>
          </details>
        )}
        {askingRelease && binds && (
          <span data-role="release-question">
            {`Release ${binds.sprint} ${binds.stage}?`}{' '}
            <button type="button" data-role="confirm-release" onClick={() => { onPrompt(RELEASE_WORD); setAskingRelease(false); }}>Confirm</button>{' '}
            <button type="button" data-role="cancel-release" onClick={() => setAskingRelease(false)}>Cancel</button>
          </span>
        )}
        {snapshot.plansFolder === null && chooseFolder && (
          <button type="button" data-role="choose-plans-folder" onClick={() => { void chooseFolder().then(path => { if (path !== null) { setChosenFolder(path); } }); }}>Choose plans folder…</button>
        )}
        {snapshot.plansFolder === null && chosenFolder !== null && (
          <span data-role="plans-folder-chosen">{`Plans folder chosen: ${lastSegment(chosenFolder)} · used from jawata's next start`}</span>
        )}
      </div>

      {question && (
        <div data-role="question">
          <span data-role="question-text">{question.text}</span>{' '}
          <button type="button" data-role="confirm-question" onClick={() => { onCommand(question.command); setQuestion(null); }}>Confirm</button>{' '}
          <button type="button" data-role="cancel-question" onClick={() => setQuestion(null)}>Cancel</button>
        </div>
      )}

      {marked >= 1 && (
        <button type="button" data-role="run-marked" onClick={() => onCommand({ name: 'run' })}>{`Run the marked stages (${marked})`}</button>
      )}

      {empty && (
        <div data-role="empty-start">
          No sprint yet <button type="button" onClick={() => onPrompt(START_SPRINT_PROMPT)}>Start a sprint</button>{' '}
          <button type="button" data-role="import-existing" onClick={() => onPrompt(IMPORT_PROMPT)}>Import existing sprints…</button>{' '}
          <button type="button" data-role="set-up-project" onClick={() => onPrompt(SET_UP_PROMPT)}>Set up this project</button>{' '}
          <button type="button" data-role="new-startup-document" onClick={() => onPrompt(STARTUP_PROMPT)}>New start-up document</button>
        </div>
      )}

      {snapshot.sprints.map(sprint => {
        const standing = sprint.standing ?? 'open';
        const closed = standing === 'closed';
        const unread = sprint.unread ?? [];
        const audits = sprint.audits ?? [];
        // the engine's lock on the PLAN step: the reason it is refused, or null when the step is open
        const planLock = sprint.phases.find(p => p.phase === 'PLAN')?.lock || null;
        return (
          <section key={sprint.name} data-role="sprint" data-sprint={sprint.name} data-standing={standing}
            style={closed ? { opacity: 0.5 } : undefined}>
            <h2>{sprint.name}</h2>
            {!closed && (
              <button type="button" data-role="approve-plan" disabled={planLock !== null} title={planLock ?? undefined}
                onClick={() => { if (planLock === null) { onCommand({ name: 'approve_plan', arguments: { sprint: sprint.name } }); } }}>Approve plan</button>
            )}
            {!closed && (
              <button type="button" data-role="close-sprint" onClick={() => setQuestion(closeQuestion(sprint.name))}>Close sprint</button>
            )}
            {standing === 'imported' && (
              <button type="button" data-role="sign-import-sprint" onClick={() => setQuestion(signOffQuestion(sprint))}>Sign off import</button>
            )}
            {unread.length > 0 && <p data-role="unread">{`Could not read: ${unread.join(', ')}`}</p>}
            <ul data-role="phases">
              {sprint.phases.map(p => (
                <li key={p.phase} data-role="phase" data-phase={p.phase} data-state={p.state}>
                  {`${p.phase} ${p.state} ${p.document}`}
                  {!closed && p.document !== '' && (
                    <>
                      {' '}
                      <button type="button" data-role="sign-off" disabled={!!p.lock} title={p.lock || undefined}
                        onClick={() => { if (!p.lock) { onCommand({ name: 'sign_off', arguments: { sprint: sprint.name, phase: p.phase as 'BRAINSTORM' | 'SPEC' | 'AUDIT' | 'SIGN_OFF' | 'DESIGN' | 'PLAN' } }); } }}>Sign off</button>
                      {' '}
                      <button type="button" data-role="open-doc" onClick={() => onOpen(p.document)}>Open</button>
                    </>
                  )}
                  {!closed && p.phase === 'AUDIT' && chooseFile && (standing === 'imported' || standing === 'open') && (
                    <>
                      {' '}
                      <button type="button" data-role="add-audit-from-file" onClick={() => { void chooseFile('Choose the audit file').then(path => { if (path !== null) { setQuestion(addAuditQuestion(sprint, path)); } }); }}>Add audit from file…</button>
                    </>
                  )}
                  {p.audit && (
                    <AuditParts audit={p.audit} roles={{ audit: 'phase-audit', against: 'phase-audit-against', file: 'audit-file' }} onOpen={onOpen}
                      onOverride={!closed && (p.phase === 'SPEC' || p.phase === 'PLAN')
                        ? () => setQuestion(overrideQuestion(sprint.name, p.phase === 'SPEC' ? 'spec' : 'plan'))
                        : undefined} />
                  )}
                </li>
              ))}
            </ul>
            {audits.length > 0 && (
              <ul data-role="audits">
                {audits.map(a => <AuditLine key={a.id} audit={a} />)}
              </ul>
            )}
            {!closed && (
              <ol>
                {sprint.stages.map(stage => (
                  <StageRow key={stage.id} stage={stage} sprint={sprint.name} marked={marked} onCommand={onCommand}
                    asking={asking === `${sprint.name}/${stage.id}`}
                    onAsk={() => setAsking(`${sprint.name}/${stage.id}`)}
                    onCancel={() => setAsking(null)}
                    onOpen={onOpen}
                    onOverride={() => setQuestion(overrideStageQuestion(sprint.name, stage.id))} />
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
            {snapshot.waitingForYou.map(w => (
              <li key={`${w.sprint}/${w.stage}`} data-role="waiting-row">
                {`${w.sprint} ${w.stage} ready to release `}
                {binds && binds.sprint === w.sprint && binds.stage === w.stage && (
                  <button type="button" onClick={() => setAskingRelease(true)}>Release…</button>
                )}
              </li>
            ))}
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
          {(snapshot.notInTheRecordYet.sprints ?? []).map(found => (
            <div key={found.name} data-role="found-sprint">
              <span>{found.name}</span>{' '}
              <span>{`${found.stageCount} stages`}</span>{' '}
              <span>{`${found.progress.passed} of ${found.progress.entered}`}</span>{' '}
              {found.unread.length > 0 && <span data-role="unread">{`Could not read: ${found.unread.join(', ')}`}</span>}{' '}
              <button type="button" data-role="import-sprint" onClick={() => setQuestion({ text: `Import ${found.name}?`, command: { name: 'import_sprint', arguments: { sprint: found.name } } })}>Import</button>{' '}
              <button type="button" data-role="close-found-sprint" onClick={() => setQuestion(closeQuestion(found.name))}>Close sprint</button>
            </div>
          ))}
        </details>
      )}
    </div>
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

/** The sign-off question of an imported sprint: it lists the audits of that sprint still waiting for the sign-off. */
function signOffQuestion(sprint: Sprint): Question {
  const waiting = (sprint.audits ?? []).filter(a => a.kind === 'imported' && a.signedAt === null);
  const listed = waiting.map(a => `${lastSegment(a.file ?? '')} (round ${a.round}, ${verdictWord(a.verdict)})`);
  const text = listed.length === 0
    ? `Sign off the import of ${sprint.name}? No audit is waiting for it.`
    : `Sign off the import of ${sprint.name}? It signs: ${listed.join(', ')}.`;
  return { text, command: { name: 'sign_import', arguments: { sprint: sprint.name } } };
}

/** The question of an audit added from a file: the round is one more than the highest RAW_SPEC round the sprint holds. */
function addAuditQuestion(sprint: Sprint, path: string): Question {
  const rounds = (sprint.audits ?? []).filter(a => a.gate === 'RAW_SPEC').map(a => a.round);
  const round = 1 + (rounds.length > 0 ? Math.max(...rounds) : 0);
  const name = lastSegment(path);
  return {
    text: `Add ${name} as the audit of ${sprint.name}, round ${round}? It counts after you sign off the import.`,
    command: { name: 'add_audit_from_file', arguments: { sprint: sprint.name, gate: 'RAW_SPEC', checkpoint: '', file: path, round } },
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

/** The verdict word as the page shows it: SIGN_OFF reads SIGN-OFF. */
function verdictWord(verdict: string): string {
  return verdict.replace('_', '-');
}

/** The last non-empty segment of a path, split on "/" and on "\". */
function lastSegment(path: string): string {
  const parts = path.split(/[\\/]/).filter(part => part !== '');
  return parts.length > 0 ? parts[parts.length - 1] : path;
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

function StageRow({ stage, sprint, marked, onCommand, asking, onAsk, onCancel, onOpen, onOverride }: {
  stage: Stage;
  sprint: string;
  marked: number;
  onCommand: (command: PersonCommand) => void;
  asking: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onOpen: (path: string) => void;
  onOverride: () => void;
}) {
  const args = { sprint, stage: stage.id };
  return (
    <li data-role="stage-row" data-stage-id={stage.id}>
      <span data-role="stage-id">{stage.id}</span>{' '}
      <span data-role="stage-title">{stage.title}</span>{' '}
      <label>
        <input type="checkbox" data-role="mark" checked={stage.mark}
          onChange={() => onCommand({ name: stage.mark ? 'unmark' : 'mark', arguments: args })} />
        mark
      </label>{' '}
      <span data-role="bar">
        <span data-role="bar-text">{`${stage.bar.passed} of ${stage.bar.entered}`}</span>
      </span>{' '}
      {stage.running && <span data-role="running">running</span>}{' '}
      <span data-role="release">{`release: ${stage.release.row ? 'yes' : 'no'}`}</span>
      {stage.release.reason !== '' && <span data-role="release-reason">{stage.release.reason}</span>}{' '}
      <button type="button" data-role="release-yes" onClick={() => onCommand({ name: 'release_yes', arguments: args })}>Gets a release</button>{' '}
      <button type="button" data-role="release-no" onClick={() => onCommand({ name: 'release_no', arguments: args })}>No release</button>
      {stage.mark && (
        <button type="button" data-role="row-run-marked" onClick={() => onCommand({ name: 'run' })}>{`Run the marked stages (${marked})`}</button>
      )}{' '}
      {asking ? (
        <>
          <button type="button" data-role="confirm-remove-stage" onClick={() => { onCommand({ name: 'remove_stage', arguments: args }); onCancel(); }}>Confirm remove stage</button>{' '}
          <button type="button" data-role="cancel-remove-stage" onClick={onCancel}>Cancel</button>
        </>
      ) : (
        <button type="button" data-role="remove-stage" onClick={onAsk}>Remove stage</button>
      )}
      {stage.audit && (
        <AuditParts audit={stage.audit} roles={{ audit: 'stage-audit', against: 'stage-audit-against', file: 'stage-audit-file' }} onOpen={onOpen}
          onOverride={onOverride} />
      )}
      <ul data-role="plans">
        {stage.plans.map(p => (
          <li key={p.id} data-role="plan-row">
            {p.name}{' '}
            <button type="button" data-role="close-plan" onClick={() => onCommand({ name: 'close_plan', arguments: { plan: p.id } })}>Close plan</button>
          </li>
        ))}
      </ul>
    </li>
  );
}
