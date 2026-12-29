// The wire check of the engine's project snapshot (format 2, ProjectSnapshot.java FORMAT 2). A value that does not hold every key of the
// format, with the type the format states, is refused: the page then shows nothing rather than a half-read record.
// Format 2 requires: at the top fileNote and orders (rows id, kind, state, words, waits, withdrawable); on a sprint documentSteps (rows documentStep,
// state, document, documentMissing; audit and lock when present), phases (his phases: name, plan, approved), deliverables and unplaced; on a stage its phase;
// on a found sprint unplaced, phases and deliverables; on a waiting signOff or approvePlan row its documentStep. Also format 2: `marks` is an
// array whose every row has a text path, a mark of the five words, a text meaning and a boolean propagate (a snapshot lacking marks is refused).
// Accepted now: the format 2 keys; the optional additive keys of the project-manager shape (Part 5) when present, each checked for its type:
// a sprint's standing (open | imported | closed, absent reads as open), cutFrom, unread and audits; an audit's kind, gate, verdict, hireId or file
// (by kind), counts and signedAt; notInTheRecordYet.sprints with each found sprint's name, documents, stageCount, progress and unread. A field that
// is absent is accepted.
// Also accepted, when present: a document step row's audit (an AuditState, or null) and lock (text, or null), and a stage row's audit (an AuditState,
// or null). An AuditState needs its state word of the seven, text for text and against, file and hireId null or text, round null or a number,
// and overridable as a boolean. An audit row's awaitsSignature, a boolean, is required. The engine's orderWords, when present, is a record of the words of each order kind (IMPORT, STARTUP_DOCUMENT,
// RELEASE as text, PHASES as rows of sprint and words); an absent orderWords is accepted.
// notAttachedPlans, when present, is an array whose every row has text planId and text name; an absent one is accepted.
import type { ProjectSnapshot } from './types.js';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isWholeCount = (v: unknown): boolean => typeof v === 'number' && Number.isInteger(v) && v >= 0;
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

/** A findings object: a whole count not below least and a text file. Callers accept an absent key and refuse a null one. */
function isFindings(v: unknown, least: number): boolean {
  return isRecord(v) && typeof v.count === 'number' && Number.isInteger(v.count) && v.count >= least && isText(v.file);
}

function isStage(v: unknown): boolean {
  return isRecord(v) && isText(v.id) && isNumber(v.order) && isText(v.title) && isText(v.origin) && isText(v.checkpoint)
    && typeof v.mark === 'boolean' && isText(v.phase) && isRecord(v.release) && isRecord(v.bar) && isNumber(v.bar.passed) && isNumber(v.bar.entered)
    && typeof v.running === 'boolean' && Array.isArray(v.plans) && v.plans.every(isPlan)
    && (v.audit === undefined || v.audit === null || isAuditState(v.audit))
  && (v.checkpointSummary === undefined || v.checkpointSummary === null || typeof v.checkpointSummary === 'string')
    && (v.serves === undefined || (isRecord(v.serves) && (v.serves.deliverable === null || isText(v.serves.deliverable)) && typeof v.serves.fix === 'boolean'))
    && (v.findings === undefined || isFindings(v.findings, 1))
    && (v.runEndsHere === undefined || typeof v.runEndsHere === 'boolean')
    && (v.recordFindings === undefined || (Array.isArray(v.recordFindings) && v.recordFindings.every(isFinding)))
    && (v.findingsBar === undefined || (isRecord(v.findingsBar) && isNumber(v.findingsBar.done) && isNumber(v.findingsBar.homed)));
}

/** A finding (the engine's): id, sourceSeat, sourceKind, text and enteredAt as text, state one of OPEN, BUILT, SEEN_LIVE. */
function isFinding(v: unknown): boolean {
  return isRecord(v) && isText(v.id) && isText(v.sourceSeat) && isText(v.sourceKind) && isText(v.text) && isText(v.enteredAt)
    && oneOf(['OPEN', 'BUILT', 'SEEN_LIVE'])(v.state);
}

const PROGRESS_ROWS = ['deliverable', 'fixes', 'unplaced', 'release'];
const isNumberOrNull = (v: unknown): boolean => v === null || isNumber(v);
const isTextOrNull = (v: unknown): boolean => v === null || isText(v);

/** A progress row of a sprint (PM12): one of the four row words, text name and said, numbers passed and total, percent, changedAt and changedBy null or typed, stages a list of text. */
function isProgressRow(v: unknown): boolean {
  return isRecord(v) && oneOf(PROGRESS_ROWS)(v.row) && isText(v.name) && isText(v.said) && isNumber(v.passed) && isNumber(v.total)
    && isNumberOrNull(v.percent) && isTextOrNull(v.changedAt) && isNumberOrNull(v.changedBy) && isTextList(v.stages)
    && (v.releaseState === undefined || isReleaseState(v.releaseState));
}

/** The release row's state word: released, waits for you, or after a stage with at least one character after the word after. */
function isReleaseState(v: unknown): boolean {
  return v === 'released' || v === 'waits for you' || (typeof v === 'string' && v.startsWith('after ') && v.length > 'after '.length);
}

/** The whole of a sprint's progress (PM12). */
function isProgressWhole(v: unknown): boolean {
  return isRecord(v) && isNumber(v.passed) && isNumber(v.total) && isNumberOrNull(v.percent) && isTextOrNull(v.changedAt)
    && isNumberOrNull(v.changedBy) && isText(v.said);
}

/** An audit row (Part 5): kind decides which source key must be text; an absent or wrong-typed key is refused. */
function isAudit(v: unknown): boolean {
  if (!isRecord(v) || !isText(v.id) || !oneOf(GATES)(v.gate) || !isText(v.checkpoint) || !isNumber(v.round)
    || !oneOf(VERDICTS)(v.verdict) || !oneOf(KINDS)(v.kind) || !isText(v.baseline) || !isText(v.audited)
    || typeof v.counts !== 'boolean' || !(v.signedAt === null || isText(v.signedAt)) || typeof v.awaitsSignature !== 'boolean') {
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

/** A document step row (format 2): the step, its state and document as text, documentMissing a boolean; the audit an AuditState or null and the lock text or null when present. */
function isDocumentStepRow(v: unknown): boolean {
  if (!isRecord(v) || !isText(v.documentStep) || !isText(v.state) || !isText(v.document) || typeof v.documentMissing !== 'boolean') { return false; }
  if (v.audit !== undefined && v.audit !== null && !isAuditState(v.audit)) { return false; }
  return v.lock === undefined || v.lock === null || isText(v.lock);
}

/** One of his phases: name and plan as text; approved a boolean on a sprint of the record, and a found sprint's phases carry none. */
const isHisPhase = (withApproval: boolean) => (v: unknown): boolean =>
  isRecord(v) && isText(v.name) && isText(v.plan) && (withApproval ? typeof v.approved === 'boolean' : v.approved === undefined || typeof v.approved === 'boolean');

/** An order row (format 2): id, kind, state, words and waits as text, withdrawable a boolean. */
function isOrder(v: unknown): boolean {
  return isRecord(v) && isText(v.id) && isText(v.kind) && isText(v.state) && isText(v.words) && isText(v.waits) && typeof v.withdrawable === 'boolean';
}

/** A waiting row: a signOff row holds its documentStep, an approvePlan row its documentStep (and phase and reason as text when present); any other row is a release row. */
/** The two words a waiting row may carry (gateWord, needWord): absent is accepted, and a present one must be text. */
const optionalWords = (v: Record<string, unknown>): boolean =>
  (v.gateWord === undefined || isText(v.gateWord)) && (v.needWord === undefined || isText(v.needWord));

/** A waiting row: a signOff row holds its documentStep, an approvePlan row its documentStep (and phase and reason as text when present), a decisions row its sprint and documentStep; any other row is a release row. */
function isWaitingRow(v: unknown): boolean {
  if (!isRecord(v)) { return false; }
  if (v.kind === 'signOff') { return isText(v.sprint) && isText(v.documentStep) && optionalWords(v); }
  if (v.kind === 'approvePlan') {
    return isText(v.sprint) && isText(v.documentStep) && (v.phase === undefined || isText(v.phase)) && (v.reason === undefined || isText(v.reason))
      && optionalWords(v);
  }
  if (v.kind === 'decisions') { return isText(v.sprint) && isText(v.documentStep) && optionalWords(v); }
  if (v.kind === 'showstopper') {
    return isText(v.sprint) && isText(v.id) && (v.stage === null || isText(v.stage)) && (v.documentStep === null || isText(v.documentStep))
      && isRecord(v.step) && isText(v.step.gate) && isText(v.step.checkpoint) && (v.step.phase === undefined || v.step.phase === null || isText(v.step.phase))
      && typeof v.rounds === 'number' && isText(v.watch) && isText(v.requirement) && typeof v.noErrorFound === 'boolean' && isText(v.said)
      && Array.isArray(v.choices) && v.choices.every(c => isRecord(c) && typeof c.index === 'number' && isText(c.label) && isText(c.means) && isText(c.kind))
      && optionalWords(v);
  }
  if (v.kind === 'seeLive') {
    return isText(v.sprint) && isText(v.stage) && isText(v.finding) && isText(v.text);
  }
  return true;
}

/** A sprint: the format 2 keys, and each present optional key with its type. An absent standing is accepted (it reads as open). */
function isSprint(v: unknown): boolean {
  if (!isRecord(v) || !isText(v.name) || !Array.isArray(v.documentSteps) || !v.documentSteps.every(isDocumentStepRow)
    || !Array.isArray(v.phases) || !v.phases.every(isHisPhase(true)) || !isTextList(v.deliverables) || !isTextList(v.unplaced)
    || !Array.isArray(v.stages) || !v.stages.every(isStage)) {
    return false;
  }
  if (v.standing !== undefined && !oneOf(STANDINGS)(v.standing)) { return false; }
  if (v.cutFrom !== undefined && !isText(v.cutFrom)) { return false; }
  // the state phrase: any string, the empty string included (it draws nothing); an absent key is accepted
  if (v.statePhrase !== undefined && typeof v.statePhrase !== 'string') { return false; }
  if (v.unread !== undefined && !isTextList(v.unread)) { return false; }
  if (v.otherHeadings !== undefined && !isWholeCount(v.otherHeadings)) { return false; }
  if (v.findings !== undefined && !isFindings(v.findings, 0)) { return false; }
  if (v.stagesDone !== undefined && !isWholeCount(v.stagesDone)) { return false; }
  if (v.stagesTotal !== undefined && !isWholeCount(v.stagesTotal)) { return false; }
  if (v.additions !== undefined && !isWholeCount(v.additions)) { return false; }
  if (v.audits !== undefined && !(Array.isArray(v.audits) && v.audits.every(isAudit))) { return false; }
  if (v.progress !== undefined && !(Array.isArray(v.progress) && v.progress.every(isProgressRow))) { return false; }
  if (v.whole !== undefined && !isProgressWhole(v.whole)) { return false; }
  return true;
}

/** A found sprint (notInTheRecordYet.sprints, Part 5): name, documents of text, stageCount, progress and unread. */
function isFoundSprint(v: unknown): boolean {
  return isRecord(v) && isText(v.name) && isRecord(v.documents)
    && ['raw', 'brainstorm', 'spec', 'plan', 'design'].every(k => isText((v.documents as Record<string, unknown>)[k]))
    && isNumber(v.stageCount) && isRecord(v.progress) && isNumber(v.progress.passed) && isNumber(v.progress.entered)
    && isTextList(v.unread) && isTextList(v.unplaced) && Array.isArray(v.phases) && v.phases.every(isHisPhase(false)) && isTextList(v.deliverables);
}

/** notInTheRecordYet: count and plans as format 1 states them; sprints is optional, and when present each entry is a found sprint. */
function isNotInTheRecord(v: unknown): boolean {
  if (!isRecord(v)) { return false; }
  if (v.sprints !== undefined && !(Array.isArray(v.sprints) && v.sprints.every(isFoundSprint))) { return false; }
  return true;
}

/** notAttachedPlans: absent is accepted; present, an array whose every row has text planId and text name. */
function isNotAttachedPlans(v: unknown): boolean {
  return v === undefined || (Array.isArray(v) && v.every(row => isRecord(row) && isText(row.planId) && isText(row.name)));
}

/** Whether a wire value is a format 2 project snapshot: the number 2, and every key of the format with its type. */
export function isProjectSnapshot(value: unknown): value is ProjectSnapshot {
  if (formatOf(value) !== 2 || !isRecord(value)) { return false; }
  return isText(value.fileState) && isText(value.fileNote) && isRecord(value.pushState) && (value.pushState.retry === undefined || typeof value.pushState.retry === 'boolean') && (value.plansFolder === null || isText(value.plansFolder))
    && Array.isArray(value.sprints) && value.sprints.every(isSprint)
    && Array.isArray(value.releases) && Array.isArray(value.waitingForYou) && value.waitingForYou.every(isWaitingRow) && Array.isArray(value.closed)
    && isNotInTheRecord(value.notInTheRecordYet) && Array.isArray(value.orders) && value.orders.every(isOrder)
    && isRecord(value.run) && Array.isArray(value.history) && isReleaseWordBinding(value.releaseWordBindsTo)
    && Array.isArray(value.marks) && value.marks.every(isPathMark) && isOrderWords(value.orderWords)
    && isRefreshState(value.refresh) && isNotAttachedPlans(value.notAttachedPlans);
}

/** The engine's refresh: absent or null, or a record whose order is text and whose state is exactly waiting or running. */
function isRefreshState(v: unknown): boolean {
  return v === undefined || v === null || (isRecord(v) && isText(v.order) && (v.state === 'waiting' || v.state === 'running'));
}

/** The engine's orderWords, when present: a record whose IMPORT, STARTUP_DOCUMENT and RELEASE, when present, are text, and whose PHASES, when present, is an array of records with text sprint and words. */
function isOrderWords(v: unknown): boolean {
  if (v === undefined) { return true; }
  if (!isRecord(v)) { return false; }
  for (const key of ['IMPORT', 'STARTUP_DOCUMENT', 'RELEASE', 'REFRESH', 'SETUP', 'CUT_AGAIN'] as const) {
    if (v[key] !== undefined && !isText(v[key])) { return false; }
  }
  if (v.PHASES !== undefined && !(Array.isArray(v.PHASES) && v.PHASES.every(r => isRecord(r) && isText(r.sprint) && isText(r.words)))) { return false; }
  return true;
}

const MARK_WORDS = ['REFUSED', 'WAITS', 'RUNNING', 'BREAK', 'DONE'];

/** One mark row: a text path, one of the five mark words, a text meaning and a boolean propagate. */
function isPathMark(v: unknown): boolean {
  return isRecord(v) && isText(v.path) && oneOf(MARK_WORDS)(v.mark) && isText(v.meaning) && typeof v.propagate === 'boolean';
}

/** The engine's releaseWordBindsTo: absent or null, or a record whose sprint and stage are both text; anything else is refused. */
function isReleaseWordBinding(v: unknown): boolean {
  if (v === undefined || v === null) { return true; }
  if (!isRecord(v) || !isText(v.sprint) || !isText(v.stage)) { return false; }
  if (v.ships !== undefined && !isTextList(v.ships)) { return false; }
  if (v.checkpoints !== undefined && !(Array.isArray(v.checkpoints)
    && v.checkpoints.every(c => isRecord(c) && isText(c.stage) && isText(c.checkpoint) && typeof c.passed === 'boolean'))) { return false; }
  if (v.checksPassed !== undefined && !isWholeCount(v.checksPassed)) { return false; }
  if (v.checksEntered !== undefined && !isWholeCount(v.checksEntered)) { return false; }
  return true;
}
