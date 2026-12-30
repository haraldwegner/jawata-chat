import { useEffect, useRef, useState } from 'react';
import { COUNT_CELL, FOLD_CELL, HEAD_NAME, MenuGroup, NAME_CELL, ROW_LINE, RowMenu, STATE_CELL, WHOLE_CELL } from './RowMenu.js';
import type { DocumentStepName, OrderRow, PersonCommand, PlansFolderAnswer, ProgressWhole, ProjectSnapshot, ReleaseBinding, Stage, Finding } from './types.js';

/** The fixed words the Seen live button sends: the engine refuses blank words, and a plain click has no text field (28i Stage 2). */
const SEEN_LIVE_WORDS = 'seen live on the project page';

/** One finding of a stage: its text and state word, a Seen live button on a BUILT finding, and on an OPEN finding a text field and a Close button that sends the typed words. */
function FindingItem({ sprint, finding, onCommand }: { sprint: string; finding: Finding; onCommand: (command: PersonCommand) => void }) {
  const [words, setWords] = useState('');
  return (
    <li data-role="finding" data-finding={finding.id} data-state={finding.state}>
      {finding.text}{' '}<span data-role="finding-state">{finding.state === 'OPEN' ? 'open' : finding.state === 'BUILT' ? 'built' : 'seen live'}</span>
      {finding.state === 'BUILT' && (
        <>{' '}<button type="button" data-role="finding-seen-live" title="Says you saw this finding's fix work in the running product." onClick={() => onCommand({ name: 'finding_seen_live', arguments: { sprint, finding: finding.id, words: SEEN_LIVE_WORDS } })}>Seen live</button></>
      )}
      {finding.state === 'OPEN' && (
        <>
          {' '}<input type="text" data-role="finding-close-words" title="Why the finding is closed, in your words." value={words} onChange={e => setWords(e.target.value)} />
          {' '}<button type="button" data-role="finding-close" title="Closes the finding with the words you typed." onClick={() => { const text = words.trim(); if (text !== '') { onCommand({ name: 'finding_close', arguments: { sprint, finding: finding.id, words: text } }); } }}>Close</button>
        </>
      )}
    </li>
  );
}

// The entry of a document row's menu: the sentence it shows as its mouseover (T6b).
const SIGN_OFF_TITLE = 'Records your sign-off of the document as it stands, with the time and its exact version. Asks once more before it does.';
// The document steps a sprint draws as rows, in the engine's order; the audit and sign-off steps are states of these rows, not rows (T6b).
const DOCUMENT_ROWS: readonly string[] = ['BRAINSTORM', 'SPEC', 'DESIGN', 'PLAN'];
const STARTUP_WORDS = 'Asks main to write a start-up document with you and cut it into sprints; you are asked first.';
const SETUP_WORDS = 'Asks jawata in the chat to establish what this project is: its stack, its build, its source folders and the command that says it is green. It writes jawata-project.md at the project\'s root. Sends the /setup command to the chat; nothing here changes until that is done.';

/** The words of the spec's additions: the text drawn on the Spec row. */
function additionsWord(n: number): string {
  return n === 1 ? '1 addition' : `${n} additions`;
}

/** The mouseover of the spec's additions: the sentence that says what the count is. */
function additionsTitle(n: number): string {
  return n === 1 ? '1 addition was made to the raw document after the spec was signed off.' : `${n} additions were made to the raw document after the spec was signed off.`;
}

/** The words of a count of headings that are no stage: the text drawn, and the mouseover. */
function otherHeadingsWords(count: number): { text: string; title: string } {
  return count === 1
    ? { text: '1 other heading', title: '1 heading of the plan is no stage. It is not a step, so no bar counts it.' }
    : { text: `${count} other headings`, title: `${count} headings of the plan are no stage. They are not steps, so no bar counts them.` };
}

/** True when a refusal of the plans-folder move waits for jawata's next start: a run exists, or an order is in work. */
function waitsForNextStart(refusal: string): boolean {
  return refusal.includes('a run exists') || refusal.includes('an order is in work');
}


/** One question: its line, and what its Confirm does once: sends its command, or runs its action. Cancel sends nothing. */
interface Question {
  text: string;
  /** The engine's sub-line under the question, drawn when present (the release question's ships, checkpoints and checks). */
  detail?: string;
  /** The label of the confirming button; absent reads Confirm (the release question reads Release, T2e). */
  confirm?: string;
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
  // The closed sprints, in name order: they draw under one folded line after the open sprints, never as sprint sections.
  const closedSprints = byName(snapshot.sprints).filter(s => s.standing === 'closed');
  // The start-up documents the sprints were cut from: each distinct non-empty cutFrom over all sprints, in order of first appearance by name, with the number of sprints it cut.
  const startupDocs = (() => {
    const counts = new Map<string, number>();
    for (const s of byName(snapshot.sprints)) {
      if (s.cutFrom) { counts.set(s.cutFrom, (counts.get(s.cutFrom) ?? 0) + 1); }
    }
    return [...counts].map(([path, count]) => ({ path, count }));
  })();
  // The answer of the last plans-folder move (the chooser's, or the host's through `toldPlansFolder`): its refusal is said, whether or not a
  // folder is already named, until a snapshot names the folder the answer chose.
  const [chosenFolder, setChosenFolder] = useState<PlansFolderAnswer | null>(null);
  const [seenTold, setSeenTold] = useState<PlansFolderAnswer | null>(toldPlansFolder ?? null);
  if ((toldPlansFolder ?? null) !== seenTold) { setSeenTold(toldPlansFolder ?? null); setChosenFolder(toldPlansFolder ?? null); }
  if (chosenFolder !== null && snapshot.plansFolder !== null && samePlace(snapshot.plansFolder, chosenFolder.path)) { setChosenFolder(null); }
  // The key of the open pop-up menu of the page (the header's is `header`); a new snapshot closes it.
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  // The one open question of the page (one at a time) and its row: Confirm sends its command once, Cancel sends nothing; a new snapshot ends it.
  const [question, setQuestion] = useState<Asked | null>(null);
  // the folds: the keys of the rows folded; held here, not in the snapshot, so a new snapshot keeps them
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const toggleFold = (key: string) => setFolded(prev => { const next = new Set(prev); if (next.has(key)) { next.delete(key); } else { next.add(key); } return next; });
  // the progress rows open: a row's stages start folded (T4b), so the set holds the ones the person opened
  const [openRows, setOpenRows] = useState<Set<string>>(() => new Set());
  const toggleRow = (key: string) => setOpenRows(prev => { const next = new Set(prev); if (next.has(key)) { next.delete(key); } else { next.add(key); } return next; });
  // The Waiting for you list starts folded; it is also drawn open while the page's open question sits in one of its rows.
  const [waitingFolded, setWaitingFolded] = useState(true);
  // The Closed sprints line starts folded; the page keeps it as the person left it across snapshots.
  const [closedFolded, setClosedFolded] = useState(true);
  const waitingHidden = waitingFolded && !(question !== null && (question.where ?? '').startsWith('waiting/'));
  // The place a waiting row's click went to: the page scrolls to its element once that is drawn.
  const [gotoTarget, setGotoTarget] = useState<{ sprint: string; phase: string | null; stage: string | null } | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (gotoTarget === null || pageRef.current === null) { return; }
    const sprintPart = `[data-role="sprint"][data-sprint="${gotoTarget.sprint}"]`;
    const target = gotoTarget.stage !== null
      ? pageRef.current.querySelector(`${sprintPart} [data-role="stage-row"][data-stage-id="${gotoTarget.stage}"]`)
      : pageRef.current.querySelector(`${sprintPart} [data-role="phase"][data-phase="${gotoTarget.phase}"]`);
    if (target !== null && typeof (target as HTMLElement).scrollIntoView === 'function') { (target as HTMLElement).scrollIntoView(); }
  }, [gotoTarget]);
  // The words a waiting row is drawn with: `<sprint> · <gateWord>  <needWord>` (two spaces before the need word), or undefined when either word is absent, so the row keeps its present words.
  const contractWords = (w: { sprint: string; gateWord?: string; needWord?: string }): string | undefined =>
    (w.gateWord !== undefined && w.gateWord !== '' && w.needWord !== undefined && w.needWord !== '') ? `${w.sprint} · ${w.gateWord}  ${w.needWord}` : undefined;
  // A click on a waiting row (not on a button in it) unfolds its sprint, opens the progress row naming its stage, and goes to its element.
  const goToWaitingRow = (w: { kind: string; sprint: string; documentStep?: string | null; phase?: string; stage?: string | null }, target: EventTarget) => {
    if ((target as Element).closest('button') !== null) { return; }
    let phase: string | null = null;
    let stage: string | null = null;
    if (w.kind === 'signOff' || w.kind === 'decisions') { phase = w.documentStep ?? null; }
    else if (w.kind === 'approvePlan') { phase = 'PLAN'; }
    else if (w.kind === 'showstopper') { stage = w.stage ?? null; phase = stage === null ? (w.documentStep ?? null) : null; }
    else { stage = w.stage ?? null; }
    setFolded(prev => { const next = new Set(prev); next.delete(`fold/${w.sprint}`); return next; });
    if (stage !== null) {
      const row = snapshot.sprints.find(s => s.name === w.sprint)?.progress?.find(r => r.stages.includes(stage));
      if (row !== undefined) { setOpenRows(prev => new Set(prev).add(`fold/${w.sprint}/row/${row.row}/${row.name}`)); }
    }
    if (phase !== null || stage !== null) { setGotoTarget({ sprint: w.sprint, phase, stage }); }
  };
  // A new snapshot ends every open question, and it ends them while it is drawn. An effect that ran after the draw ended them too late:
  // it also ended a question the person opened between the draw and the effect, so a click straight after a draw seemed to do nothing.
  const [drawn, setDrawn] = useState(snapshot);
  if (drawn !== snapshot) {
    setDrawn(snapshot);
    setQuestion(null);
    setOpenMenu(null);
  }
  const binds = snapshot.releaseWordBindsTo ?? null;
  // The orders the page draws: those waiting and those in work, in the engine's order.
  const orderRows = snapshot.orders.filter(o => o.state === 'WAITING' || o.state === 'OPEN');
  const chooseFolder = onChoosePlansFolder;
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

  return (
    <div ref={pageRef} className="project-view" style={{ height: '100vh', overflowY: 'auto', boxSizing: 'border-box' }}>
      <div data-role="header" style={ROW_LINE}>
        <span data-role="header-line" style={NAME_CELL}>{headerLine(snapshot)}</span>
        {snapshot.fileNote === 'unreadable' && <span data-role="header-sentence">{snapshot.fileState}</span>}
        {snapshot.fileNote !== 'unreadable' && snapshot.plansFolder !== null && snapshot.pushState.retry === true && (
          <button type="button" data-role="header-button" title="Pushes the saved record again. It changes nothing else." onClick={() => onCommand({ name: 'retry_push' })}>Try again</button>
        )}
        <Ask where={IN_HEADER} asks={asks} />
        {chosenFolder?.refusal && waitsForNextStart(chosenFolder.refusal) && (
          <span data-role="plans-folder-chosen" title={chosenFolder.refusal}>{`Plans folder chosen: ${lastSegment(chosenFolder.path)} · used from jawata's next start`}</span>
        )}
        {chosenFolder?.refusal && !waitsForNextStart(chosenFolder.refusal) && (
          <span data-role="plans-folder-refused" title={chosenFolder.refusal}>{`Plans folder not changed: ${chosenFolder.refusal}`}</span>
        )}
      </div>

      {marked >= 1 && (
        <div data-role="top-run">
          <button type="button" data-role="run-marked" onClick={() => asks.ask(AT_TOP, runMarkedQuestion(marked))}>{`Run the marked stages (${marked}) → chat`}</button>
          <Ask where={AT_TOP} asks={asks} />
        </div>
      )}

      {snapshot.waitingForYou.length > 0 && (
        <section data-role="waiting">
          <button type="button" data-role="fold-waiting" aria-expanded={!waitingHidden} title="What waits for you: signing off, approving, a release, a stop. Click to open the list."
            onClick={() => setWaitingFolded(f => !f)}>{`${waitingHidden ? '▸' : '▾'} Waiting for you (${snapshot.waitingForYou.length})`}</button>
          <ul hidden={waitingHidden} style={LIST_STYLE}>
            {snapshot.waitingForYou.map(w => {
              if (w.kind === 'signOff') {
                return (
                  <li key={`signOff/${w.sprint}/${w.documentStep}`} data-role="waiting-row" style={{ cursor: 'pointer', whiteSpace: 'pre-wrap' }} title="Goes to the row this is about."
                    onClick={(e) => goToWaitingRow(w, e.target)}>
                    {contractWords(w) ?? `Sign off the ${phaseWord(w.documentStep)} of ${w.sprint} `}
                  </li>
                );
              }
              if (w.kind === 'approvePlan') {
                const rowId = w.phase === undefined ? `approvePlan/${w.sprint}` : `approvePlan/${w.sprint}/${w.phase}`;
                const rowWords = w.phase === undefined ? `Approve the plan of ${w.sprint} ` : `Approve the plan of phase ${w.phase} of ${w.sprint} `;
                return (
                  <li key={rowId} data-role="waiting-row" style={{ cursor: 'pointer', whiteSpace: 'pre-wrap' }} title="Goes to the row this is about."
                    onClick={(e) => goToWaitingRow(w, e.target)}>
                    {contractWords(w) ?? rowWords}
                  </li>
                );
              }
              if (w.kind === 'decisions') {
                return (
                  <li key={`decisions/${w.sprint}/${w.documentStep}`} data-role="waiting-row" style={{ cursor: 'pointer', whiteSpace: 'pre-wrap' }} title="Goes to the row this is about."
                    onClick={(e) => goToWaitingRow(w, e.target)}>
                    {contractWords(w) ?? `${w.sprint} · Brainstorm  decisions`}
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
                  <li key={`showstopper/${w.sprint}/${w.id}`} data-role="waiting-row" data-kind="showstopper" style={{ cursor: 'pointer' }} title="Goes to the row this is about."
                    onClick={(e) => goToWaitingRow(w, e.target)} data-showstopper={w.id} data-no-error={w.noErrorFound ? 'true' : undefined}>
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
              return (
                <li key={`release/${w.sprint}/${w.stage}`} data-role="waiting-row" style={{ cursor: 'pointer' }} title="Goes to the row this is about."
                  onClick={(e) => goToWaitingRow({ kind: 'release', sprint: w.sprint, stage: w.stage }, e.target)}>
                  {`${w.sprint} · R${w.stage}`}{' '}<span data-role="release-sign-off">release sign-off</span>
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
              </li>
            ))}
          </ul>
        </section>
      )}

      {empty && (
        <div data-role="empty-start">
          This workspace has no project plan yet.
          <button type="button" data-role="set-up-project" title={SETUP_WORDS}
            onClick={() => asks.ask(AT_EMPTY, { text: 'Set up this project?', command: { name: 'give_order', arguments: { kind: 'SETUP', subject: '' } } })}>Set up this project → chat</button>
          <p data-role="set-up-says">Says what the project is and how it is built, once.</p>
          <button type="button" data-role="new-startup-document" title={STARTUP_WORDS}
            onClick={() => asks.ask(AT_EMPTY, { text: 'Write a new start-up document?', command: { name: 'give_order', arguments: { kind: 'STARTUP_DOCUMENT', subject: '' } } })}>New start-up document{' '}<span className="quiet">→ chat</span></button>
          <p data-role="startup-says">The first description of what you want; it is cut into sprints later.</p>
          {snapshot.plansFolder !== null && (
            <div data-role="plans-folder-line">
              <span>Plans folder</span>{' '}
              {chooseFolder && (
                <button type="button" data-role="plans-folder-change" onClick={() => { asks.ask(IN_HEADER, choosePlansQuestion(chooseFolder, setChosenFolder)); }}>Change…</button>
              )}
              <p data-role="plans-folder-path">{snapshot.plansFolder}</p>
            </div>
          )}
          <Ask where={AT_EMPTY} asks={asks} />
        </div>
      )}

      {startupDocs.length > 0 && (
        <ul data-role="startup-documents" style={LIST_STYLE}>
          {startupDocs.map(({ path, count }) => {
            const key = `startup/${path}`;
            return (
              <li key={path} data-role="startup-document" data-path={path} onContextMenu={e => { e.preventDefault(); setOpenMenu(key); }}>
                <div style={ROW_LINE}>
                <span data-role="startup-name" title="The first description of what you want." style={NAME_CELL}>Start-up document</span>
                <span data-role="startup-cut" title="The sprints this document was cut into." style={{ color: 'var(--jc-ok, #89d185)', marginLeft: '0.5em' }}>{`cut into ${count} ${count === 1 ? 'sprint' : 'sprints'}`}</span>{' '}
                <RowMenu menuKey={key} openMenu={openMenu} setOpenMenu={setOpenMenu} moreRole="startup-more" moreTitle="The start-up document's menu: opening it." menuRole="startup-menu">
                  {typeof snapshot.orderWords?.CUT_AGAIN === 'string' && snapshot.orderWords.CUT_AGAIN.length > 0 && (
                    <MenuGroup label="asks jawata in the chat">
                      <button type="button" data-role="startup-cut-again-entry" title="Asks jawata in the chat to cut this start-up document into sprints again, adding the sprints the record lacks. You are asked first." onClick={() => { setOpenMenu(null); asks.ask(key, { text: 'Cut this start-up document into sprints again?', command: { name: 'give_order', arguments: { kind: 'CUT_AGAIN', subject: path } } }); }}>Cut into sprints again</button>
                    </MenuGroup>
                  )}
                  <button type="button" data-role="startup-open-entry" title="Opens the start-up document in the editor." onClick={() => { setOpenMenu(null); onOpen(path); }}>Open the document</button>
                </RowMenu>
                </div>
                <Ask where={key} asks={asks} />
              </li>
            );
          })}
        </ul>
      )}
      {(() => {
        // the plans that name no stage: the count is the length of the engine's list, and the mouseover names each plan once
        const plans = snapshot.notAttachedPlans ?? [];
        if (plans.length < 1) { return null; }
        const names = [...new Set(plans.map(p => (p.name !== '' ? p.name : p.planId)))];
        return (
          <span data-role="not-attached" title={`Plans that name no stage, so no bar counts them: ${names.join(', ')}`}>
            {`${plans.length} ${plans.length === 1 ? 'plan' : 'plans'} not attached`}
          </span>
        );
      })()}
      {byName(snapshot.sprints).some(s => (s.standing ?? 'open') !== 'closed') && <h3 data-role="sprints-heading">Sprints</h3>}
      {byName(snapshot.sprints).filter(s => (s.standing ?? 'open') !== 'closed').map(sprint => {
        const standing = sprint.standing ?? 'open';
        const closed = standing === 'closed';
        const unread = sprint.unread ?? [];
        const inHead = `sprint/${sprint.name}`;
        // the folds of this sprint: the sprint, its phases and its stages; the stages no phase of the sprint names sit under the sprint
        const sprintKey = `fold/${sprint.name}`;
        const sprintFolded = folded.has(sprintKey);
        // the stages fold of this sprint: its stage list (T2b)
        const stagesKey = `fold/${sprint.name}/stages`;
        const stagesFolded = folded.has(stagesKey);
        const hasShape = sprint.stages.length > 0 || sprint.phases.length > 0 || sprint.deliverables.length > 0;
        const stagesSorted = [...sprint.stages].sort((a, b) => a.order - b.order);
        // the state words of the head: the stage that runs, the count of marked stages, a release that waits (T6e)
        const runningStage = stagesSorted.find(s => s.running);
        const markedCount = sprint.stages.filter(s => s.mark).length;
        const waitRelease = snapshot.waitingForYou.flatMap(w => ((w.kind === undefined || w.kind === 'release') && w.sprint === sprint.name ? [w] : []))[0];
        // the engine's state phrase of this sprint (what it waits at): '' or absent draws nothing; an older snapshot lacks it
        const phraseWords = typeof sprint.statePhrase === 'string' ? sprint.statePhrase : '';
        const stateWords = [
          runningStage ? `${runningStage.id} running` : null,
          markedCount > 0 ? `${markedCount} marked` : null,
          waitRelease ? `release R${waitRelease.stage} waits` : null,
        ].filter(Boolean).join(' · ');
        // the unplaced progress row is not drawn (ruling 15): its stages stand in the stage list (T2d)
        const drawnProgress = (sprint.progress ?? []).filter(r => r.row !== 'unplaced');
        // a stage named by several rows is drawn under the first of them only, so its row and its menu appear once (T4b)
        const firstRow = new Map<string, number>();
        drawnProgress.forEach((r, idx) => { if (r.row !== 'release') { r.stages.forEach(id => { if (!firstRow.has(id)) { firstRow.set(id, idx); } }); } });
        // the stages a non-release row names stay in that row; the others stand in the stage list in plan order (T2b)
        const nonReleaseNamed = new Set(drawnProgress.filter(r => r.row !== 'release').flatMap(r => r.stages));
        const listStages = stagesSorted.filter(s => !nonReleaseNamed.has(s.id));
        const releaseIndexed = drawnProgress.map((r, i) => ({ r, i })).filter(x => x.r.row === 'release');
        // the index in the stage list of the last listed stage a release names; -1 when it names none in the list
        const anchorOf = (r: (typeof drawnProgress)[number]) => listStages.reduce((last, s, idx) => (r.stages.includes(s.id) ? idx : last), -1);
        const sprintSpec = sprint.documentSteps.find(r => r.documentStep === 'SPEC')?.document ?? '';
        const ownPlan = sprint.documentSteps.find(r => r.documentStep === 'PLAN')?.document ?? '';
        const firstPhasePlan = sprint.phases.find(p => p.plan !== '')?.plan ?? '';
        const sprintPlan = ownPlan !== '' ? ownPlan : firstPhasePlan;
        const sprintFindingsFile = sprint.findings?.file ?? '';
        const planPathOf = (stage: Stage) => {
          const phasePlan = sprint.phases.find(p => p.name === stage.phase)?.plan ?? '';
          return phasePlan !== '' ? phasePlan : ownPlan;
        };
        const stageRow = (stage: Stage) => (
          <StageRow key={stage.id} stage={stage} sprint={sprint.name} onCommand={onCommand} onOpen={onOpen} planPath={planPathOf(stage)}
            importedDone={standing === 'imported' && (snapshot.closed.some(c => c.sprint === sprint.name && c.stage === stage.id) || (stage.bar.entered >= 1 && stage.bar.passed === stage.bar.entered))}
            single={snapshot.run.mode === 'single'} openMenu={openMenu} setOpenMenu={setOpenMenu} marked={marked}
            onRunMarked={() => asks.ask(AT_TOP, runMarkedQuestion(marked))} binds={binds} asks={asks} />
        );
        return (
          <section key={sprint.name} data-role="sprint" data-sprint={sprint.name} data-standing={standing}>
            <div data-role="sprint-head" onContextMenu={e => { e.preventDefault(); setOpenMenu(inHead); }}>
              <div style={ROW_LINE}>
              {hasShape && (
                <button type="button" data-role="fold-sprint" aria-expanded={!sprintFolded} onClick={() => toggleFold(sprintKey)} style={FOLD_CELL}>{sprintFolded ? '▸' : '▾'}</button>
              )}
              <h2 style={HEAD_NAME}><span style={sprintSpec !== '' ? { ...NAME_CELL, cursor: 'pointer' } : NAME_CELL} title={sprintSpec !== '' ? `Sprint ${sprint.name}. Click the name to open its document.` : sprint.name} onClick={sprintSpec !== '' ? () => onOpen(sprintSpec) : undefined}>{sprint.name}</span></h2>
              <span style={WHOLE_CELL}>
                {sprint.whole && (
                  <span data-role="sprint-whole">
                    <ProgressBar counts={sprint.whole} />
                    {sprint.whole.percent !== null && <span data-role="progress-percent">{`${sprint.whole.percent}%`}</span>}
                  </span>
                )}
              </span>
              <span style={STATE_CELL}>
                {phraseWords !== '' && (
                  <span data-role="sprint-phrase" data-tone={sprint.stateStep === 'BRAINSTORM' ? 'you' : 'quiet'}>{phraseWords}</span>
                )}
                {phraseWords !== '' && stateWords !== '' && ' · '}
                {stateWords !== '' && (
                  <span data-role="sprint-state" title="What the sprint is doing now: its marked stages, the stage that runs, a release that waits for you.">{stateWords}</span>
                )}
              </span>
              <RowMenu menuKey={inHead} openMenu={openMenu} setOpenMenu={setOpenMenu} moreRole="sprint-more" moreTitle="The sprint's menu: marking its open stages to be done." menuRole="sprint-menu">
                <MenuGroup label="your mark, acts here">
                {sprint.stages.some(s => !s.mark) && (
                  <button type="button" data-role="mark-sprint-entry" title={`Marks every open stage of ${sprint.name} to be done. Marking only selects: nothing starts until you run the marked stages. The mark is kept in the engine's record of the plan, not in this view, so every editor shows the same mark.`}
                    onClick={() => onCommand({ name: 'mark', arguments: { sprint: sprint.name } })}>Mark the whole sprint to be done</button>
                )}
                {sprint.stages.some(s => s.mark) && (
                  <button type="button" data-role="unmark-sprint-entry" title="Takes every mark off this sprint's stages."
                    onClick={() => onCommand({ name: 'unmark', arguments: { sprint: sprint.name } })}>Unmark the sprint</button>
                )}
                </MenuGroup>
                {!closed && onChooseFile !== undefined && (
                  <MenuGroup label="asks you for two files, acts here">
                    <button type="button" data-role="finding-read-in" title="Reads the findings of a ledger file into this sprint's record: you choose the ledger file, then the stages file."
                      onClick={() => {
                        setOpenMenu(null);
                        void onChooseFile('Choose the ledger file').then(ledger => {
                          if (ledger === null) { return; }
                          void onChooseFile('Choose the stages file').then(stages => {
                            if (stages === null) { return; }
                            onCommand({ name: 'finding_read_in', arguments: { sprint: sprint.name, ledger, stages } });
                          });
                        });
                      }}>Read in findings…</button>
                  </MenuGroup>
                )}
                {sprintSpec !== '' && (
                  <button type="button" data-role="open-sprint-document-entry" title="Opens the sprint's spec document in the editor."
                    onClick={() => { setOpenMenu(null); onOpen(sprintSpec); }}>Open the sprint document</button>
                )}
                {sprintPlan !== '' && (
                  <button type="button" data-role="open-sprint-plan-entry" title="Opens the sprint's plan in the editor."
                    onClick={() => { setOpenMenu(null); onOpen(sprintPlan); }}>Open the plan</button>
                )}
                {sprint.findings && (
                  <button type="button" data-role="open-sprint-findings-entry" title="Opens the findings of this sprint in the editor."
                    onClick={() => { setOpenMenu(null); onOpen(sprintFindingsFile); }}>Open the findings</button>
                )}
              </RowMenu>
              </div>
              <Ask where={inHead} asks={asks} />
            </div>
            {!sprintFolded && (sprint.otherHeadings ?? 0) > 0 && (
              <p data-role="other-headings" title={otherHeadingsWords(sprint.otherHeadings ?? 0).title}>{otherHeadingsWords(sprint.otherHeadings ?? 0).text}</p>
            )}
            {/* the document rows stand between the sprint line and the stages (ruling 15, T2d); a folded sprint draws only its own line (ruling 35) */}
            {!sprintFolded && <ul data-role="phases" style={LIST_STYLE}>
              {sprint.documentSteps.filter(p => DOCUMENT_ROWS.includes(p.documentStep)).map(p => {
                const inPhase = `phase/${sprint.name}/${p.documentStep}`;
                const menuKey = `document/${sprint.name}/${p.documentStep.toLowerCase()}`;
                const signOffWaits = snapshot.waitingForYou.some(w => w.kind === 'signOff' && w.sprint === sprint.name && w.documentStep === p.documentStep);
                // The Approve plan entries of the PLAN row: one per waiting approvePlan row of this sprint.
                const approvals = p.documentStep === 'PLAN'
                  ? snapshot.waitingForYou.flatMap(w => (w.kind === 'approvePlan' && w.sprint === sprint.name ? [w] : []))
                  : [];
                const warning = p.audit ? WARNING_STATES.includes(p.audit.state) : false;
                const openTitle = p.documentStep === 'BRAINSTORM' ? 'Opens the brainstorm document of this sprint in the editor.' : 'Opens the sprint document in the editor.';
                // The last sign-off governs: his words (if any), the way it was given and the date.
                const lastEntry = p.entries && p.entries.length > 0 ? p.entries[p.entries.length - 1] : null;
                const signedWay = lastEntry?.way === 'CHAT' ? 'in the chat' : lastEntry?.way === 'FILE' ? 'written in the file' : 'in the dashboard';
                const signedText = lastEntry ? `signed${lastEntry.words ? `: "${lastEntry.words}"` : ''} ${signedWay}, ${lastEntry.at.slice(0, 10)}` : '';
                return (
                <li key={p.documentStep} data-role="phase" data-phase={p.documentStep} data-state={p.state}
                  onContextMenu={e => { e.preventDefault(); setOpenMenu(menuKey); }}>
                  <div style={ROW_LINE}>
                  <span data-role="phase-cell" style={FIXED_CELL}>{`${phaseWord(p.documentStep)} · ${stateWord(p.state)}`}</span>
                  {p.documentStep === 'SPEC' && (sprint.additions ?? 0) > 0 && (
                    <>
                      {'\u00a0·\u00a0'}
                      <span data-role="spec-additions" style={FIXED_CELL} title={additionsTitle(sprint.additions ?? 0)}>{additionsWord(sprint.additions ?? 0)}</span>
                    </>
                  )}
                  {p.document !== '' && (
                    <>
                      {'\u00a0·\u00a0'}
                      <span data-role="document-file" style={NAME_CELL}>{lastSegment(p.document)}</span>
                    </>
                  )}
                  {p.documentMissing === true && (
                    <>
                      <span data-role="document-missing" style={{ ...WARNING_STYLE, ...FIXED_CELL, marginLeft: '0.5em' }}>document missing</span>
                    </>
                  )}
                  {p.audit && (
                    <>
                      <span data-role="phase-audit" data-audit-state={p.audit.state} data-warning={warning ? 'true' : undefined} style={{ ...(warning ? WARNING_STYLE : {}), ...FIXED_CELL, marginLeft: '0.5em' }}>{p.audit.text}</span>
                    </>
                  )}
                  {p.audit?.skipped && (
                    <span data-role="audit-skipped" title={p.audit.skipped.words} style={{ ...FIXED_CELL, marginLeft: '0.5em' }}>{skippedText(p.audit.skipped)}</span>
                  )}
                  {lastEntry && (
                    <span data-role="sign-off-entry" style={{ ...FIXED_CELL, marginLeft: '0.5em' }}>{signedText}</span>
                  )}
                  {' '}
                  <RowMenu menuKey={menuKey} openMenu={openMenu} setOpenMenu={setOpenMenu} moreRole="document-more" moreTitle="The document's menu: signing it off and opening it." menuRole="document-menu">
                    {!closed && p.document !== '' && signOffWaits && (
                      <button type="button" data-role="doc-sign-off-entry" disabled={!!p.lock} title={p.lock || SIGN_OFF_TITLE}
                        onClick={() => { if (!p.lock) { asks.ask(inPhase, signPhaseQuestion(sprint.name, p.documentStep)); setOpenMenu(null); } }}>Sign off…</button>
                    )}
                    {approvals.map(w => (
                      <button key={w.phase ?? ''} type="button" data-role="doc-approve-plan-entry"
                        title={w.phase === undefined ? 'Approves this plan as yours. You are asked first.' : w.reason}
                        onClick={() => { asks.ask(inPhase, approvePlanQuestion(sprint.name, w.phase)); setOpenMenu(null); }}>
                        {w.phase === undefined ? 'Approve plan…' : `Approve plan of phase ${w.phase}…`}
                      </button>
                    ))}
                    {!closed && p.audit?.overridable === true && (
                      <button type="button" data-role="skip-audit-entry" title="Marks this audit skipped with your name and date, so your sign-off or approval goes through. You are asked first."
                        onClick={() => { asks.ask(inPhase, skipAuditQuestion(sprint.name, p.documentStep)); setOpenMenu(null); }}>Skip audit</button>
                    )}
                    {p.document !== '' && p.documentMissing !== true && (
                      <button type="button" data-role="doc-open-entry" title={openTitle} onClick={() => { onOpen(p.document); setOpenMenu(null); }}>Open the document</button>
                    )}
                  </RowMenu>
                  </div>
                  <Ask where={inPhase} asks={asks} />
                </li>
                );
              })}
            </ul>}
            {(() => {
            // one progress row, drawn flat for a release (no fold, no stage list) and folded for the others (T2b)
            const progressLi = (row: (typeof drawnProgress)[number], i: number) => {
                  const rowKey = `fold/${sprint.name}/row/${row.row}/${row.name}`;
                  const rowOpen = openRows.has(rowKey);
                  const rowStages = stagesSorted.filter(s => firstRow.get(s.id) === i);
                  // the release row's menu: Release… and No release here for the stage the release word binds to, the plan (M21)
                  const relKey = `release-row/${sprint.name}/${row.name}`;
                  const relBinds = binds !== null && binds.sprint === sprint.name && row.stages.includes(binds.stage) ? binds : null;
                  const relPlan = sprint.documentSteps.find(p => p.documentStep === 'PLAN');
                  const relPath = relPlan !== undefined && relPlan.document !== '' ? relPlan.document : null;
                  return (
                  <li key={`${row.row}/${row.name}/${i}`} data-role="progress-row" data-row={row.row} data-name={row.name}
                    onContextMenu={row.row === 'release' ? (e => { e.preventDefault(); setOpenMenu(relKey); }) : undefined}>
                    <div style={ROW_LINE}>
                    {row.row !== 'release' && <><button type="button" data-role="fold-row" aria-expanded={rowOpen} onClick={() => toggleRow(rowKey)} style={FOLD_CELL}>{rowOpen ? '▾' : '▸'}</button>{' '}</>}
                    <span data-role="progress-name" style={NAME_CELL} title={row.name}>{row.name}</span>{' '}
                    <ProgressBar counts={row} />
                    {row.percent !== null && <>{' '}<span data-role="progress-percent">{`${row.percent}%`}</span></>}
                    {' '}<span data-role="progress-count" style={COUNT_CELL}>{`${row.passed} of ${row.total}`}</span>
                    {row.row === 'release' && row.releaseState !== undefined && (
                      <>{' '}<span data-role="release-state" style={STATE_CELL}>{row.releaseState}</span></>
                    )}
                    {row.row === 'release' && snapshot.releases.some(r => r.runStopsHere === true && r.sprint === sprint.name && row.stages.includes(r.stage)) && (
                      <>{' '}<span data-role="run-stops-here" style={STATE_CELL} title="A release is never marked: the run stops before it, and it waits for your sign-off.">run stops here</span></>
                    )}
                    {row.row === 'release' && (
                      <>
                        {' '}
                        <RowMenu menuKey={relKey} openMenu={openMenu} setOpenMenu={setOpenMenu} moreRole="release-more" moreTitle="The release's menu: your release word, no release here, the plan." menuRole="release-menu">
                          <MenuGroup label="your decision, acts here">
                          {relBinds !== null && (
                            <button type="button" data-role="release-row-release-entry"
                              title={`Your release word for R${relBinds.stage}. It asks once more before it does anything; then the word is recorded with the time and the exact commits, and jawata releases.`}
                              onClick={() => { asks.ask(relKey, releaseQuestion(relBinds)); setOpenMenu(null); }}>Release…</button>
                          )}
                          </MenuGroup>
                          <MenuGroup label="its release">
                          {relBinds !== null && (
                            <button type="button" data-role="release-row-no-entry"
                              title={`${relBinds.stage} gets no release of its own: R${relBinds.stage} goes, and the work ships with the next release in the plan.`}
                              onClick={() => { onCommand({ name: 'release_no', arguments: { sprint: relBinds.sprint, stage: relBinds.stage } }); setOpenMenu(null); }}>No release here</button>
                          )}
                          </MenuGroup>
                          {relPath !== null && (
                            <button type="button" data-role="release-row-open-entry" title="Opens the plan at this release."
                              onClick={() => { onOpen(relPath); setOpenMenu(null); }}>Open the release in the plan</button>
                          )}
                        </RowMenu>
                      </>
                    )}
                    </div>
                    {row.row === 'release' && <Ask where={relKey} asks={asks} />}
                    {row.row !== 'release' && <ol data-role="row-stages" hidden={!rowOpen} style={LIST_STYLE}>{rowStages.map(stageRow)}</ol>}
                  </li>
                  );
            };
            return (
              <>
                {!sprintFolded && sprint.stagesDone !== undefined && sprint.stagesTotal !== undefined && sprint.stagesTotal > 0 && (
                  <div data-role="stages-count" style={ROW_LINE}>
                    <button type="button" data-role="fold-stages" aria-expanded={!stagesFolded} onClick={() => toggleFold(stagesKey)} style={FOLD_CELL}>{stagesFolded ? '▸' : '▾'}</button>{' '}
                    <span data-role="stages-count-name" style={NAME_CELL}>Stages</span>{' '}
                    <span data-role="stages-count-figure" style={COUNT_CELL} title="Stages closed or released, of the stages the plan names. Release rows are not counted.">{`${sprint.stagesDone} of ${sprint.stagesTotal}`}</span>
                  </div>
                )}
                {!sprintFolded && !stagesFolded && !closed && (
                  <ol data-role="stages-list" style={LIST_STYLE}>
                    {listStages.flatMap((s, idx) => [stageRow(s), ...releaseIndexed.filter(x => anchorOf(x.r) === idx).map(x => progressLi(x.r, x.i))])}
                    {releaseIndexed.filter(x => anchorOf(x.r) === -1).map(x => progressLi(x.r, x.i))}
                  </ol>
                )}
                {!sprintFolded && drawnProgress.some(r => r.row !== 'release') && (
                  <ul data-role="progress" style={LIST_STYLE}>
                    {drawnProgress.map((row, i) => (row.row === 'release' ? null : progressLi(row, i)))}
                  </ul>
                )}
              </>
            );
            })()}
            {!sprintFolded && unread.length > 0 && <p data-role="unread">{`Could not read: ${unread.join(', ')}`}</p>}
          </section>
        );
      })}

      {closedSprints.length > 0 && (
        <>
          <button type="button" data-role="fold-closed" aria-expanded={!closedFolded}
            title="Sprints that are closed. Unfold to open their documents."
            onClick={() => setClosedFolded(f => !f)}>{`${closedFolded ? '▸' : '▾'} Closed (${closedSprints.length})`}</button>
          <ul data-role="closed-sprints" hidden={closedFolded} style={LIST_STYLE}>
            {closedSprints.map(sprint => (
              <li key={sprint.name} data-role="closed-sprint" data-sprint={sprint.name}>
                <span data-role="closed-sprint-name">{sprint.name}</span>
                {sprint.documentSteps.filter(p => ['BRAINSTORM', 'SPEC', 'DESIGN', 'PLAN'].includes(p.documentStep) && p.document !== '').map(p => {
                  const menuKey = `closed-document/${sprint.name}/${p.documentStep.toLowerCase()}`;
                  const openTitle = p.documentStep === 'BRAINSTORM' ? 'Opens the brainstorm document of this sprint in the editor.' : 'Opens the sprint document in the editor.';
                  return (
                    <span key={p.documentStep} data-role="closed-document" data-phase={p.documentStep} style={ROW_LINE}>
                      <span style={NAME_CELL}>{`${phaseWord(p.documentStep)} · ${lastSegment(p.document)}`}</span>
                      <RowMenu menuKey={menuKey} openMenu={openMenu} setOpenMenu={setOpenMenu} moreRole="closed-document-more" moreTitle="The document's menu: opening it." menuRole="closed-document-menu">
                        <button type="button" data-role="closed-doc-open-entry" title={openTitle} onClick={() => { onOpen(p.document); setOpenMenu(null); }}>Open the document</button>
                      </RowMenu>
                    </span>
                  );
                })}
              </li>
            ))}
          </ul>
        </>
      )}
      {snapshot.notInTheRecordYet.count >= 1 && (
        <>
        {/* The question is the engine's own words for the IMPORT order (A2 of the architect watch); the page's sentence only when the engine sent none. */}
        <button type="button" data-role="import-order" title="Hands the import to the chat, as his word import does. You are asked first."
          onClick={() => asks.ask('import-order', { text: typeof snapshot.orderWords?.IMPORT === 'string' && snapshot.orderWords.IMPORT.length > 0 ? snapshot.orderWords.IMPORT : 'Import the sprints that are not in the record yet?', command: { name: 'give_order', arguments: { kind: 'IMPORT', subject: '' } } })}>Import</button>
        <Ask where="import-order" asks={asks} />
        <details data-role="not-in-record">
          <summary>{`Not in the record yet (${snapshot.notInTheRecordYet.count})`}</summary>
          {byName(snapshot.notInTheRecordYet.sprints ?? []).map(found => (
            <div key={found.name} data-role="found-sprint" onContextMenu={e => { e.preventDefault(); setOpenMenu(`found/${found.name}`); }}>
              <div style={ROW_LINE}>
              <span style={NAME_CELL}>{found.name}</span>{' '}
              <span style={{ marginLeft: '0.5em' }}>{`${found.stageCount} stages`}</span>{' '}
              <span style={{ marginLeft: '0.5em' }}>{`${found.progress.passed} of ${found.progress.entered} steps`}</span>{' '}
              {found.unread.length > 0 && <span data-role="unread" style={{ marginLeft: '0.5em' }}>{`Could not read: ${found.unread.join(', ')}`}</span>}{' '}
              {(found.otherHeadings ?? 0) > 0 && <span data-role="found-other-headings" title={otherHeadingsWords(found.otherHeadings ?? 0).title} style={{ marginLeft: '0.5em' }}>{otherHeadingsWords(found.otherHeadings ?? 0).text}</span>}{' '}
              <RowMenu menuKey={`found/${found.name}`} openMenu={openMenu} setOpenMenu={setOpenMenu} moreRole="found-more" moreTitle="The found sprint's menu: taking it into the record." menuRole="found-menu">
                <button type="button" data-role="import-sprint" title="Brings this sprint into the record from its files. You are asked first." onClick={() => asks.ask(`found/${found.name}`, { text: `Import ${found.name}?`, command: { name: 'import_sprint', arguments: { sprint: found.name } } })}>Take into the record → chat</button>
              </RowMenu>
              </div>
              <Ask where={`found/${found.name}`} asks={asks} />
            </div>
          ))}
        </details>
        </>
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
    <div className="ask" data-role="question" style={ASK_STYLE}>
      <span data-role="question-text">{asked.text}</span>{' '}
      {asked.detail !== undefined && <div className="sub" data-role="question-ships">{asked.detail}</div>}
      <button type="button" className="primary" data-role="confirm-question" onClick={asks.confirm}>{asked.confirm ?? 'Confirm'}</button>{' '}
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
function releaseQuestion(binds: ReleaseBinding): Question {
  return {
    text: `Release R${binds.stage} now?`,
    confirm: 'Release',
    detail: releaseDetail(binds),
    command: { name: 'give_order', arguments: { kind: 'RELEASE', subject: binds.stage } },
  };
}

/** The names of a list as the sub-line writes them: "A", "A and B", "A, B and C". */
function joinNames(names: string[]): string {
  if (names.length <= 1) { return names.join(''); }
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The sub-line of the release question, made of the engine's ships, checkpoints and checks as they are sent: drawn only when the release ships
 * at least one stage; each part is drawn only when its data is there. The page counts nothing itself.
 */
function releaseDetail(binds: ReleaseBinding): string | undefined {
  const ships = binds.ships ?? [];
  if (ships.length === 0) { return undefined; }
  const parts: string[] = [`ships ${joinNames(ships)}`];
  const checkpoints = binds.checkpoints ?? [];
  if (checkpoints.length > 0) {
    const passed = checkpoints.filter(c => c.passed).length;
    const n = checkpoints.length;
    if (passed === n) {
      parts.push(n === 1 ? 'its checkpoint passed' : n === 2 ? 'both checkpoints passed' : `all ${n} checkpoints passed`);
    } else {
      parts.push(`${passed} of ${n} checkpoints passed`);
    }
  }
  if (binds.checksEntered !== undefined && binds.checksEntered > 0 && binds.checksPassed !== undefined) {
    parts.push(`${binds.checksPassed} of ${binds.checksEntered} steps passed`);
  }
  return parts.join(' · ');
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
/** The question of the top button Run the marked stages: Confirm sends run. */
function runMarkedQuestion(marked: number): Question {
  return { text: `Run the marked stages (${marked})?`, command: { name: 'run' } };
}


/** The question of Skip audit on a document step's audit line: Confirm sends override for that step, which lets his sign-off or approval through. */
function skipAuditQuestion(sprint: string, documentStep: DocumentStepName): Question {
  const step: 'spec' | 'plan' = documentStep === 'PLAN' ? 'plan' : 'spec';
  const after = documentStep === 'PLAN' ? 'approval' : 'sign-off';
  return { text: `Skip the ${step} audit of ${sprint}? Your ${after} then goes through.`, command: { name: 'override', arguments: { sprint, step } } };
}

/** The question of Skip audit on a checkpoint stage's audit: Confirm sends override for that stage's checkpoint. */
function skipCheckpointQuestion(sprint: string, stage: string): Question {
  return { text: `Skip the checkpoint audit of stage ${stage}? Your sign-off then goes through.`, command: { name: 'override', arguments: { sprint, step: 'checkpoint', stage } } };
}

/** The line that tells how an audit was skipped: his way and the date of the skip. */
function skippedText(skipped: { at: string; how: 'VIEW' | 'TYPED_WORD' | 'CHAT' | 'IMPORT' }): string {
  const date = skipped.at.slice(0, 10);
  if (skipped.how === 'CHAT') return `skipped in the chat, ${date}`;
  if (skipped.how === 'TYPED_WORD') return `skipped by his typed word, ${date}`;
  if (skipped.how === 'IMPORT') return `skipped by his sign-off on import, ${date}`;
  return `skipped in the dashboard, ${date}`;
}

/** The phase in words as a waiting row reads it: lower case, and SIGN_OFF reads sign-off. */
function phaseWord(phase: string): string {
  return phase.toLowerCase().replace('_', '-');
}

/** The state in words: lower case, each underscore read as a space (NOT_STARTED reads not started). */
function stateWord(state: string): string {
  return state.toLowerCase().replace(/_/g, ' ');
}

/** A copy of the items sorted by name, numbers read as numbers (2x before 10x); ties keep their order. The snapshot is not changed. */
function byName<T extends { name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** The percent a stage bar is filled: passed over entered, rounded; 0 when nothing is entered. */
function barPercent(bar: { passed: number; entered: number }): number {
  return bar.entered > 0 ? Math.round((100 * bar.passed) / bar.entered) : 0;
}

/** The title of a progress bar: the counts, and when changedAt is set the clause from changedBy on that date (added, removed or changed). */
function progressTitle(counts: ProgressWhole): string {
  const base = `${counts.passed} of ${counts.total} steps passed`;
  if (!counts.changedAt) { return base; }
  const date = counts.changedAt.slice(0, 10);
  if (counts.changedBy === null) { return `${base}; changed on ${date}`; }
  if (counts.changedBy >= 0) { return `${base}; ${counts.changedBy} added on ${date}`; }
  return `${base}; ${-counts.changedBy} removed on ${date}`;
}

/** The drawn bar of a progress row or of a sprint's whole (PM12): its width is the engine's percent as it is (0 when null), its title the counts and the change clause. */
function ProgressBar({ counts }: { counts: ProgressWhole }) {
  return (
    <span data-role="progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={counts.total} aria-valuenow={counts.passed} title={progressTitle(counts)}>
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
  SETUP: 'Set up this project',
  CUT_AGAIN: 'Cut into sprints again',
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
/** A list of the page: no marker, no number, the indent kept as padding. */
const LIST_STYLE = { listStyle: 'none', margin: 0, padding: '0 0 0 1.2em' } as const;
/** A cell of a row that never shrinks: a state word, a count, a phase word. */
const FIXED_CELL = { flex: '0 1 auto', minWidth: 0, whiteSpace: 'normal' } as const;
/** The question of a row: its text and buttons wrap inside the page's width. */
const ASK_STYLE = { display: 'flex', flexWrap: 'wrap', whiteSpace: 'normal', overflowWrap: 'anywhere', maxWidth: '100%' } as const;

function StageRow({ stage, sprint, onCommand, planPath, onOpen, importedDone, single, openMenu, setOpenMenu, marked, onRunMarked, binds, asks }: {
  stage: Stage;
  sprint: string;
  onCommand: (command: PersonCommand) => void;
  /** The plan of the phase that holds the stage; empty when none does. Its menu holds Open the stage in the plan. */
  planPath: string;
  onOpen: (path: string) => void;
  /** The stage of an imported sprint that is done: it reads imported, not seen run. */
  importedDone?: boolean;
  /** The run's mode is Single: the mouseover of a running stage says main works it alone. */
  single: boolean;
  /** The page's open pop-up menu and how this row sets it: a right click on the row or its ⋯ button opens the row's menu. */
  openMenu: string | null;
  setOpenMenu: (key: string | null) => void;
  /** The number of marked stages, the N of the run entry. */
  marked: number;
  /** What the top button does: asks, then sends run. */
  onRunMarked: () => void;
  /** The release word the page is bound to, when it names this sprint and stage: its menu holds the Release… entry. */
  binds: ReleaseBinding | null;
  asks: Asking;
}) {
  const args = { sprint, stage: stage.id };
  const menuKey = `stage/${sprint}/${stage.id}`;
  // A checkpoint whose audit is in a warning state reads hollow; its audit text is added to the mark's mouseover.
  const warned = stage.checkpoint !== '' && !!stage.audit && WARNING_STATES.includes(stage.audit.state);
  // the summary document of a reached checkpoint: a non-empty string opens it from the mark; null, absent or empty keeps the plain mark
  const summary: string | null = typeof stage.checkpointSummary === 'string' && stage.checkpointSummary !== '' ? stage.checkpointSummary : null;
  const reachedTitle = 'Its checkpoint: reached. Click to open its summary.' + (warned && stage.audit ? ` ${stage.audit.text}` : '');
  const checkpointTitle =`Ends in checkpoint ${stage.checkpoint}: audited before its release.` + (warned && stage.audit ? ` ${stage.audit.text}` : '');
  const barTitle = `${stage.bar.passed} of ${stage.bar.entered} steps passed` + (importedDone ? `. Read from the plan's files at import. jawata did not see these checks run.` : '');
  const findingsFile = stage.findings?.file ?? '';
  return (
    <li data-role="stage-row" data-stage-id={stage.id} data-marked={stage.mark ? 'true' : undefined}
      style={stage.mark ? { borderLeft: '3px solid #3794ff', background: 'rgba(55, 148, 255, 0.10)' } : undefined}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setOpenMenu(menuKey); }}>
      <div style={{ ...ROW_LINE, flexWrap: 'nowrap' }}>
      <span data-role="stage-id" title={stage.title !== '' ? stage.title : stage.id} style={NAME_CELL}>{stage.id}</span>{' '}
      <span style={{ ...STATE_CELL, flex: '0 0 auto' }}>
        {stage.mark && <span data-role="mark-state" title="Marked to be done." style={{ whiteSpace: 'nowrap' }}>to do</span>}
        {stage.running && <span data-role="running" title={single ? 'Single: main works alone and hires only reviewers and, on your release word, the release manager.' : 'An agent is working on this stage now.'}>running</span>}
        {!stage.mark && !stage.running && stage.bar.entered > 0 && stage.bar.passed === stage.bar.entered && <span data-role="done-state">done</span>}
        {stage.runEndsHere === true && <span data-role="run-ends-here" title="The marked stages end here: no release follows them in this run." style={{ whiteSpace: 'nowrap' }}>run ends here</span>}
      </span>
      {' '}
      <span data-role="bar" role="progressbar" aria-valuemin={0} aria-valuemax={stage.bar.entered} aria-valuenow={stage.bar.passed}
        data-running={stage.running ? 'true' : undefined} title={barTitle}>
        <span data-role="bar-track" style={{ display: 'inline-block', width: '3em', height: '0.6em', border: '1px solid currentColor', verticalAlign: 'middle' }}>
          <span data-role="bar-fill" style={{ display: 'block', height: '100%', background: 'currentColor', width: `${barPercent(stage.bar)}%`,
            ...(stage.running ? { backgroundImage: 'repeating-linear-gradient(45deg, rgba(255,255,255,0.35) 0 6px, transparent 6px 12px)', backgroundSize: '17px 17px' } : {}) }} />
        </span>
      </span>{' '}
      <span data-role="bar-count" style={COUNT_CELL}>{`${stage.bar.passed} of ${stage.bar.entered}`}</span>{' '}
      <span style={{ flex: 'none', display: 'inline-block', width: '1.2em', textAlign: 'center' }}>{stage.checkpoint !== '' && (summary !== null ? <span data-role="checkpoint-mark" role="button" tabIndex={0} style={{ cursor: 'pointer' }} title={reachedTitle}
          onClick={(e) => { e.stopPropagation(); onOpen(summary); }}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onOpen(summary); } }}>{warned ? '◇' : '◆'}</span>
          : <span data-role="checkpoint-mark" title={checkpointTitle}>{warned ? '◇' : '◆'}</span>)}</span>{' '}
      <RowMenu menuKey={menuKey} openMenu={openMenu} setOpenMenu={setOpenMenu} moreRole="stage-more" moreTitle="The stage's menu: its mark, its run and its release." menuRole="stage-menu">
        <MenuGroup label="asks jawata in the chat">
          {stage.mark && (
            <button type="button" data-role="run-marked-entry" title={`Starts the work on the ${marked} marked stages, once, in the chat. A stage you mark while it runs joins that run. Asks once more before it does.`} onClick={onRunMarked}>{`Run the marked stages (${marked}) → chat`}</button>
          )}
        </MenuGroup>
        <MenuGroup label="your decision, acts here">
          {binds !== null && binds.sprint === sprint && binds.stage === stage.id && (
            <button type="button" data-role="release-entry"
              title={`Your release word for R${stage.id}. It asks once more before it does anything; then the word is recorded with the time and the exact commits, and jawata releases.`}
              onClick={() => { asks.ask(menuKey, releaseQuestion(binds)); setOpenMenu(null); }}>Release…</button>
          )}
          {stage.checkpoint !== '' && stage.audit?.overridable === true && (
            <button type="button" data-role="skip-audit-entry" title="Marks this checkpoint audit skipped with your name and date, so your sign-off goes through. You are asked first."
              onClick={() => { asks.ask(menuKey, skipCheckpointQuestion(sprint, stage.id)); setOpenMenu(null); }}>Skip audit</button>
          )}
        </MenuGroup>
        <MenuGroup label="your mark, acts here">
          {stage.mark ? (
            <button type="button" data-role="unmark-entry" title={`Takes the mark off ${stage.id}.`} onClick={() => onCommand({ name: 'unmark', arguments: args })}>Unmark</button>
          ) : (
            <button type="button" data-role="mark-entry" title={`Marks ${stage.id} to be done. Marking only selects: nothing starts until you run the marked stages. The mark is kept in the engine's record of the plan, not in this view, so every editor shows the same mark.`} onClick={() => onCommand({ name: 'mark', arguments: args })}>Mark to be done</button>
          )}
        </MenuGroup>
        <MenuGroup label="its release">
          <button type="button" data-role="release-yes" data-current={stage.release.row ? 'true' : undefined} title={`${stage.id} is followed by a release of its own (R${stage.id}), which waits for your sign-off. Stages before it that have no release of their own ship with it.`} onClick={() => onCommand({ name: 'release_yes', arguments: args })}><span>{stage.release.row ? '●' : '○'}</span> Gets a release</button>
          <button type="button" data-role="release-no" data-current={stage.release.row ? undefined : 'true'} title={`${stage.id} gets no release of its own: its work ships with the next release in the plan, and the row R${stage.id} goes.`} onClick={() => onCommand({ name: 'release_no', arguments: args })}><span>{stage.release.row ? '○' : '●'}</span> No release</button>
        </MenuGroup>
        {planPath !== '' && (
          <button type="button" data-role="open-stage-plan-entry" title="Opens the plan of this stage's phase in the editor."
            onClick={() => { setOpenMenu(null); onOpen(planPath); }}>Open the stage in the plan</button>
        )}
        {stage.findings && (
          <button type="button" data-role="open-stage-findings-entry" title="Opens the findings of this stage in the editor."
            onClick={() => { setOpenMenu(null); onOpen(findingsFile); }}>{`Open its findings (${stage.findings.count})`}</button>
        )}
      </RowMenu>
      </div>
      {stage.recordFindings && stage.recordFindings.length > 0 && (
        <div data-role="stage-record-findings">
          {stage.findingsBar && (
            <span data-role="findings-bar" title={`${stage.findingsBar.done} of ${stage.findingsBar.homed} findings seen live`}>{`findings ${stage.findingsBar.done} of ${stage.findingsBar.homed}`}</span>
          )}
          <ul data-role="stage-findings">
            {stage.recordFindings.map(f => (
              <FindingItem key={f.id} sprint={sprint} finding={f} onCommand={onCommand} />
            ))}
          </ul>
        </div>
      )}
      <Ask where={menuKey} asks={asks} />
    </li>
  );
}
