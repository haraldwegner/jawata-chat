import { useEffect, useRef, useState } from 'react';

/** The fixed words the Seen live button sends: the engine refuses blank words, and a plain click has no text field. */
const SEEN_LIVE_WORDS = 'seen live on the project page';

/** One finding of a stage: its text and state word, a Seen live button on a BUILT finding, and on an OPEN finding a text field and a Close button that sends the typed words. */
function FindingItem({ sprint, finding, onCommand }: { sprint: string; finding: Finding; onCommand: (command: PersonCommand) => void }) {
  const [words, setWords] = useState('');
  return (
    <li data-role="finding" data-finding={finding.id} data-state={finding.state}>
      {finding.text}{' '}<span data-role="finding-state">{finding.state === 'OPEN' ? 'open' : finding.state === 'BUILT' ? 'built' : 'seen live'}</span>
      {finding.state === 'BUILT' && (
        <>{' '}<button type="button" data-role="finding-seen-live" onClick={() => onCommand({ name: 'finding_seen_live', arguments: { sprint, finding: finding.id, words: SEEN_LIVE_WORDS } })}>Seen live</button></>
      )}
      {finding.state === 'OPEN' && (
        <>
          {' '}<input type="text" data-role="finding-close-words" value={words} onChange={e => setWords(e.target.value)} />
          {' '}<button type="button" data-role="finding-close" onClick={() => { const text = words.trim(); if (text !== '') { onCommand({ name: 'finding_close', arguments: { sprint, finding: finding.id, words: text } }); } }}>Close</button>
        </>
      )}
    </li>
  );
}
import type { AuditGate, AuditRow, AuditState, DocumentStepName, Finding, OrderRow, PersonCommand, PlansFolderAnswer, ProgressWhole, ProjectSnapshot, Sprint, Stage } from './types.js';

/** The five document kinds of a found sprint, in the order the page draws them. */
const FOUND_KINDS = ['raw', 'brainstorm', 'spec', 'plan', 'design'] as const;
const SIGN_OFF_WORDS = 'Signs this document off as yours. You are asked first.';
const ADD_AUDIT_WORDS = 'Takes in an audit that was written elsewhere: you choose its file, and you are asked before it is added.';
// A work entry's mouseover: one plain sentence of what happens and that you are asked first. It is never the prompt the agent is given (the engine's orderWords).
const RELEASE_SENTENCE = 'Asks main to release the stage that is ready; you are asked first.';
const IMPORT_WORDS = 'Asks main to find the sprints already in your plans folder and enter them into the project record; you are asked first.';
const STARTUP_WORDS = 'Asks main to write a start-up document with you and cut it into sprints; you are asked first.';
const PHASES_WORDS = 'Asks main to cut this sprint into phases with you, entering only the phases you agree to and placing the stages in them; you are asked first.';

/** True when a refusal of the plans-folder move waits for jawata's next start: a run exists, or an order is in work. */
function waitsForNextStart(refusal: string): boolean {
  return refusal.includes('a run exists') || refusal.includes('an order is in work');
}


/** One question: its line, and what its Confirm does once: sends its command, or runs its action. Cancel sends nothing. */
interface Question {
  text: string;
  command?: PersonCommand;
  run?: () => void;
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
const AT_EMPTY = 'empty';

/**
 * The project page: draws the engine's snapshot and counts nothing itself, except N, the number of marked stages. A button or a mark box
 * hands its command to `onCommand`. The draw does not change on a click.
 * The page has no style of its own: its look comes from the stylesheet its host puts into the page (the chat's), which reaches it by the
 * class of its root, `project-view`, and gives every button there a look; a Confirm is marked `primary`, the button that sends a decision.
 */
export function ProjectView({ snapshot, onCommand, onOpen, onChoosePlansFolder, onChooseFile, toldPlansFolder }: {
  snapshot: ProjectSnapshot;
  onCommand: (command: PersonCommand) => void;
  onOpen: (path: string) => void;
  /** The answer of a plans-folder move the host made itself (the right click); each new answer replaces the held one. */
  toldPlansFolder?: PlansFolderAnswer | null;
  onChoosePlansFolder?: () => Promise<PlansFolderAnswer | null>;
  onChooseFile?: (title: string) => Promise<string | null>;
}) {
  const marked = snapshot.sprints.flatMap(s => s.stages).filter(s => s.mark).length;
  const empty = snapshot.sprints.length === 0;
  // The answer of the last plans-folder move (the chooser's, or the host's through `toldPlansFolder`): its refusal is said, whether or not a
  // folder is already named, until a snapshot names the folder the answer chose.
  const [chosenFolder, setChosenFolder] = useState<PlansFolderAnswer | null>(null);
  const [seenTold, setSeenTold] = useState<PlansFolderAnswer | null>(toldPlansFolder ?? null);
  if ((toldPlansFolder ?? null) !== seenTold) { setSeenTold(toldPlansFolder ?? null); setChosenFolder(toldPlansFolder ?? null); }
  if (chosenFolder !== null && snapshot.plansFolder !== null && samePlace(snapshot.plansFolder, chosenFolder.path)) { setChosenFolder(null); }
  // The stage whose Remove stage was pressed and waits for its confirm, as `sprint/stage`; a new snapshot ends the question.
  const [asking, setAsking] = useState<string | null>(null);
  // The one open question of the page (one at a time) and its row: Confirm sends its command once, Cancel sends nothing; a new snapshot ends it.
  const [question, setQuestion] = useState<Asked | null>(null);
  // the folds: the keys of the rows folded; held here, not in the snapshot, so a new snapshot keeps them
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const toggleFold = (key: string) => setFolded(prev => { const next = new Set(prev); if (next.has(key)) { next.delete(key); } else { next.add(key); } return next; });
  // the sprints whose documents are open: a sprint's documents start folded, so the set holds the ones the person opened
  const [openDocs, setOpenDocs] = useState<Set<string>>(() => new Set());
  const toggleDocs = (key: string) => setOpenDocs(prev => { const next = new Set(prev); if (next.has(key)) { next.delete(key); } else { next.add(key); } return next; });
  // A new snapshot ends every open question, and it ends them while it is drawn. An effect that ran after the draw ended them too late:
  // it also ended a question the person opened between the draw and the effect, so a click straight after a draw seemed to do nothing.
  const [drawn, setDrawn] = useState(snapshot);
  if (drawn !== snapshot) {
    setDrawn(snapshot);
    setAsking(null);
    setQuestion(null);
  }
  const binds = snapshot.releaseWordBindsTo ?? null;
  // The orders the page draws: those waiting and those in work, in the engine's order.
  const orderRows = snapshot.orders.filter(o => o.state === 'WAITING' || o.state === 'OPEN');
  const chooseFolder = onChoosePlansFolder;
  const chooseFile = onChooseFile;
  const asks: Asking = {
    asked: question,
    ask: (where, asked) => setQuestion({ ...asked, where }),
    confirm: () => {
      if (question !== null) {
        if (question.run) { question.run(); } else if (question.command) { onCommand(question.command); }
        setQuestion(null);
      }
    },
    cancel: () => setQuestion(null),
  };
  const importQuestion: Question = { text: 'Import the existing sprints of this project?', command: { name: 'give_order', arguments: { kind: 'IMPORT', subject: snapshot.plansFolder ?? '' } } };

  return (
    <div className="project-view" style={{ height: '100vh', overflowY: 'auto', boxSizing: 'border-box' }}>
      <div data-role="header">
        <span data-role="header-line">{headerLine(snapshot)}</span>
        {snapshot.fileNote === 'unreadable' && <span data-role="header-sentence">{snapshot.fileState}</span>}
        {snapshot.fileNote === 'unreadable' && snapshot.plansFolder !== null && (
          <button type="button" data-role="header-button" title="Opens the record file so you can read what is wrong." onClick={() => onOpen(`${snapshot.plansFolder!.replace(/[\\/]+$/, '')}/project-control.json`)}>Open the file</button>
        )}
        {snapshot.fileNote !== 'unreadable' && snapshot.plansFolder !== null && snapshot.pushState.retry === true && (
          <button type="button" data-role="header-button" title="Pushes the saved record again. It changes nothing else." onClick={() => onCommand({ name: 'retry_push' })}>Try again</button>
        )}
        <Ask where={IN_HEADER} asks={asks} />
        {snapshot.plansFolder === null && chooseFolder && (
          <button type="button" data-role="choose-plans-folder" title="Names the folder where your plans are kept; your record of sprints moves there." onClick={() => asks.ask(IN_HEADER, choosePlansQuestion(chooseFolder, setChosenFolder))}>Choose plans folder…</button>
        )}
        {chosenFolder?.refusal && waitsForNextStart(chosenFolder.refusal) && (
          <span data-role="plans-folder-chosen" title={chosenFolder.refusal}>{`Plans folder chosen: ${lastSegment(chosenFolder.path)} · used from jawata's next start`}</span>
        )}
        {chosenFolder?.refusal && !waitsForNextStart(chosenFolder.refusal) && (
          <span data-role="plans-folder-refused" title={chosenFolder.refusal}>{`Plans folder not changed: ${chosenFolder.refusal}`}</span>
        )}
      </div>

      {marked >= 1 && (
        <div data-role="top-run">
          <button type="button" data-role="run-marked" onClick={() => asks.ask(AT_TOP, runMarkedQuestion(marked))}>{`Run the marked stages (${marked})`}</button>
          <Ask where={AT_TOP} asks={asks} />
        </div>
      )}

      {snapshot.waitingForYou.length > 0 && (
        <section data-role="waiting">
          <h3>Waiting for you</h3>
          <ul>
            {snapshot.waitingForYou.map(w => {
              if (w.kind === 'signOff') {
                const inRow = `waiting/signOff/${w.sprint}/${w.documentStep}`;
                return (
                  <li key={`signOff/${w.sprint}/${w.documentStep}`} data-role="waiting-row">
                    {`Sign off the ${phaseWord(w.documentStep)} of ${w.sprint} `}
                    <button type="button" data-role="waiting-sign-off" title={SIGN_OFF_WORDS} onClick={() => asks.ask(inRow, signPhaseQuestion(w.sprint, w.documentStep))}>Sign off</button>
                    <Ask where={inRow} asks={asks} />
                  </li>
                );
              }
              if (w.kind === 'approvePlan') {
                const rowId = w.phase === undefined ? `approvePlan/${w.sprint}` : `approvePlan/${w.sprint}/${w.phase}`;
                const inRow = `waiting/${rowId}`;
                const rowWords = w.phase === undefined ? `Approve the plan of ${w.sprint} ` : `Approve the plan of phase ${w.phase} of ${w.sprint} `;
                const rowTitle = w.phase === undefined ? 'Approves this plan as yours. You are asked first.' : w.reason;
                return (
                  <li key={rowId} data-role="waiting-row">
                    {rowWords}
                    <button type="button" data-role="waiting-approve-plan" title={rowTitle} onClick={() => asks.ask(inRow, approvePlanQuestion(w.sprint, w.phase))}>Approve plan</button>
                    <Ask where={inRow} asks={asks} />
                  </li>
                );
              }
              if (w.kind === 'seeLive') {
                return (
                  <li key={`seeLive/${w.sprint}/${w.stage}/${w.finding}`} data-role="waiting-row" data-kind="seeLive" data-finding={w.finding}>
                    {`See live: ${w.text} (${w.sprint} ${w.stage})`}
                    <button type="button" data-role="finding-seen-live" onClick={() => onCommand({ name: 'finding_seen_live', arguments: { sprint: w.sprint, finding: w.finding, words: SEEN_LIVE_WORDS } })}>Seen live</button>
                  </li>
                );
              }
              if (w.kind === 'showstopper') {
                const inRow = `waiting/showstopper/${w.sprint}/${w.id}`;
                const at = w.stage !== null ? w.stage : (w.documentStep !== null ? phaseWord(w.documentStep) : '');
                return (
                  <li key={`showstopper/${w.sprint}/${w.id}`} data-role="waiting-row" data-kind="showstopper" data-showstopper={w.id} data-no-error={w.noErrorFound ? 'true' : undefined}>
                    <div data-role="showstopper-lead">{`Stopped: ${at !== '' ? `${w.sprint} ${at}` : w.sprint} after ${w.rounds === 1 ? '1 audit round' : `${w.rounds} audit rounds`}`}</div>
                    <div data-role="showstopper-requirement">{`Needs: ${w.requirement}`}</div>
                    {w.watch !== '' && <div data-role="showstopper-watch">{`Architect: ${w.watch}`}</div>}
                    <div data-role="showstopper-said">{w.said}</div>
                    {w.choices.map(c => (
                      <button key={c.index} type="button" data-role="showstopper-choice" data-choice-index={String(c.index)} title={c.means}
                        onClick={() => asks.ask(inRow, decideQuestion(w.sprint, w.id, c.index, c.label, c.means))}>{c.label}</button>
                    ))}
                    <Ask where={inRow} asks={asks} />
                  </li>
                );
              }
              const inRow = `waiting/release/${w.sprint}/${w.stage}`;
              return (
                <li key={`release/${w.sprint}/${w.stage}`} data-role="waiting-row">
                  {`${w.sprint} ${w.stage} ready to release `}
                  {binds && binds.sprint === w.sprint && binds.stage === w.stage && (
                    <button type="button" title={RELEASE_SENTENCE} onClick={() => asks.ask(inRow, releaseQuestion(binds))}>Release…</button>
                  )}
                  <Ask where={inRow} asks={asks} />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {orderRows.length > 0 && (
        <section data-role="orders">
          <h3>Orders</h3>
          <ul>
            {orderRows.map(o => (
              <li key={o.id} data-role="order-row" data-order={o.id} data-state={o.state}>
                {`${ORDER_KIND_WORDS[o.kind]} ${o.state === 'OPEN' ? 'in work' : (o.waits !== '' ? o.waits : 'waiting')} `}
                {o.withdrawable && (
                  <button type="button" data-role="withdraw-order" title="Withdraw this order. Main never gets it." aria-label={`Withdraw ${ORDER_KIND_WORDS[o.kind]}`}
                    onClick={e => { if (e.detail <= 1) { onCommand({ name: 'withdraw_order', arguments: { order: o.id } }); } }}>×</button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {empty && (
        <div data-role="empty-start">
          No sprints yet.
          <p data-role="empty-hint">Right-click a brainstorm document and choose Start a sprint</p>
          <button type="button" data-role="import-existing" title={IMPORT_WORDS} onClick={() => asks.ask(AT_EMPTY, importQuestion)}>Import existing sprints…</button>{' '}
          <button type="button" data-role="new-startup-document" title={STARTUP_WORDS}
            onClick={() => asks.ask(AT_EMPTY, { text: 'Write a new start-up document?', command: { name: 'give_order', arguments: { kind: 'STARTUP_DOCUMENT', subject: '' } } })}>New start-up document</button>
          <Ask where={AT_EMPTY} asks={asks} />
        </div>
      )}

      {byName(snapshot.sprints).map(sprint => {
        const standing = sprint.standing ?? 'open';
        const closed = standing === 'closed';
        const unread = sprint.unread ?? [];
        const audits = sprint.audits ?? [];
        // the add-audit button of a row: it chooses the file, then asks the question with that row's gate and checkpoint
        const canAddAudit = !closed && chooseFile !== undefined && (standing === 'imported' || standing === 'open');
        // the row an audit is added in is the row its button is in: the question comes back there once the file is chosen
        const addAudit = (where: string, gate: AuditGate, checkpoint: string) => {
          if (chooseFile) { void chooseFile('Choose the audit file').then(path => { if (path !== null) { asks.ask(where, addAuditQuestion(sprint, gate, checkpoint, path)); } }); }
        };
        const inHead = `sprint/${sprint.name}`;
        // the documents of this sprint: folded until the person opens them, and shown while the open question belongs to one of its rows
        const docsKey = `documents/${sprint.name}`;
        const docsShown = openDocs.has(docsKey) || (asks.asked?.where ?? '').startsWith(`phase/${sprint.name}/`);
        // the folds of this sprint: the sprint, its phases and its stages; the stages no phase of the sprint names sit under the sprint
        const sprintKey = `fold/${sprint.name}`;
        const sprintFolded = folded.has(sprintKey);
        const hasShape = sprint.stages.length > 0 || sprint.phases.length > 0 || sprint.deliverables.length > 0;
        const stagesSorted = [...sprint.stages].sort((a, b) => a.order - b.order);
        const phaseNames = sprint.phases.map(p => p.name);
        const looseStages = stagesSorted.filter(s => !phaseNames.includes(s.phase));
        const stageRow = (stage: Stage) => (
          <StageRow key={stage.id} stage={stage} sprint={sprint.name} onCommand={onCommand} asks={asks}
            importedDone={standing === 'imported' && (snapshot.closed.some(c => c.sprint === sprint.name && c.stage === stage.id) || (stage.bar.entered >= 1 && stage.bar.passed === stage.bar.entered))}
            onAddAudit={canAddAudit ? where => addAudit(where, 'CHECKPOINT', stage.checkpoint) : undefined}
            asking={asking === `${sprint.name}/${stage.id}`}
            onAsk={() => setAsking(`${sprint.name}/${stage.id}`)}
            onCancel={() => setAsking(null)} />
        );
        return (
          <section key={sprint.name} data-role="sprint" data-sprint={sprint.name} data-standing={standing}
            style={closed ? { opacity: 0.5 } : undefined}>
            <div data-role="sprint-head">
              <h2>{sprint.name}</h2>
              {!closed && chooseFile !== undefined && (
                <button type="button" data-role="finding-read-in" onClick={() => {
                  void chooseFile('Choose the ledger file').then(ledger => {
                    if (ledger === null) { return; }
                    void chooseFile('Choose the stages file').then(stages => {
                      if (stages === null) { return; }
                      onCommand({ name: 'finding_read_in', arguments: { sprint: sprint.name, ledger, stages } });
                    });
                  });
                }}>Read in findings</button>
              )}
              {sprint.whole && (
                <span data-role="sprint-whole">
                  <ProgressBar counts={sprint.whole} />
                  {sprint.whole.percent !== null && <span data-role="progress-percent">{`${sprint.whole.percent}%`}</span>}
                </span>
              )}
              {hasShape && (
                <button type="button" data-role="fold-sprint" aria-expanded={!sprintFolded} onClick={() => toggleFold(sprintKey)}>{sprintFolded ? '▸' : '▾'}</button>
              )}
              {!closed && sprint.stages.length > 0 && (
                <MarkBox role="mark-sprint" stages={sprint.stages} sprint={sprint.name} onCommand={onCommand} />
              )}
              {standing === 'imported' && (
                <button type="button" data-role="sign-import-sprint" title="Signs the imported audits of this sprint as yours, so that they count. You are asked first." onClick={() => asks.ask(inHead, signOffQuestion(sprint))}>Sign off import</button>
              )}
              {(standing === 'open' || standing === 'imported') && (
                <details data-role="sprint-menu">
                  <summary>⋯</summary>
                  <button type="button" data-role="close-sprint" title="Closes this sprint: it is greyed out and takes no more work. You are asked first."
                    onClick={() => asks.ask(inHead, closeQuestion(sprint.name))}>Close sprint</button>
                  {standing === 'open' && (
                    <button type="button" data-role="menu-cut-phases" title={PHASES_WORDS}
                      onClick={() => asks.ask(inHead, { text: `Cut sprint ${sprint.name} into phases?`, command: { name: 'give_order', arguments: { kind: 'PHASES', subject: sprint.name } } })}>Cut this sprint into phases…</button>
                  )}
                </details>
              )}
              <Ask where={inHead} asks={asks} />
            </div>
            {!sprintFolded && sprint.progress !== undefined && sprint.progress.length > 0 && (
              <ul data-role="progress">
                {sprint.progress.map((row, i) => (
                  <li key={`${row.row}/${row.name}/${i}`} data-role="progress-row" data-row={row.row} data-name={row.name}>
                    <span data-role="progress-name">{row.name}</span>{' '}
                    <ProgressBar counts={row} />
                    {row.percent !== null && <>{' '}<span data-role="progress-percent">{`${row.percent}%`}</span></>}
                  </li>
                ))}
              </ul>
            )}
            {unread.length > 0 && <p data-role="unread">{`Could not read: ${unread.join(', ')}`}</p>}
            <button type="button" data-role="fold-documents" aria-expanded={docsShown} onClick={() => toggleDocs(docsKey)}>
              {`${docsShown ? '▾' : '▸'} Documents (${sprint.documentSteps.length})`}
            </button>
            {(() => {
              const unaudited = sprint.documentSteps.filter(p => p.audit && WARNING_STATES.includes(p.audit.state)).length;
              return unaudited > 0 ? <span data-role="documents-unaudited" style={WARNING_STYLE} title="Audits that are missing, refused, of an older version, or imported and not yet signed. Open the documents to see which.">{`${unaudited} without an accepted audit`}</span> : null;
            })()}
            <ul data-role="phases" hidden={!docsShown}>
              {sprint.documentSteps.map(p => {
                const inPhase = `phase/${sprint.name}/${p.documentStep}`;
                return (
                <li key={p.documentStep} data-role="phase" data-phase={p.documentStep} data-state={p.state}>
                  {`${phaseWord(p.documentStep)} · ${stateWord(p.state)}${p.document !== '' ? ` · ${lastSegment(p.document)}` : ''}`}
                  {p.documentMissing === true && (
                    <>
                      {' '}
                      <span data-role="document-missing" style={WARNING_STYLE}>document missing</span>
                    </>
                  )}
                  {!closed && p.document !== '' && (
                    <>
                      {snapshot.waitingForYou.some(w => w.kind === 'signOff' && w.sprint === sprint.name && w.documentStep === p.documentStep) && (
                        <>
                          {' '}
                          <button type="button" data-role="sign-off" disabled={!!p.lock} title={p.lock || SIGN_OFF_WORDS}
                            onClick={() => { if (!p.lock) { asks.ask(inPhase, signPhaseQuestion(sprint.name, p.documentStep)); } }}>Sign off</button>
                        </>
                      )}
                      {' '}
                      <button type="button" data-role="open-doc" onClick={() => onOpen(p.document)}>Open</button>
                    </>
                  )}
                  {canAddAudit && (p.documentStep === 'SPEC' || p.documentStep === 'PLAN') && (
                    <>
                      {' '}
                      <button type="button" data-role="add-audit-from-file" title={ADD_AUDIT_WORDS} onClick={() => addAudit(inPhase, p.documentStep === 'SPEC' ? 'RAW_SPEC' : 'SPEC_PLAN', '')}>Add audit from file…</button>
                    </>
                  )}
                  {p.audit && (
                    <AuditParts audit={p.audit} roles={{ audit: 'phase-audit', against: 'phase-audit-against', file: 'audit-file' }} onOpen={onOpen} />
                  )}
                  <Ask where={inPhase} asks={asks} />
                </li>
                );
              })}
            </ul>
            {audits.length > 0 && (
              <ul data-role="audits" hidden={!docsShown}>
                {audits.map(a => <AuditLine key={a.id} audit={a} />)}
              </ul>
            )}
            {!closed && !sprintFolded && sprint.phases.map(phase => {
              const phaseStages = stagesSorted.filter(s => s.phase === phase.name);
              const phaseKey = `fold/${sprint.name}/${phase.name}`;
              const phaseFolded = folded.has(phaseKey);
              return (
                <div key={phase.name} data-role="his-phase" data-his-phase={phase.name}>
                  <button type="button" data-role="fold-phase" aria-expanded={!phaseFolded} onClick={() => toggleFold(phaseKey)}>{phaseFolded ? '▸' : '▾'}</button>{' '}
                  <span>{phase.name}</span>{' '}
                  {phaseStages.length > 0 && (
                    <MarkBox role="mark-phase" stages={phaseStages} sprint={sprint.name} phase={phase.name} onCommand={onCommand} />
                  )}
                  {!phaseFolded && phaseStages.length > 0 && <ol>{phaseStages.map(stageRow)}</ol>}
                </div>
              );
            })}
            {!closed && !sprintFolded && looseStages.length > 0 && <ol>{looseStages.map(stageRow)}</ol>}
            {!sprintFolded && sprint.stages.length === 0 && sprint.deliverables.length > 0 && (
              <ul data-role="deliverables">{sprint.deliverables.map(d => <li key={d}>{d}</li>)}</ul>
            )}
          </section>
        );
      })}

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
              <span>{`${found.progress.passed} of ${found.progress.entered} steps`}</span>{' '}
              {found.unread.length > 0 && <span data-role="unread">{`Could not read: ${found.unread.join(', ')}`}</span>}{' '}
              {found.phases.length > 0 && (
                <ul data-role="found-phases">
                  {found.phases.map((p, i) => (
                    <li key={`${i}-${p.name}`} data-role="found-phase">{p.plan !== '' ? `${p.name} · ${lastSegment(p.plan)}` : p.name}</li>
                  ))}
                </ul>
              )}
              {found.unplaced.length > 0 && (
                <>
                  <ul data-role="found-unplaced">
                    {found.unplaced.map((heading, i) => (
                      <li key={`${i}-${heading}`} data-role="found-unplaced-item">{heading}</li>
                    ))}
                  </ul>
                  <p data-role="found-unplaced-note">Where these headings go is a guess for you to settle.</p>
                </>
              )}
              <ul data-role="found-documents">
                {FOUND_KINDS.filter(kind => found.documents[kind] !== '').map(kind => (
                  <li key={kind} data-role="found-document" data-document={kind}>
                    {`${kind === 'raw' ? 'raw spec' : kind}: ${lastSegment(found.documents[kind])}`}{' '}
                    <button type="button" data-role="open-found-document" onClick={() => onOpen(found.documents[kind])}>Open</button>
                  </li>
                ))}
              </ul>
              <button type="button" data-role="import-sprint" title="Brings this sprint into the record from its files. You are asked first." onClick={() => asks.ask(`found/${found.name}`, { text: `Import ${found.name}?`, command: { name: 'import_sprint', arguments: { sprint: found.name } } })}>Import</button>{' '}
              <button type="button" data-role="close-found-sprint" title="Closes this sprint without bringing it into the record. You are asked first." onClick={() => asks.ask(`found/${found.name}`, closeQuestion(found.name))}>Close sprint</button>
              <Ask where={`found/${found.name}`} asks={asks} />
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

/** The question of one choice of a showstopper: its label and what it means as the engine sent them; Confirm sends decide with the choice's index as sent. */
function decideQuestion(sprint: string, showstopper: string, choice: number, label: string, means: string): Question {
  return {
    text: `${label}? ${means}`,
    command: { name: 'decide', arguments: { sprint, showstopper, choice } },
  };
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

/**
 * The question of Choose plans folder…: Confirm calls the chooser once and sends no command (the host names the folder); a non-null answer is
 * kept for the page to say, and a null answer keeps nothing.
 */
function choosePlansQuestion(chooser: () => Promise<PlansFolderAnswer | null>, keep: (answer: PlansFolderAnswer) => void): Question {
  return {
    text: 'Choose a plans folder? Your record of sprints moves to the folder you choose.',
    run: () => { void chooser().then(answer => { if (answer !== null) { keep(answer); } }); },
  };
}

/** The question of Release…: Confirm sends give_order RELEASE for the stage the release word binds to. */
function releaseQuestion(binds: { sprint: string; stage: string }): Question {
  return { text: `Release ${binds.sprint} ${binds.stage}?`, command: { name: 'give_order', arguments: { kind: 'RELEASE', subject: binds.stage } } };
}

function closeQuestion(name: string): Question {
  return { text: `Close ${name}?`, command: { name: 'close_sprint', arguments: { sprint: name } } };
}

/** The question of Approve plan: Confirm sends approve_plan for the sprint, or for one phase of it when a phase is named. */
function approvePlanQuestion(sprint: string, phase?: string): Question {
  if (phase === undefined) {
    return { text: `Approve the plan of ${sprint}?`, command: { name: 'approve_plan', arguments: { sprint } } };
  }
  return { text: `Approve the plan of phase ${phase} of ${sprint}?`, command: { name: 'approve_plan', arguments: { sprint, phase } } };
}

/** The question of Sign off on a document step: Confirm sends sign_off for that document step of the sprint. */
function signPhaseQuestion(sprint: string, documentStep: DocumentStepName): Question {
  return { text: `Sign off the ${phaseWord(documentStep)} of ${sprint}?`, command: { name: 'sign_off', arguments: { sprint, documentStep } } };
}

/** The question of Close plan on a plan under a stage: Confirm sends close_plan with the plan's id. */
function closePlanQuestion(name: string, id: string): Question {
  return { text: `Close plan ${name}?`, command: { name: 'close_plan', arguments: { plan: id } } };
}

/** The question of the top button Run the marked stages: Confirm sends run. */
function runMarkedQuestion(marked: number): Question {
  return { text: `Run the marked stages (${marked})?`, command: { name: 'run' } };
}

/** The sign-off question of an imported sprint: it lists the audits of that sprint still waiting for the sign-off. */
function signOffQuestion(sprint: Sprint): Question {
  const waiting = (sprint.audits ?? []).filter(a => a.awaitsSignature);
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
      {`${gateWord(audit.gate)} round ${audit.round} ${verdictWord(audit.verdict)}`}
      {audit.kind === 'imported' && (
        <>
          <span>{`, imported from ${lastSegment(audit.file ?? '')}, not run by the engine`}</span>
          {audit.awaitsSignature && <span>{', not yet signed'}</span>}
        </>
      )}
    </li>
  );
}

/** The phase in words as a waiting row reads it: lower case, and SIGN_OFF reads sign-off. */
function phaseWord(phase: string): string {
  return phase.toLowerCase().replace('_', '-');
}

/** The state in words: lower case, each underscore read as a space (NOT_STARTED reads not started). */
function stateWord(state: string): string {
  return state.toLowerCase().replace(/_/g, ' ');
}

/** The audit gate in words: the spec's audit, the plan's audit, the checkpoint's audit; other gates read lower case. */
function gateWord(gate: string): string {
  const words: Record<string, string> = { RAW_SPEC: "the spec's audit", SPEC_PLAN: "the plan's audit", CHECKPOINT: "the checkpoint's audit" };
  return words[gate] ?? stateWord(gate);
}

/** The verdict in words: SIGN_OFF reads signed off, REFUSE reads refused, any other is lower case with underscores read as spaces. */
function verdictWord(verdict: string): string {
  if (verdict === 'SIGN_OFF') { return 'signed off'; }
  if (verdict === 'REFUSE') { return 'refused'; }
  return stateWord(verdict);
}

/** A copy of the items sorted by name, numbers read as numbers (2x before 10x); ties keep their order. The snapshot is not changed. */
function byName<T extends { name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** The percent a stage bar is filled: passed over entered, rounded; 0 when nothing is entered. */
function barPercent(bar: { passed: number; entered: number }): number {
  return bar.entered > 0 ? Math.round((100 * bar.passed) / bar.entered) : 0;
}

/** The drawn bar of a progress row or of a sprint's whole (PM12): its width is the engine's percent as it is (0 when null), its title the engine's sentence. */
function ProgressBar({ counts }: { counts: ProgressWhole }) {
  return (
    <span data-role="progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={counts.total} aria-valuenow={counts.passed} title={counts.said}>
      <span data-role="progress-track" style={{ display: 'inline-block', width: '6em', height: '0.6em', border: '1px solid currentColor', verticalAlign: 'middle' }}>
        <span data-role="progress-fill" style={{ display: 'block', height: '100%', background: 'currentColor', width: `${counts.percent ?? 0}%` }} />
      </span>
    </span>
  );
}

/** The name of each kind of order as the page names its entry. */
const ORDER_KIND_WORDS: Record<OrderRow['kind'], string> = {
  IMPORT: 'Import existing sprints',
  STARTUP_DOCUMENT: 'New start-up document',
  RELEASE: 'Release',
  PHASES: 'Cut a sprint into phases',
  DECISION: 'Carry out your decision',
  REFRESH: 'Refresh the project status',
};

/** The last non-empty segment of a path, split on "/" and on "\". */
function lastSegment(path: string): string {
  const parts = path.split(/[\\/]/).filter(part => part !== '');
  return parts.length > 0 ? parts[parts.length - 1] : path;
}

/** True when two folder paths read the same, with either slash and no trailing slash (the engine's own answer is the snapshot's). */
function samePlace(a: string, b: string): boolean {
  const plain = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '');
  return plain(a) === plain(b);
}

/**
 * The header line, chosen only by the engine's words: fileNote, the plans folder and the push state, in this order: unreadable, no plans
 * folder, push refused; every other state draws an empty line.
 */
function headerLine(snapshot: ProjectSnapshot): string {
  if (snapshot.fileNote === 'unreadable') { return '⚠ The record file was changed outside jawata and cannot be read'; }
  if (snapshot.plansFolder === null) { return '⚠ No plans folder yet'; }
  if (snapshot.pushState.state === 'committed, push refused') { return `⚠ Saved, not pushed: ${cutAt60(firstLine(snapshot.pushState.reason))}`; }
  return '';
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
 * from. An audit with a null file draws no file button.
 */
function AuditParts({ audit, roles, onOpen }: {
  audit: AuditState;
  roles: { audit: string; against: string; file: string };
  onOpen: (path: string) => void;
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
    </>
  );
}

/** A box over a set of stages: checked when every one is marked, indeterminate when some are; a click sends one command and draws nothing new. */
function MarkBox({ role, stages, sprint, phase, onCommand }: {
  role: string;
  stages: Stage[];
  sprint: string;
  phase?: string;
  onCommand: (command: PersonCommand) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const checked = stages.every(s => s.mark);
  const indeterminate = !checked && stages.some(s => s.mark);
  useEffect(() => { if (ref.current) { ref.current.indeterminate = indeterminate; } });
  const args = phase === undefined ? { sprint } : { sprint, phase };
  return (
    <input ref={ref} type="checkbox" data-role={role} checked={checked}
      title={`Marks every stage of this ${phase === undefined ? 'sprint' : 'phase'}, or takes the marks off. Marked stages are worked, in order, when you press Run.`}
      onChange={() => onCommand({ name: checked ? 'unmark' : 'mark', arguments: args })} />
  );
}

function StageRow({ stage, sprint, onCommand, asks, importedDone, onAddAudit, asking, onAsk, onCancel }: {
  stage: Stage;
  sprint: string;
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
}) {
  const args = { sprint, stage: stage.id };
  const inRow = `stage/${sprint}/${stage.id}`;
  // the row menu's open state: a right-click opens the row's own menu, the summary toggles it, and the element follows through onToggle
  const [menuOpen, setMenuOpen] = useState(false);
  // the release entry's mouseover: the engine's reason for the release, then what the release entry means
  const releaseTitle = [stage.release.reason, 'Whether this stage ends in a release of its own. A run stops before every release.'].filter(part => part !== '').join(' ');
  return (
    <li data-role="stage-row" data-stage-id={stage.id} onContextMenu={(event) => {
      // a right-click in an input, textarea or select keeps the browser's own behaviour
      if ((event.target as Element).closest('input, textarea, select')) return;
      event.preventDefault();
      setMenuOpen(true);
    }}>
      <span data-role="stage-id">{stage.id}</span>{' '}
      <span data-role="stage-title">{stage.title}</span>{' '}
      {typeof stage.noPlan === 'string' && stage.noPlan !== '' && <><span data-role="no-plan">{stage.noPlan}</span>{' '}</>}
      {stage.checkpoint !== '' && <span data-role="checkpoint-mark" title={`Ends in checkpoint ${stage.checkpoint}: audited before its release.`}>{`◆ ${stage.checkpoint}`}</span>}
      {stage.checkpoint !== '' && stage.audit && WARNING_STATES.includes(stage.audit.state) && <span data-role="checkpoint-audit" data-audit-state={stage.audit.state} data-warning="true" style={WARNING_STYLE}>{stage.audit.text}</span>}{' '}
      <label title="Marked stages are worked, in order, when you press Run. The work stops at every step that is yours.">
        <input type="checkbox" data-role="mark" checked={stage.mark}
          onChange={() => onCommand({ name: stage.mark ? 'unmark' : 'mark', arguments: args })} />
        mark
      </label>{' '}
      <span data-role="bar" role="progressbar" aria-valuemin={0} aria-valuemax={stage.bar.entered} aria-valuenow={stage.bar.passed}
        title={`${stage.bar.passed} of ${stage.bar.entered} checks passed`}>
        <span data-role="bar-track" style={{ display: 'inline-block', width: '6em', height: '0.6em', border: '1px solid currentColor', verticalAlign: 'middle' }}>
          <span data-role="bar-fill" style={{ display: 'block', height: '100%', background: 'currentColor', width: `${barPercent(stage.bar)}%` }} />
        </span>
      </span>{' '}
      {importedDone && <span data-role="imported-not-seen-run" title="Read from the plan's files at import. jawata did not see these checks run.">imported, not seen run</span>}{' '}
      {stage.running && <span data-role="running" title="An agent is working on this stage now.">running</span>}{' '}
      {stage.release.row && <span data-role="release-mark" title="Ends in a release of its own.">⚑</span>}{' '}
      <details data-role="row-menu" open={menuOpen} onToggle={(event) => setMenuOpen(event.currentTarget.open)}>
        <summary>⋯</summary>
        {stage.release.row ? (
          <button type="button" data-role="release-no" title={releaseTitle} onClick={() => onCommand({ name: 'release_no', arguments: args })}>No release</button>
        ) : (
          <button type="button" data-role="release-yes" title={releaseTitle} onClick={() => onCommand({ name: 'release_yes', arguments: args })}>Gets a release</button>
        )}{' '}
        {onAddAudit && stage.checkpoint !== '' && (
          <><button type="button" data-role="add-audit-from-file" title={ADD_AUDIT_WORDS} onClick={() => onAddAudit(inRow)}>Add audit from file…</button>{' '}</>
        )}
        {asking ? (
          <>
            <button type="button" className="primary" data-role="confirm-remove-stage" onClick={() => { onCommand({ name: 'remove_stage', arguments: args }); onCancel(); }}>Confirm remove stage</button>{' '}
            <button type="button" data-role="cancel-remove-stage" onClick={onCancel}>Cancel</button>
          </>
        ) : (
          <button type="button" data-role="remove-stage" onClick={onAsk}>Remove stage</button>
        )}
        {stage.plans.map(p => (
          <button key={p.id} type="button" data-role="close-plan" onClick={() => asks.ask(`plan/${sprint}/${stage.id}/${p.id}`, closePlanQuestion(p.name, p.id))}>{`Close plan ${p.name}`}</button>
        ))}
      </details>
      {stage.findings && stage.findings.length > 0 && (
        <>
          {' '}
          {stage.findingsBar && (
            <span data-role="findings-bar" title={`${stage.findingsBar.done} of ${stage.findingsBar.homed} findings seen live`}>{`findings ${stage.findingsBar.done} of ${stage.findingsBar.homed}`}</span>
          )}
          <ul data-role="stage-findings">
            {stage.findings.map(f => (
              <FindingItem key={f.id} sprint={sprint} finding={f} onCommand={onCommand} />
            ))}
          </ul>
        </>
      )}
      <Ask where={inRow} asks={asks} />
      {stage.plans.map(p => <Ask key={p.id} where={`plan/${sprint}/${stage.id}/${p.id}`} asks={asks} />)}
    </li>
  );
}
