/** What the engine's code action says to ask before a refactoring can be staged, and what to send back to stage it. */
interface Question { name: string; prompt: string; choices: string[] }
/** The engine's code action: where the refactoring starts, where a selection ends when there is one, and what to ask. */
export interface Asking { id: string; uri: string; line: number; column: number; endLine?: number; endColumn?: number; inputs: Question[] }

/** What is sent back to stage the refactoring: the asking's place and its answers. */
export interface Staged { id: string; uri: string; line: number; column: number; endLine?: number; endColumn?: number; inputs: Record<string, string> }

/** How a host asks one question: a pick from `choices` when there are some, free text otherwise; undefined when the person cancelled. */
export interface Asker {
  pick(prompt: string, choices: readonly string[]): Promise<string | undefined>;
  type(prompt: string): Promise<string | undefined>;
}

/**
 * The generic prompt command's whole job: asks the person each question the engine named, in order, and answers the request that stages the
 * refactoring; undefined when the person cancelled any question, so nothing is staged. No refactoring is named here, so a refactoring added to
 * the engine's table is offered, asked and staged with no change to the editor.
 */
export async function stagingOf(asking: Asking, asker: Asker): Promise<Staged | undefined> {
  const inputs: Record<string, string> = {};
  for (const question of asking.inputs) {
    const answer = question.choices.length > 0 ? await asker.pick(question.prompt, question.choices) : await asker.type(question.prompt);
    if (answer === undefined || answer.trim() === '') { return undefined; }
    inputs[question.name] = answer.trim();
  }
  const staged: Staged = { id: asking.id, uri: asking.uri, line: asking.line, column: asking.column, inputs };
  // the end keys are present only when the engine named an end, so an asking without one is staged exactly as before
  if (asking.endLine !== undefined) { staged.endLine = asking.endLine; }
  if (asking.endColumn !== undefined) { staged.endColumn = asking.endColumn; }
  return staged;
}

/** The command name the engine lists in its executeCommandProvider. */
const REFACTOR_COMMAND = 'jawata.refactor';

/**
 * The language client's executeCommand middleware: the refactor command the engine lists is answered by the refactoring run on its asking,
 * and every other command is passed to the library's default unchanged.
 */
export function refactorMiddleware(run: (asking: Asking) => Promise<unknown>): (command: string, args: unknown[], next: (command: string, args: unknown[]) => unknown) => unknown {
  return (command, args, next) => (command === REFACTOR_COMMAND ? run(args[0] as Asking) : next(command, args));
}
