// The list behind the right-click entry Start a sprint: every path the entry shows on, by whole path. No 'vscode' import: the plain tests
// compile it, and the extension sets the list as the context `jawataChat.plansFolderPaths` that the entry's `when` reads with `in`.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** The most paths the list holds: a plans folder is small, and a walk that meets more stops. */
const MOST_PATHS = 20000;

/**
 * The plans folder, its sub-folders and its .md files, by whole path, folder first and each folder's entries in name order; dot folders and
 * node_modules are not walked. Empty when no folder is named or the folder cannot be read. At most `limit` paths.
 */
export function listPlansFolderPaths(folder: string | null, limit: number = MOST_PATHS): string[] {
  const found: string[] = [];
  if (folder === null || folder === '' || limit <= 0) { return found; }
  const walk = (dir: string): void => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (found.length >= limit) { return; }
      const whole = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') { continue; }
        found.push(whole);
        walk(whole);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        found.push(whole);
      }
    }
  };
  try { readdirSync(folder); } catch { return found; }
  found.push(folder);
  walk(folder);
  return found;
}
