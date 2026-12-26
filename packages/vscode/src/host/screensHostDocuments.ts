// The file documents of the screens host: read and write a Markdown file for the screens page. Built on node's fs only; no vscode import.
import { readFile, writeFile } from 'node:fs/promises';
import type { ScreensHostDocuments } from './screensHost';

const MARKDOWN = /\.(md|markdown)$/i;

/** The text of a failure, whatever it was. */
const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Refuses a path that does not end in .md or .markdown (without regard to case); the file is not touched. */
function checkedPath(path: string): void {
  if (!MARKDOWN.test(path)) {
    throw new Error(`${path}: not a Markdown file (.md or .markdown)`);
  }
}

/**
 * The file documents of the extension host: a Markdown file is read whole, and written only when it still holds the text it was read
 * with, so a change made meanwhile is never overwritten.
 * @returns the documents, which satisfy ScreensHostDocuments
 */
export function fileDocuments(): ScreensHostDocuments {
  return {
    async read(path: string): Promise<string> {
      checkedPath(path);
      try {
        return await readFile(path, 'utf8');
      } catch (error) {
        throw new Error(`${path}: cannot be read (${reasonOf(error)})`);
      }
    },
    async write(path: string, text: string, expected: string): Promise<void> {
      checkedPath(path);
      let current: string;
      try {
        current = await readFile(path, 'utf8');
      } catch (error) {
        throw new Error(`${path}: cannot be read (${reasonOf(error)})`);
      }
      if (current !== expected) {
        throw new Error(`${path}: changed since it was read; not written`);
      }
      try {
        await writeFile(path, text, 'utf8');
      } catch (error) {
        throw new Error(`${path}: cannot be written (${reasonOf(error)})`);
      }
    },
  };
}
