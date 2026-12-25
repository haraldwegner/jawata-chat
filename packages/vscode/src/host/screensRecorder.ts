// The recorder of the answers the screens receive (28l C4 fix, F1): it wraps the three owners and writes the answers file a live run compares.
// Plain TypeScript with type-only imports: no vscode, no node built-ins; the file system is reached through AnswersIo.
import type { Json } from '@jawata/screens-port';
import type { HostOwner, OwnerClient, ScreensOwners } from './screensAdapter';

export interface AnswersIo {
  makeDir(folder: string): void;
  writeFile(path: string, text: string): void;
}

export interface RecordedCall {
  source: 'engine' | 'studio' | 'host';
  ok: boolean;
  answer?: Json;
  error?: string;
}

export interface AnswerSink {
  record(name: string, entry: RecordedCall): void;
}

// The folder of a path, without node's path module (Windows and POSIX separators).
function folderOf(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  if (cut > 0) return path.slice(0, cut);
  return cut === 0 ? '/' : '.';
}

function messageOf(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}

// Keeps the latest entry of each call name and rewrites the whole file after every record. A failing io is dropped.
export function createAnswersFile(path: string, io: AnswersIo): AnswerSink {
  const map: Record<string, RecordedCall> = {};
  return {
    record(name, entry) {
      map[name] = entry;
      try {
        io.makeDir(folderOf(path));
        io.writeFile(path, JSON.stringify(map, null, 2) + '\n');
      } catch {
        // a recorder never changes what a screen receives
      }
    },
  };
}

function recordAsync(sink: AnswerSink, source: RecordedCall['source'], name: string, run: () => Promise<Json>): Promise<Json> {
  let pending: Promise<Json>;
  try {
    pending = run();
  } catch (e) {
    sink.record(name, { source, ok: false, error: messageOf(e) });
    throw e;
  }
  return pending.then(
    (answer) => {
      sink.record(name, { source, ok: true, answer });
      return answer;
    },
    (e: unknown) => {
      sink.record(name, { source, ok: false, error: messageOf(e) });
      throw e;
    },
  );
}

function recordNow(sink: AnswerSink, source: RecordedCall['source'], name: string, run: () => Json): Json {
  let answer: Json;
  try {
    answer = run();
  } catch (e) {
    sink.record(name, { source, ok: false, error: messageOf(e) });
    throw e;
  }
  sink.record(name, { source, ok: true, answer });
  return answer;
}

// Owners whose calls are recorded under their source; subscriptions pass through unrecorded.
export function recordScreensOwners(owners: ScreensOwners, sink: AnswerSink): ScreensOwners {
  const wrap = (client: OwnerClient, source: RecordedCall['source']): OwnerClient => ({
    call: (name, args) => recordAsync(sink, source, name, () => client.call(name, args)),
    subscribe: (event, handler) => client.subscribe(event, handler),
  });
  const host = owners.host;
  const recordedHost: HostOwner = {
    call: (name, args) => recordAsync(sink, 'host', name, () => host.call(name, args)),
    subscribe: (event, handler) => host.subscribe(event, handler),
    callNow: (name, args) => recordNow(sink, 'host', name, () => host.callNow(name, args)),
  };
  return {
    engine: wrap(owners.engine, 'engine'),
    manager: wrap(owners.manager, 'studio'),
    host: recordedHost,
  };
}

// Records only when JAWATA_SCREENS_RECORD names a file; otherwise the same owners object comes back.
export function recordingOwnersFromEnv(
  owners: ScreensOwners,
  env: { readonly [name: string]: string | undefined },
  io: AnswersIo,
): ScreensOwners {
  const path = env.JAWATA_SCREENS_RECORD;
  if (path === undefined || path === '') return owners;
  return recordScreensOwners(owners, createAnswersFile(path, io));
}
