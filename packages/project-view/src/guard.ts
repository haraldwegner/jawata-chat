// The wire check of the engine's project snapshot (format 1, '## Snapshot format 1' of 1.4-evidence.md). A value that does not hold every key of the
// format, with the type the format states, is refused: the page then shows nothing rather than a half-read record.
// Accepted now: the format 1 keys; the optional additive keys of the project-manager shape (Part 5) when present, each checked for its type:
// a sprint's standing (open | imported | closed, absent reads as open), cutFrom, unread and audits; an audit's kind, gate, verdict, hireId or file
// (by kind), counts and signedAt; notInTheRecordYet.sprints with each found sprint's name, documents, stageCount, progress and unread. A field that
// is absent is accepted, so an old snapshot (engine fixtures 1 to 5, with or without the new keys) still passes.
// Also accepted, when present: a phase row's audit (an AuditState, or null) and lock (text, or null), and a stage row's audit (an AuditState, or
// null). An AuditState needs its state word of the seven, text for text and against, file and hireId null or text, round null or a number,
// and overridable as a boolean; a phase row that is not a record is accepted as before.
import type { ProjectSnapshot } from './types.js';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isTextList = (v: unknown): boolean => Array.isArray(v) && v.every(isText);
const oneOf = (values: readonly string[]) => (v: unknown): boolean => isText(v) && values.includes(v);

const STANDINGS = ['open', 'imported', 'closed'];
const GATES = ['RAW_SPEC', 'SPEC_PLAN', 'CHECKPOINT'];
const VERDICTS = ['SIGN_OFF', 'REFUSE', 'NONE'];
const KINDS = ['hire', 'imported'];
const AUDIT_STATES = ['signed', 'refused', 'missing', 'otherVersion', 'importedUnsigned', 'imported', 'overridden'];

/** The format number of a value, or null when the value holds none. */
export function formatOf(value: unknown): number | null {
  if (!isRecord(value)) { return null; }
  const format = value.format;
  return typeof format === 'number' && Number.isInteger(format) ? format : null;
}

function isPlan(v: unknown): boolean {
  return isRecord(v) && isText(v.id) && isText(v.name) && isNumber(v.passed) && isNumber(v.entered);
}

function isStage(v: unknown): boolean {
  return isRecord(v) && isText(v.id) && isNumber(v.order) && isText(v.title) && isText(v.origin) && isText(v.checkpoint)
    && typeof v.mark === 'boolean' && isRecord(v.release) && isRecord(v.bar) && isNumber(v.bar.passed) && isNumber(v.bar.entered)
    && typeof v.running === 'boolean' && Array.isArray(v.plans) && v.plans.every(isPlan)
    && (v.audit === undefined || v.audit === null || isAuditState(v.audit));
}

/** An audit row (Part 5): kind decides which source key must be text; an absent or wrong-typed key is refused. */
function isAudit(v: unknown): boolean {
  if (!isRecord(v) || !isText(v.id) || !oneOf(GATES)(v.gate) || !isText(v.checkpoint) || !isNumber(v.round)
    || !oneOf(VERDICTS)(v.verdict) || !oneOf(KINDS)(v.kind) || !isText(v.baseline) || !isText(v.audited)
    || typeof v.counts !== 'boolean' || !(v.signedAt === null || isText(v.signedAt))) {
    return false;
  }
  if (v.kind === 'hire') { return isText(v.hireId); }
  return isText(v.file);
}

/** An AuditState (design D19): the seven state words, text, against, file and hireId as text or null, round as a number or null, overridable a boolean. */
function isAuditState(v: unknown): boolean {
  return isRecord(v) && oneOf(AUDIT_STATES)(v.state) && isText(v.text) && isText(v.against)
    && (v.file === null || isText(v.file)) && (v.hireId === null || isText(v.hireId))
    && (v.round === null || isNumber(v.round)) && typeof v.overridable === 'boolean';
}

/** A phase row's audit and lock, when present: the audit an AuditState or null, the lock text or null. A row that is not a record is accepted as before. */
function isPhaseRow(v: unknown): boolean {
  if (!isRecord(v)) { return true; }
  if (v.audit !== undefined && v.audit !== null && !isAuditState(v.audit)) { return false; }
  return v.lock === undefined || v.lock === null || isText(v.lock);
}

/** A sprint: the format 1 keys, and each present new key with its type. An absent standing is accepted (it reads as open). */
function isSprint(v: unknown): boolean {
  if (!isRecord(v) || !isText(v.name) || !Array.isArray(v.phases) || !v.phases.every(isPhaseRow) || !Array.isArray(v.stages) || !v.stages.every(isStage)) {
    return false;
  }
  if (v.standing !== undefined && !oneOf(STANDINGS)(v.standing)) { return false; }
  if (v.cutFrom !== undefined && !isText(v.cutFrom)) { return false; }
  if (v.unread !== undefined && !isTextList(v.unread)) { return false; }
  if (v.audits !== undefined && !(Array.isArray(v.audits) && v.audits.every(isAudit))) { return false; }
  return true;
}

/** A found sprint (notInTheRecordYet.sprints, Part 5): name, documents of text, stageCount, progress and unread. */
function isFoundSprint(v: unknown): boolean {
  return isRecord(v) && isText(v.name) && isRecord(v.documents)
    && ['raw', 'brainstorm', 'spec', 'plan', 'design'].every(k => isText((v.documents as Record<string, unknown>)[k]))
    && isNumber(v.stageCount) && isRecord(v.progress) && isNumber(v.progress.passed) && isNumber(v.progress.entered)
    && isTextList(v.unread);
}

/** notInTheRecordYet: count and plans as format 1 states them; sprints is optional, and when present each entry is a found sprint. */
function isNotInTheRecord(v: unknown): boolean {
  if (!isRecord(v)) { return false; }
  if (v.sprints !== undefined && !(Array.isArray(v.sprints) && v.sprints.every(isFoundSprint))) { return false; }
  return true;
}

/** Whether a wire value is a format 1 project snapshot: the number 1, and every key of the format with its type. */
export function isProjectSnapshot(value: unknown): value is ProjectSnapshot {
  if (formatOf(value) !== 1 || !isRecord(value)) { return false; }
  return isText(value.fileState) && isRecord(value.pushState) && (value.plansFolder === null || isText(value.plansFolder))
    && Array.isArray(value.sprints) && value.sprints.every(isSprint)
    && Array.isArray(value.releases) && Array.isArray(value.waitingForYou) && Array.isArray(value.closed)
    && isNotInTheRecord(value.notInTheRecordYet) && isRecord(value.run) && Array.isArray(value.history) && isReleaseWordBinding(value.releaseWordBindsTo);
}

/** The engine's releaseWordBindsTo: absent or null, or a record whose sprint and stage are both text; anything else is refused. */
function isReleaseWordBinding(v: unknown): boolean {
  return v === undefined || v === null || (isRecord(v) && isText(v.sprint) && isText(v.stage));
}
