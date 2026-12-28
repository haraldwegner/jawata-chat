// The owner of the screens port call adapterInstall(brain): it runs the install text the engine's conversationBrains list gives
// for that brain, through a command runner, and answers the exit code and the end of the output. Plain TypeScript with type-only
// imports and no import of 'vscode', so the plain test can compile it alone.
import type { Json } from '@jawata/screens-port';
import type { OwnerClient } from './screensAdapter.js';

/** Runs one command text and answers its exit code (null when none is given) and its output. */
export interface CommandRunner {
  run(command: string): Promise<{ exitCode: number | null; output: string }>;
}

/** The part of the extension host's terminal that the command runner uses: create, wait, read the output, release. */
export interface TerminalLike {
  createTerminal(request: { sessionId: string; command: string; args: string[] }): Promise<{ terminalId: string }>;
  waitForTerminalExit(request: { terminalId: string }): Promise<{ exitCode?: number | null }>;
  terminalOutput(request: { terminalId: string }): Promise<{ output: string; truncated?: boolean }>;
  releaseTerminal(request: { terminalId: string }): Promise<unknown>;
}

const TAIL_LINES = 20;

/**
 * Cuts an output to its last 20 lines, joined by line breaks: all of its lines when it has fewer, and a trailing line break
 * does not count as a line.
 */
function lastLines(output: string): string {
  const text = output.endsWith('\n') ? output.slice(0, -1) : output;
  return text.split('\n').slice(-TAIL_LINES).join('\n');
}

/** The message of a thrown value, whatever it is. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Builds the owner of the adapterInstall call. It takes only the brain id: it reads the engine's conversationBrains list, runs
 * the install text of that brain once through the runner, and answers { ok, brain, exitCode, outputTail }. Every refusal (an
 * engine that does not answer or answers no list, an unknown brain, a brain with nothing to install) rejects naming the brain
 * before the runner is called.
 */
export function createAdapterInstall(deps: { engine: OwnerClient; runner: CommandRunner }): (brain: string) => Promise<Json> {
  return async (brain: string): Promise<Json> => {
    let list: unknown;
    try {
      list = await deps.engine.call('conversationBrains', []);
    } catch (error) {
      throw new Error(`adapterInstall ${brain}: the engine did not answer conversationBrains: ${messageOf(error)}`);
    }
    if (!Array.isArray(list)) {
      throw new Error(`adapterInstall ${brain}: the engine did not answer conversationBrains: it answered no list`);
    }
    const items: unknown[] = list;
    const entry = items.find(
      (item) => item !== null && typeof item === 'object' && (item as { id?: unknown }).id === brain,
    ) as { install?: unknown } | undefined;
    if (entry === undefined) {
      throw new Error(`adapterInstall ${brain}: the engine knows no such brain`);
    }
    const install = entry.install;
    if (typeof install !== 'string' || install.length === 0) {
      throw new Error(`adapterInstall ${brain}: nothing to install, the brain is ready`);
    }
    const result = await deps.runner.run(install);
    return { ok: result.exitCode === 0, brain, exitCode: result.exitCode, outputTail: lastLines(result.output) };
  };
}

/**
 * Builds a command runner over the extension host's terminal: the command text runs in one terminal with no arguments, the
 * terminal's exit code and output are read, and the terminal is released. It answers exitCode null when the terminal gives none.
 */
export function terminalCommandRunner(terminal: TerminalLike): CommandRunner {
  return {
    async run(command: string) {
      const created = await terminal.createTerminal({ sessionId: 'screens-adapter-install', command, args: [] });
      const exit = await terminal.waitForTerminalExit({ terminalId: created.terminalId });
      const out = await terminal.terminalOutput({ terminalId: created.terminalId });
      await terminal.releaseTerminal({ terminalId: created.terminalId });
      return { exitCode: exit.exitCode ?? null, output: out.output };
    },
  };
}
