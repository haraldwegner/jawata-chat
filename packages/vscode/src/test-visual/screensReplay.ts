// The replay of the studio's answers through the extension's own router, for the window run only (F1b). Not imported by the shipped
// extension: src/extension.ts does not reach this folder. No vscode and no node import: the file system is an injected object.
import { SCREENS_ARG_KEYS } from '../host/screensArgKeys.js';

/** The file system the replay reads and writes through. */
export interface ReplayIo {
  readFile(file: string): string;
  listJsonFiles(folder: string): string[];
  makeDir(folder: string): void;
  writeFile(file: string, text: string): void;
}

/** A router: one function of positional arguments per call name; each may answer at once or as a promise. */
export type ReplayRouter = Record<string, ((...args: unknown[]) => unknown) | undefined>;

interface StudioEntry {
  source?: string;
  ok?: boolean;
  answer?: unknown;
  skipped?: string;
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The inputs of the call in the first fixture file (sorted by name) that holds calls.<name>; none is an empty object. */
function inputsOf(io: ReplayIo, folder: string, name: string): Record<string, unknown> {
  for (const file of [...io.listJsonFiles(folder)].sort()) {
    let parsed: { calls?: Record<string, { inputs?: Record<string, unknown> } | undefined> };
    try {
      parsed = JSON.parse(io.readFile(`${folder}/${file}`));
    } catch {
      continue;
    }
    const call = parsed.calls?.[name];
    if (call) {return call.inputs ?? {};}
  }
  return {};
}

/** The positional arguments of a call: its inputs in the order of SCREENS_ARG_KEYS, cut after the last key the inputs hold. */
function argsOf(io: ReplayIo, folder: string, name: string): unknown[] {
  const keys = SCREENS_ARG_KEYS[name] ?? [];
  const inputs = inputsOf(io, folder, name);
  let last = -1;
  keys.forEach((k, i) => {
    if (Object.prototype.hasOwnProperty.call(inputs, k)) {last = i;}
  });
  return keys.slice(0, last + 1).map((k) => inputs[k]);
}

/**
 * Calls every name of the studio's answers through the router and writes the answers, in the recorder's shape, once: the entries
 * already in the recorder file stay. A skipped call is written as skipped and not sent; a call that is rejected, throws or has no
 * router function is written as not ok with its error.
 */
export async function replayStudioCalls(
  router: ReplayRouter,
  studioAnswersText: string,
  fixturesFolder: string,
  recordFile: string,
  io: ReplayIo,
): Promise<void> {
  const studio = JSON.parse(studioAnswersText) as Record<string, StudioEntry>;
  let existing: Record<string, unknown> = {};
  try {
    existing = JSON.parse(io.readFile(recordFile)) as Record<string, unknown>;
  } catch {
    existing = {};
  }
  const out: Record<string, unknown> = { ...existing };
  for (const name of Object.keys(studio)) {
    const entry = studio[name] ?? {};
    const source = entry.source ?? 'studio';
    if (entry.skipped !== undefined) {
      out[name] = { source, ok: false, skipped: entry.skipped };
      continue;
    }
    const fn = router[name];
    if (typeof fn !== 'function') {
      out[name] = { source, ok: false, error: `no router function for ${name}` };
      continue;
    }
    try {
      const answer = await fn(...argsOf(io, fixturesFolder, name));
      out[name] = { source, ok: true, answer };
    } catch (e) {
      out[name] = { source, ok: false, error: messageOf(e) };
    }
  }
  const folder = recordFile.slice(0, recordFile.lastIndexOf('/'));
  io.makeDir(folder);
  io.writeFile(recordFile, JSON.stringify(out, null, 2));
}
