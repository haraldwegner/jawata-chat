// The host's one reading of a path as a place to compare: the same reading as the engine's `CallPlaces#comparable`, which resolves links
// (the engine's reference is `toRealPath`). No 'vscode' import: the plain tests compile it.
import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';

/**
 * The path with every link resolved; a path that does not exist yet is read by its nearest existing ancestor, resolved, and the rest appended.
 * A path that is not absolute here (a Windows path read on another system) has no place to resolve in and is left as given.
 */
function resolveLinks(given: string): string {
  if (!isAbsolute(given)) { return given; }
  const rest: string[] = [];
  let at = given;
  for (;;) {
    try {
      const real = realpathSync.native(at);
      return rest.length === 0 ? real : join(real, ...rest.reverse());
    } catch {
      const parent = dirname(at);
      if (parent === at) { return given; }
      rest.push(basename(at));
      at = parent;
    }
  }
}

/** A path as the comparison reads it: links resolved, backslashes as '/', no trailing '/', a Windows drive letter lower-cased. */
export function realPlace(given: string): string {
  if (given === '') { return given; }
  let s = resolveLinks(given).replace(/\\/g, '/');
  if (s.length > 1 && s.endsWith('/')) { s = s.slice(0, -1); }
  if (/^[A-Za-z]:/.test(s)) { s = s[0].toLowerCase() + s.slice(1); }
  return s;
}
