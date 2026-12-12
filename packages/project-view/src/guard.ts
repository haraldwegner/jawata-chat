// The wire check of the engine's project snapshot (format 1, '## Snapshot format 1' of 1.4-evidence.md). A value that does not hold every key of the
// format, with the type the format states, is refused: the page then shows nothing rather than a half-read record.
import type { ProjectSnapshot } from './types.js';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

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
    && typeof v.running === 'boolean' && Array.isArray(v.plans) && v.plans.every(isPlan);
}

function isSprint(v: unknown): boolean {
  return isRecord(v) && isText(v.name) && Array.isArray(v.phases) && Array.isArray(v.stages) && v.stages.every(isStage);
}

/** Whether a wire value is a format 1 project snapshot: the number 1, and every key of the format with its type. */
export function isProjectSnapshot(value: unknown): value is ProjectSnapshot {
  if (formatOf(value) !== 1 || !isRecord(value)) { return false; }
  return isText(value.fileState) && isRecord(value.pushState) && (value.plansFolder === null || isText(value.plansFolder))
    && Array.isArray(value.sprints) && value.sprints.every(isSprint)
    && Array.isArray(value.releases) && Array.isArray(value.waitingForYou) && Array.isArray(value.closed)
    && isRecord(value.notInTheRecordYet) && isRecord(value.run) && Array.isArray(value.history) && isReleaseWordBinding(value.releaseWordBindsTo);
}

/** The engine's releaseWordBindsTo: absent or null, or a record whose sprint and stage are both text; anything else is refused. */
function isReleaseWordBinding(v: unknown): boolean {
  return v === undefined || v === null || (isRecord(v) && isText(v.sprint) && isText(v.stage));
}
