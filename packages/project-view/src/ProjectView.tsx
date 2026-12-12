import { useEffect, useState } from 'react';
import type { PersonCommand, ProjectSnapshot, Stage } from './types.js';
import { RELEASE_WORD } from './releaseWord.js';

const START_SPRINT_PROMPT = 'Start a new sprint: ask me for its name, then make its folder and brainstorm document with the project tool (action sprint_add).';

/**
 * The project page: draws the engine's snapshot and counts nothing itself, except N, the number of marked stages. A button or a mark box
 * hands its command to `onCommand`; starting work hands its text to `onPrompt`. The draw does not change on a click.
 */
export function ProjectView({ snapshot, onCommand, onPrompt, onOpen }: {
  snapshot: ProjectSnapshot;
  onCommand: (command: PersonCommand) => void;
  onPrompt: (text: string) => void;
  onOpen: (path: string) => void;
}) {
  const marked = snapshot.sprints.flatMap(s => s.stages).filter(s => s.mark).length;
  const empty = snapshot.sprints.length === 0;
  // The stage whose Remove stage was pressed and waits for its confirm, as `sprint/stage`; a new snapshot ends the question.
  const [asking, setAsking] = useState<string | null>(null);
  // The release word's question: opened by Release…, ended by Confirm or Cancel, and by a new snapshot like `asking`.
  const [askingRelease, setAskingRelease] = useState(false);
  useEffect(() => { setAsking(null); setAskingRelease(false); }, [snapshot]);
  const binds = snapshot.releaseWordBindsTo ?? null;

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
      </div>

      {marked >= 1 && (
        <button type="button" data-role="run-marked" onClick={() => onCommand({ name: 'run' })}>{`Run the marked stages (${marked})`}</button>
      )}

      {empty && (
        <div data-role="empty-start">
          No sprint yet <button type="button" onClick={() => onPrompt(START_SPRINT_PROMPT)}>Start a sprint</button>
        </div>
      )}

      {snapshot.sprints.map(sprint => (
        <section key={sprint.name} data-role="sprint" data-sprint={sprint.name}>
          <h2>{sprint.name}</h2>
          <button type="button" data-role="approve-plan" onClick={() => onCommand({ name: 'approve_plan', arguments: { sprint: sprint.name } })}>Approve plan</button>
          <ul data-role="phases">
            {sprint.phases.map(p => (
              <li key={p.phase} data-role="phase" data-phase={p.phase} data-state={p.state}>
                {`${p.phase} ${p.state} ${p.document}`}
                {p.document !== '' && (
                  <>
                    {' '}
                    <button type="button" data-role="sign-off" onClick={() => onCommand({ name: 'sign_off', arguments: { sprint: sprint.name, phase: p.phase as 'BRAINSTORM' | 'SPEC' | 'AUDIT' | 'SIGN_OFF' | 'DESIGN' | 'PLAN' } })}>Sign off</button>
                    {' '}
                    <button type="button" data-role="open-doc" onClick={() => onOpen(p.document)}>Open</button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <ol>
            {sprint.stages.map(stage => (
              <StageRow key={stage.id} stage={stage} sprint={sprint.name} marked={marked} onCommand={onCommand}
                asking={asking === `${sprint.name}/${stage.id}`}
                onAsk={() => setAsking(`${sprint.name}/${stage.id}`)}
                onCancel={() => setAsking(null)} />
            ))}
          </ol>
        </section>
      ))}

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
          <ul>
            {snapshot.notInTheRecordYet.plans.map(p => (
              <li key={p.id} data-role="not-in-record-plan">{p.id}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function StageRow({ stage, sprint, marked, onCommand, asking, onAsk, onCancel }: {
  stage: Stage;
  sprint: string;
  marked: number;
  onCommand: (command: PersonCommand) => void;
  asking: boolean;
  onAsk: () => void;
  onCancel: () => void;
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
