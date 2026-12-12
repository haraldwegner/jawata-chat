// The engine's project snapshot, format 1, as it is on the wire (ProjectSnapshot.java; '## Snapshot format 1' of 1.4-evidence.md).
// Every count and every state word is made by the engine: the page draws them and counts nothing itself.

export interface ProjectSnapshot {
  format: 1;
  fileState: string;
  pushState: PushState;
  plansFolder: string | null;
  sprints: Sprint[];
  releases: ReleaseRow[];
  waitingForYou: ReleaseRow[];
  closed: ClosedEntry[];
  notInTheRecordYet: { count: number; plans: PlanRow[] };
  run: { chat: string | null; paused: boolean; mode: string };
  history: CommandEntry[];
  /** The stage the release word binds to, as the engine reports it; missing counts as null. */
  releaseWordBindsTo?: { sprint: string; stage: string } | null;
}

export interface PushState {
  state: string;
  reason: string;
  commit: string;
}

export interface Sprint {
  name: string;
  phases: PhaseRow[];
  stages: Stage[];
}

export interface PhaseRow {
  phase: string;
  state: 'NOT_STARTED' | 'IN_PROGRESS' | 'DONE';
  document: string;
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
}

export interface PlanRow {
  id: string;
  name: string;
  passed: number;
  entered: number;
}

export interface ReleaseRow {
  sprint: string;
  stage: string;
  state: 'ordered' | 'ready' | 'waiting';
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
  | { name: 'run' };

/** The engine's answer to a command: applied, or refused with the reason. */
export type CommandResult = { ok: true } | { ok: false; refused: string };
