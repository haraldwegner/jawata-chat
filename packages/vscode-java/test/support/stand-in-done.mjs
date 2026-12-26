// Waits until every stand-in started in a folder has finished its last step: the stand-in appends one line to launches.jsonl
// when it starts and one line to finished.jsonl when its last step has run. A missing file counts as no lines.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Counts the non-empty lines of a file; a missing file counts as 0.
 * @param {string} file path of the file
 * @returns {number} the number of lines
 */
function countLines(file) {
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).length : 0;
}

/**
 * Resolves once as many stand-ins have finished in the folder as were started there, polling every 20 ms.
 * Rejects, naming the folder, when that has not happened after timeoutMs.
 * @param {string} dir the handoff folder the stand-ins were started in
 * @param {number} [timeoutMs=10000] how long to wait before rejecting
 * @returns {Promise<void>} resolves when the counts are equal
 */
export function waitForStandIns(dir, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const check = () => {
      const started = countLines(join(dir, 'launches.jsonl'));
      const finished = countLines(join(dir, 'finished.jsonl'));
      if (started === finished) { resolve(); return; }
      if (Date.now() >= deadline) {
        reject(new Error(`stand-ins in ${dir} did not finish: ${started} started, ${finished} finished`));
        return;
      }
      setTimeout(check, 20);
    };
    check();
  });
}
