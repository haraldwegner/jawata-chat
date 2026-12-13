// The engine's project snapshot, format 1, as it is on the wire (ProjectSnapshot.java; '## Snapshot format 1' of 1.4-evidence.md).
// Every count and every state word is made by the engine: the page draws them and counts nothing itself.

export interface ProjectSnapshot {
  format: 1;
  fileState: string;
  pushState: PushState;
  plansFolder: string | null;
  sprints: Sprint[];
  releases: ReleaseRow[];
  waitingForYou: WaitingRow[];
  closed: ClosedEntry[];
  notInTheRecordYet: { count: number; plans: PlanRow[]; sprints?: FoundSprint[] };
  run: { chat: string | null; paused: boolean; mode: string };
  history: CommandEntry[];
  /** The stage the release word binds to, as the engine reports it; missing counts as null. */
  releaseWordBindsTo?: { sprint: string; stage: string } | null;
}

export interface PushState {
  state: string;
  reason: string;
  commit: string;
  /** The ISO instant of the last push; absent when the engine does not send it. */
  at?: string;
}

export interface Sprint {
  name: string;
  phases: PhaseRow[];
  stages: Stage[];
  /** Missing counts as "open" (the page's reading; the engine always sends it from the new shape on). */
  standing?: SprintStanding;
  /** The start-up document the sprint was cut from; inferred text, empty when none. */
  cutFrom?: string;
  /** The document names the principal could not parse ("never skipped"). */
  unread?: string[];
  /** The audits of an open or imported sprint; a closed sprint carries none. */
  audits?: AuditRow[];
}

/** The standing of a sprint in the record (Part 5 of the 28i R1.1 project-manager architecture). */
type SprintStanding = 'open' | 'imported' | 'closed';

/** The gate an audit reads (Part 2: RAW_SPEC, SPEC_PLAN, CHECKPOINT). */
export type AuditGate = 'RAW_SPEC' | 'SPEC_PLAN' | 'CHECKPOINT';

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
}

/** A sprint the plans folder holds but the record does not yet (notInTheRecordYet.sprints, Part 5). */
export interface FoundSprint {
  name: string;
  documents: { raw: string; brainstorm: string; spec: string; plan: string; design: string };
  stageCount: number;
  progress: { passed: number; entered: number };
  unread: string[];
}

/** The state word of an audit row on the page (design D19): what the audit of one step reads now. */
type AuditStateWord = 'signed' | 'refused' | 'missing' | 'otherVersion' | 'importedUnsigned' | 'imported' | 'overridden';

/** The audit row of one step (design D19): what the engine says of the audit, and whether the page offers Override. An absent or null audit reads as "no audit". */
export interface AuditState {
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
}

export interface PhaseRow {
  phase: string;
  state: 'NOT_STARTED' | 'IN_PROGRESS' | 'DONE';
  document: string;
  /** The audit of this phase (SPEC and PLAN); absent or null reads as "no audit". */
  audit?: AuditState | null;
  /** The reason this step is refused, in the person's words; absent or null reads as "no lock" (the step is open). */
  lock?: string | null;
  /** True when the phase names a document path whose file is not on disk; absent reads as false (an old snapshot has no field). */
  documentMissing?: boolean;
}

export interface Stage {
  id: string;
  order: number;
  title: string;
  origin: string;
  checkpoint: string;
  mark: boolean;
  release: { advice: boolean; reason: string; choice: 'yes' | 'no' | null; row: boolean };
  bar: { passed: number; entered: number };
  running: boolean;
  plans: PlanRow[];
  /** The audit of this stage's checkpoint, when it has one; absent or null reads as "no audit". */
  audit?: AuditState | null;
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
}

/** A waiting row: a sign-off of a phase of a sprint, or the approval of its plan (kind absent or 'release' is a release row). */
type WaitingRow = ReleaseRow | SignOffRow | ApprovePlanRow;

/** A waiting row that asks the person to sign off one phase of a sprint. */
interface SignOffRow {
  kind: 'signOff';
  sprint: string;
  phase: 'BRAINSTORM' | 'SPEC' | 'AUDIT' | 'SIGN_OFF' | 'DESIGN' | 'PLAN';
}

/** A waiting row that asks the person to approve the plan of a sprint. */
interface ApprovePlanRow {
  kind: 'approvePlan';
  sprint: string;
  phase: 'PLAN';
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
  | { name: 'mark' | 'unmark' | 'release_yes' | 'release_no' | 'remove_stage'; arguments: { sprint: string; stage: string } }
  | { name: 'approve_plan'; arguments: { sprint: string } }
  | { name: 'sign_off'; arguments: { sprint: string; phase: 'BRAINSTORM' | 'SPEC' | 'AUDIT' | 'SIGN_OFF' | 'DESIGN' | 'PLAN' } }
  | { name: 'close_plan'; arguments: { plan: string } }
  | { name: 'import_sprint' | 'close_sprint' | 'sign_import'; arguments: { sprint: string } }
  | { name: 'add_audit_from_file'; arguments: { sprint: string; gate: AuditGate; checkpoint: string; file: string; round: number } }
  /** Override a refused step (D18); `stage` is the stage id, given for the checkpoint step only. */
  | { name: 'override'; arguments: { sprint: string; step: 'spec' | 'plan' | 'checkpoint'; stage?: string } }
  | { name: 'run' };

/** The engine's answer to a command: applied, or refused with the reason. */
export type CommandResult = { ok: true } | { ok: false; refused: string };
