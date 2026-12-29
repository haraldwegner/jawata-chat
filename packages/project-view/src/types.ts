// The engine's project snapshot, format 2, as it is on the wire (ProjectSnapshot.java, FORMAT 2 and of(...)).
// Every count and every state word is made by the engine: the page draws them and counts nothing itself.

export interface ProjectSnapshot {
  format: 2;
  fileState: string;
  /** What the engine says of the record's file, in words; "none" when it has nothing to say. */
  fileNote: string;
  pushState: PushState;
  plansFolder: string | null;
  sprints: Sprint[];
  releases: ReleaseRow[];
  waitingForYou: WaitingRow[];
  closed: ClosedEntry[];
  notInTheRecordYet: { count: number; plans: PlanRow[]; sprints?: FoundSprint[] };
  /** The engine's list of the plans that name no stage, so no bar counts them. */
  notAttachedPlans?: NotAttachedPlan[];
  /** The orders, oldest first. */
  orders: OrderRow[];
  run: { chat: string | null; paused: boolean; mode: string };
  history: CommandEntry[];
  /** The stage the release word binds to, as the engine reports it; missing counts as null. */
  releaseWordBindsTo?: ReleaseBinding | null;
  /** The words the engine writes for each kind of order, for the mouseover of the entry that gives that order. */
  orderWords?: OrderWords;
  /** The refresh order, when one waits or is in work; null when none; missing counts as null. */
  refresh?: RefreshState | null;
  /** The per-path marks the engine writes (PathMarks): one row per path that carries a mark. */
  marks: PathMark[];
}

/** The folder chooser's answer: the folder the person chose, and, when the engine refused to move the record there at once, its reason. */
export interface PlansFolderAnswer {
  path: string;
  refusal: string | null;
}

/** The five words of a path mark (the engine's PathMarks). */
export type PathMarkWord = 'REFUSED' | 'WAITS' | 'RUNNING' | 'BREAK' | 'DONE';

/** One row of the snapshot's `marks`: the path, its mark word, the sentence the mouseover shows, and whether the mark propagates to its parents. */
export interface PathMark {
  path: string;
  mark: PathMarkWord;
  meaning: string;
  propagate: boolean;
}

/** The stage the release word binds to, with the engine's sentence parts for the release question: the ships, the checkpoints, and the checks counted. */
export interface ReleaseBinding {
  sprint: string;
  stage: string;
  /** The stage ids the release ships, in order; absent or empty draws no sub-line. */
  ships?: string[];
  /** One entry per shipped stage that has a checkpoint. */
  checkpoints?: { stage: string; checkpoint: string; passed: boolean }[];
  /** The checks passed, counted by the engine. */
  checksPassed?: number;
  /** The checks entered, counted by the engine. */
  checksEntered?: number;
}

export interface PushState {
  state: string;
  reason: string;
  commit: string;
  /** The ISO instant of the last push; absent when the engine does not send it. */
  at?: string;
  /** True only for a push git refused; absent reads as false. */
  retry?: boolean;
}

/** The refresh order the engine reports: its text and whether it still waits or is in work. */
interface RefreshState {
  order: string;
  state: 'waiting' | 'running';
}

/** The engine's words for each kind of order: IMPORT, STARTUP_DOCUMENT, RELEASE and REFRESH, and for PHASES one row per sprint. */
interface OrderWords {
  REFRESH?: string;
  IMPORT?: string;
  STARTUP_DOCUMENT?: string;
  RELEASE?: string;
  SETUP?: string;
  CUT_AGAIN?: string;
  PHASES?: { sprint: string; words: string }[];
}

/** The kinds of order the person may give (the engine's Order.Kind). */
export type OrderKind = 'RELEASE' | 'IMPORT' | 'STARTUP_DOCUMENT' | 'PHASES' | 'DECISION' | 'REFRESH' | 'SETUP' | 'CUT_AGAIN';

/** How far an order has got (the engine's Order.State). */
type OrderState = 'WAITING' | 'OPEN' | 'USED' | 'ENDED';

/** One order of the engine: its words, why it waits when it does (empty when it does not), and whether the person can withdraw it. */
export interface OrderRow {
  id: string;
  kind: OrderKind;
  state: OrderState;
  words: string;
  waits: string;
  withdrawable: boolean;
}

/** The six document steps of a sprint (the engine's DocumentStep). */
export type DocumentStepName = 'BRAINSTORM' | 'SPEC' | 'AUDIT' | 'SIGN_OFF' | 'DESIGN' | 'PLAN';

/** One of the person's phases of a sprint: its name, its plan document (empty when the sprint's plan holds its stages), and whether that plan is approved. */
export interface HisPhaseRow {
  name: string;
  plan: string;
  /** Sent on a sprint of the record; a found sprint's phases carry no approval. */
  approved?: boolean;
}

export interface Sprint {
  /** The findings ledger of the sprint: its data row count and the file's absolute path. Absent when the sprint has no ledger file. */
  findings?: { count: number; file: string };
  /** The engine's state phrase of the sprint: what it waits at ('back at its brainstorm', 'spec not signed off', ...), drawn in its head; '' or absent draws nothing. */
  statePhrase?: string;
  /** The engine's step of the sprint's state: one of BRAINSTORM, SPEC, AUDIT, SIGN_OFF, DESIGN, PLAN, or null when the sprint is CLOSED or all its steps are DONE; the engine sends it on every sprint row. The phrase's tone reads it. */
  stateStep?: DocumentStepName | null;
  name: string;
  /** The document steps of the sprint, in the engine's order. */
  documentSteps: DocumentStepRow[];
  /** His phases of the sprint. */
  phases: HisPhaseRow[];
  deliverables: string[];
  unplaced: string[];
  stages: Stage[];
  /** Missing counts as "open" (the page's reading; the engine always sends it from the new shape on). */
  standing?: SprintStanding;
  /** The start-up document the sprint was cut from; inferred text, empty when none. */
  cutFrom?: string;
  /** The document names the principal could not parse ("never skipped"). */
  unread?: string[];
  /** The count of the plan's headings that are no stage, counted by the engine; absent reads as 0. */
  otherHeadings?: number;
  /** The stages closed or released the engine counts, of the stages the plan names; absent reads as no count. */
  stagesDone?: number;
  /** The stages the plan names, as the engine counts them; absent reads as no count. */
  stagesTotal?: number;
  /** The count of additions made to the raw document after the spec's sign-off, as the engine counts them; absent reads as 0. */
  additions?: number;
  /** The audits of an open or imported sprint; a closed sprint carries none. */
  audits?: AuditRow[];
  /** The progress rows of the sprint in the engine's order (deliverables, fixes, not placed, release); absent reads as none. */
  progress?: ProgressRow[];
  /** The sprint's whole, counted by the engine over all its steps; absent reads as none. */
  whole?: ProgressWhole;
}

/** One progress row of a sprint (PM12): the engine's counts, its percent (null when the total is 0) and its sentence for the bar's mouseover. */
interface ProgressRow {
  row: 'deliverable' | 'fixes' | 'unplaced' | 'release';
  name: string;
  passed: number;
  total: number;
  percent: number | null;
  changedAt: string | null;
  changedBy: number | null;
  said: string;
  stages: string[];
  /** The release row's state word the engine sends: released, after a stage id, or waits for you; absent on every other row. */
  releaseState?: string;
}

/** The whole of a sprint's progress (PM12), counted by the engine. */
export interface ProgressWhole {
  passed: number;
  total: number;
  percent: number | null;
  changedAt: string | null;
  changedBy: number | null;
  said: string;
}

/** The standing of a sprint in the record (Part 5 of the 28i R1.1 project-manager architecture). */
type SprintStanding = 'open' | 'imported' | 'closed';

/** The gate an audit reads (Part 2: RAW_SPEC, SPEC_PLAN, CHECKPOINT). */
type AuditGate = 'RAW_SPEC' | 'SPEC_PLAN' | 'CHECKPOINT';

/** The verdict an audit reads from its text (Part 2). */
type AuditVerdict = 'SIGN_OFF' | 'REFUSE' | 'NONE';

/** One audit of a sprint: a hire's audit, or an audit imported from a file (Part 5 shape). */
export interface AuditRow {
  id: string;
  gate: AuditGate;
  checkpoint: string;
  round: number;
  verdict: AuditVerdict;
  kind: 'hire' | 'imported';
  /** Required when kind is "hire". */
  hireId?: string | null;
  /** Required when kind is "imported". */
  file?: string | null;
  baseline: string;
  audited: string;
  counts: boolean;
  signedAt: string | null;
  /** Written by the engine: true for exactly the imported audits that await the person's signature; the page asks its sign-off question for those rows. */
  awaitsSignature: boolean;
}

/** A plan that names no stage: its id, and its name (empty when it has none). */
export interface NotAttachedPlan { planId: string; name: string }

/** A sprint the plans folder holds but the record does not yet (notInTheRecordYet.sprints, Part 5). */
export interface FoundSprint {
  name: string;
  documents: { raw: string; brainstorm: string; spec: string; plan: string; design: string };
  stageCount: number;
  progress: { passed: number; entered: number };
  unread: string[];
  /** The count of the plan's headings that are no stage, counted by the engine; absent reads as 0. */
  otherHeadings?: number;
  unplaced: string[];
  phases: HisPhaseRow[];
  deliverables: string[];
}

/** The state word of an audit row on the page (design D19): what the audit of one step reads now. */
type AuditStateWord = 'signed' | 'refused' | 'missing' | 'otherVersion' | 'importedUnsigned' | 'imported' | 'overridden';

/** The audit row of one step (design D19): what the engine says of the audit, and whether the page offers Override. An absent or null audit reads as "no audit". */
interface AuditState {
  state: AuditStateWord;
  /** The engine's words, shown as they are. */
  text: string;
  /** The baseline the audit read, as "<baseline path> at <sha12>". */
  against: string;
  /** The imported file, for an audit imported from a file; otherwise null. */
  file: string | null;
  /** The hire that made the audit, or null. */
  hireId: string | null;
  /** The audit's round, or null. */
  round: number | null;
  /** Whether the row offers the Override command. */
  overridable: boolean;
  /** The override record when the audit was skipped; absent or null reads as not skipped. */
  skipped?: { words: string; at: string; how: 'VIEW' | 'TYPED_WORD' | 'CHAT' | 'IMPORT' } | null;
}

export interface SignOffEntry {
  /** The ISO-8601 instant the sign-off was written. */
  at: string;
  /** His words, verbatim; empty for his click in the dashboard. */
  words: string;
  /** How it was given: VIEW (his click), CHAT (typed in the chat) or FILE (a line taken from a file). */
  way: 'VIEW' | 'CHAT' | 'FILE';
  /** The document that was signed. */
  document: string;
  /** The commit that held the document at signing. */
  commit: string;
  /** The sha256 of the document's bytes at signing. */
  sha256: string;
}

export interface DocumentStepRow {
  documentStep: DocumentStepName;
  state: 'NOT_STARTED' | 'IN_PROGRESS' | 'DONE';
  document: string;
  /** The audit of this step (SPEC and PLAN); absent or null reads as "no audit". */
  audit?: AuditState | null;
  /** The reason this step is refused, in the person's words; absent or null reads as "no lock" (the step is open). */
  lock?: string | null;
  /** True when the step names a document path whose file is not on disk. */
  documentMissing: boolean;
  /** The sign-offs of this step, oldest first; the last governs; absent reads as none. */
  entries?: SignOffEntry[];
}

export interface Stage {
  /** The findings homed in the stage: their count (at least 1) and the sprint's ledger file. Absent when no finding is homed here. */
  findings?: { count: number; file: string };
  id: string;
  order: number;
  title: string;
  origin: string;
  checkpoint: string;
  mark: boolean;
  /** The phase of his that holds the stage; empty when none does. */
  phase: string;
  release: { advice: boolean; reason: string; choice: 'yes' | 'no' | null; row: boolean };
  bar: { passed: number; entered: number };
  running: boolean;
  plans: PlanRow[];
  /** The audit of this stage's checkpoint, when it has one; absent or null reads as "no audit". */
  audit?: AuditState | null;
  /** The absolute path of the summary document of a reached checkpoint, or null (also absent) when the checkpoint is not reached or has no summary file; the mark of a reached stage opens it. */
  checkpointSummary?: string | null;
  /** The deliverable this stage serves (null when none) and whether it is a fix that rides along; absent reads as neither. */
  serves?: { deliverable: string | null; fix: boolean };
  /** The engine's sentence why the stage has no plan yet (null when an approved plan holds it); absent, null or empty draws nothing. */
  noPlan?: string | null;
  /** The engine's flag: true on at most one stage row, the last marked stage when no release row holds run stops here; the page draws "run ends here" on it. Absent in an older state. */
  runEndsHere?: boolean;
  /** The findings the engine's record holds for this stage (28i Stage 2), in the engine's order; absent or empty draws nothing. The key findings is the ledger count. */
  recordFindings?: Finding[];
  /** The engine's findings bar: done and homed counted by the engine; the page counts nothing itself. */
  findingsBar?: { done: number; homed: number };
}

/** A finding of a stage: its id, who entered it and how, its text, when it was entered, and its state word. */
export interface Finding {
  id: string;
  sourceSeat: string;
  sourceKind: string;
  text: string;
  enteredAt: string;
  state: 'OPEN' | 'BUILT' | 'SEEN_LIVE';
}

export interface PlanRow {
  id: string;
  name: string;
  passed: number;
  entered: number;
}

export interface ReleaseRow {
  /** Absent on a release row sent without a kind; 'release' when the engine sends one. */
  kind?: 'release';
  sprint: string;
  stage: string;
  state: 'ordered' | 'ready' | 'waiting';
  /** The engine's flag: true on at most one release row of the record, the first release row at or after the first marked stage it ships or follows; false on every other release row, and on all when no stage is marked. The page draws 'run stops here' on the sprint's progress release row that lists this stage. Absent in an older state. */
  runStopsHere?: boolean;
}

/** A waiting row: a sign-off of a document step of a sprint, or the approval of its plan (kind absent or 'release' is a release row). */
type WaitingRow = ReleaseRow | SignOffRow | ApprovePlanRow | ShowstopperRow | DecisionsRow | SeeLiveRow;

/** A waiting row that asks the person to see a finding live: drawn as See live, with no button. */
interface SeeLiveRow {
  kind: 'seeLive';
  sprint: string;
  stage: string;
  finding: string;
  text: string;
}

/** One choice of a showstopper: its 0-based index as the engine sent it, its label, what it means, and whether it is an ORDER or an OVERRIDE. */
interface ShowstopperChoice {
  index: number;
  label: string;
  means: string;
  kind: string;
}

/** A waiting row for a showstopper: the engine's words (watch, requirement, said, the choices) are drawn as they are. */
interface ShowstopperRow {
  kind: 'showstopper';
  sprint: string;
  id: string;
  stage: string | null;
  documentStep: string | null;
  step: { gate: string; checkpoint: string; phase?: string | null };
  rounds: number;
  watch: string;
  requirement: string;
  noErrorFound: boolean;
  said: string;
  choices: ShowstopperChoice[];
  /** The gate's word the row is drawn with (Brainstorm, Spec, Plan or Checkpoint <name>); absent on an older snapshot. */
  gateWord?: string;
  /** The need's word the row is drawn with (here 'stopped'); absent on an older snapshot. */
  needWord?: string;
}

/** A waiting row that asks the person to sign off one document step of a sprint. */
interface SignOffRow {
  kind: 'signOff';
  sprint: string;
  documentStep: DocumentStepName;
  /** The gate's word the row is drawn with (Spec, Plan, Brainstorm or Checkpoint <name>); absent on an older snapshot. */
  gateWord?: string;
  /** The need's word the row is drawn with (here 'sign-off'); absent on an older snapshot. */
  needWord?: string;
}

/** A waiting row that asks the person to approve the plan of a sprint, or of one phase of his (then `phase` and `reason` are sent). */
interface ApprovePlanRow {
  kind: 'approvePlan';
  sprint: string;
  documentStep: 'PLAN';
  phase?: string;
  reason?: string;
  /** The gate's word the row is drawn with (here 'Plan'); absent on an older snapshot. */
  gateWord?: string;
  /** The need's word the row is drawn with (here 'plan approval'); absent on an older snapshot. */
  needWord?: string;
}

/** A waiting row that asks the person to make the decisions of a sprint's brainstorm; it is drawn `<sprint> · Brainstorm  decisions` and goes to the brainstorm row. */
interface DecisionsRow {
  kind: 'decisions';
  sprint: string;
  documentStep: string;
  /** The gate's word the row is drawn with (here 'Brainstorm'); absent on an older snapshot. */
  gateWord?: string;
  /** The need's word the row is drawn with (here 'decisions'); absent on an older snapshot. */
  needWord?: string;
}

export interface ClosedEntry {
  sprint: string;
  stage: string;
}

export interface CommandEntry {
  name: string;
  arguments: Record<string, unknown>;
  channel: string;
  at: string;
  hash: string;
}

/** The person's commands, as the engine's record names them (ProjectRecord#route). */
export type PersonCommand =
  /** His box on one stage, on one phase, or with neither on the whole sprint; a stage and a phase together the engine refuses. */
  | { name: 'mark' | 'unmark'; arguments: { sprint: string; stage: string } | { sprint: string; phase: string } | { sprint: string } }
  | { name: 'release_yes' | 'release_no' | 'remove_stage'; arguments: { sprint: string; stage: string } }
  | { name: 'approve_plan'; arguments: { sprint: string; phase?: string } }
  | { name: 'sign_off'; arguments: { sprint: string; documentStep: DocumentStepName } }
  | { name: 'close_plan'; arguments: { plan: string } }
  | { name: 'use_plans_folder'; arguments: { path: string } }
  | { name: 'start_sprint'; arguments: { document: string } }
  | { name: 'give_order'; arguments: { kind: OrderKind; subject: string } }
  | { name: 'withdraw_order'; arguments: { order: string } }
  | { name: 'import_sprint' | 'close_sprint'; arguments: { sprint: string } }
  | { name: 'add_audit_from_file'; arguments: { sprint: string; gate: AuditGate; checkpoint: string; file: string; round: number } }
  /** Override a refused step (D18); `stage` is the stage id, given for the checkpoint step only. */
  | { name: 'override'; arguments: { sprint: string; step: 'spec' | 'plan' | 'checkpoint'; stage?: string } }
  | { name: 'run' }
  | { name: 'retry_push' }
  | { name: 'decide'; arguments: { sprint: string; showstopper: string; choice: number } }
  /** His word that a finding was seen live, or that it is closed on his word (the engine refuses blank words). */
  | { name: 'finding_seen_live' | 'finding_close'; arguments: { sprint: string; finding: string; words: string } }
  /** His read-in of a findings ledger: the absolute paths of the ledger file and of the stages file. */
  | { name: 'finding_read_in'; arguments: { sprint: string; ledger: string; stages: string } };

/** The engine's answer to a command: applied, or refused with the reason. */
export type CommandResult = { ok: true; said?: string; sprintsLeftBehind?: number } | { ok: false; refused: string };
