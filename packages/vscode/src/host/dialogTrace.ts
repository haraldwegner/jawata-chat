// THROWAWAY (slice R8c): trace lines of the open-dialog call. Never committed; removed before S12b closes.
// The file append is installed by extension.ts (which imports fs) through globalThis, so this file needs no node types.
export function dialogTrace(line: string): void {
  try { console.error(line); } catch { /* the trace never throws */ }
  try {
    const append = (globalThis as unknown as { __dialogTraceAppend?: (line: string) => void }).__dialogTraceAppend;
    if (append) { append(line); }
  } catch { /* the trace never throws */ }
}
