/**
 * The project commands of the extension: the five the engine serves as workspace commands (attach a source to a library, the Java source
 * path, module-info.java) and the paste of a Java file in the explorer, pure of 'vscode' so the node tests load it from out/.
 */

/** The five engine-backed project commands: the command id the extension registers, and the engine command it calls. */
export const PROJECT_COMMANDS: Readonly<Record<string, string>> = {
  'java.project.updateSourceAttachment.command': 'jawata.project.updateSourceAttachment',
  'java.project.addToSourcePath.command': 'jawata.project.addToSourcePath',
  'java.project.removeFromSourcePath.command': 'jawata.project.removeFromSourcePath',
  'java.project.listSourcePaths.command': 'jawata.project.listSourcePaths',
  'java.project.createModuleInfo.command': 'jawata.project.createModuleInfo',
};

/** The id of the paste command the explorer's paste key runs: the editor's own paste, then the Java fix of each pasted Java file. */
export const PASTE_COMMAND_ID = 'java.action.filesExplorerPasteAction';

/** What a project command needs from VS Code: an engine call, the open folder, the person's picks, a message and the log. */
export interface ProjectDoor {
  /** Sends one engine command with its arguments and answers the engine's answer. */
  execute(command: string, args: Record<string, unknown>): Promise<unknown>;
  /** The path of the first open folder, or undefined when no folder is open. */
  workspaceFolder(): string | undefined;
  /** Asks the person for a library, a set of sources or a folder; answers undefined when the person cancels. */
  pick(what: 'library' | 'sources' | 'folder'): Promise<string | undefined>;
  /** Shows one line to the person. */
  tell(text: string): void;
  /** Writes one line to the extension's log. */
  log(text: string): void;
}

/**
 * Runs one project command. The target is the path the editor handed the command (an explorer or view context), or undefined.
 * Answers undefined when the person cancels or no folder is open, and otherwise the engine's answer.
 */
export async function runProjectCommand(id: string, door: ProjectDoor, target?: string): Promise<unknown> {
  if (!Object.prototype.hasOwnProperty.call(PROJECT_COMMANDS, id)) {
    throw new Error(`unknown project command ${id}`);
  }
  const command = PROJECT_COMMANDS[id];
  const folder = door.workspaceFolder();
  const projectPath = id === 'java.project.createModuleInfo.command' ? target ?? folder : folder;
  if (projectPath === undefined) {
    door.tell('open a folder first');
    return undefined;
  }

  if (command === 'jawata.project.updateSourceAttachment') {
    const libraryPath = target ?? await door.pick('library');
    if (libraryPath === undefined) { return undefined; }
    const sourcePath = await door.pick('sources');
    if (sourcePath === undefined) { return undefined; }
    return tellAnswer(command, door, await door.execute(command, { projectPath, libraryPath, sourcePath }));
  }
  if (command === 'jawata.project.addToSourcePath' || command === 'jawata.project.removeFromSourcePath') {
    const folderPath = target ?? await door.pick('folder');
    if (folderPath === undefined) { return undefined; }
    return tellAnswer(command, door, await door.execute(command, { projectPath, folderPath }));
  }
  if (command === 'jawata.project.listSourcePaths') {
    const answer = await door.execute(command, { projectPath });
    door.log(JSON.stringify(answer, null, 2));
    door.tell('the source paths are in the log');
    return answer;
  }
  return tellAnswer(command, door, await door.execute(command, { projectPath }));
}

/**
 * Tells the person one line about an engine answer: its message when the engine said ok false, one line naming the engine command
 * otherwise. Answers the engine's answer unchanged.
 */
function tellAnswer(command: string, door: ProjectDoor, answer: unknown): unknown {
  if (typeof answer === 'object' && answer !== null && 'ok' in answer && answer.ok === false) {
    door.tell(String((answer as { message?: unknown }).message ?? 'the engine refused'));
  } else {
    door.tell(`${command} done`);
  }
  return answer;
}

/** What the paste command needs from VS Code: the editor's own paste (the file uris it created), an engine call, an edit to apply and a message. */
export interface PasteDoor {
  /** Runs the editor's own paste and answers the file uris it created. */
  paste(): Promise<string[]>;
  /** Sends one engine command with its arguments and answers the engine's answer. */
  execute(command: string, args: Record<string, unknown>): Promise<unknown>;
  /** Applies one workspace edit. */
  apply(edit: unknown): Promise<void>;
  /** Shows one line to the person. */
  tell(text: string): void;
}

/**
 * Pastes the files with the editor's own paste, then asks the engine to fix the package of each pasted Java file, in order.
 * Answers how many edits were applied.
 */
export async function pasteAndFix(door: PasteDoor): Promise<number> {
  let applied = 0;
  for (const uri of await door.paste()) {
    if (!uri.endsWith('.java')) { continue; }
    try {
      const edit = await door.execute('jawata.pasteJavaFile', { uri });
      if (edit === null) { continue; }
      await door.apply(edit);
      applied++;
    } catch (error) {
      door.tell(`could not fix ${uri}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return applied;
}

/**
 * The Java file uris a paste created: the uris the creation events named, in their order, then the uris the listing after the paste
 * holds and the listing before lacks, in ascending order. A uri is answered once, and only when it ends in .java.
 * @param before the uris of the Java files listed before the paste
 * @param after the uris of the Java files listed after the paste
 * @param events the uris the creation events named during the paste
 */
export function pastedJavaFiles(before: string[], after: string[], events: string[]): string[] {
  const seen = new Set<string>();
  const answer: string[] = [];
  const add = (uri: string): void => {
    if (uri.endsWith('.java') && !seen.has(uri)) {
      seen.add(uri);
      answer.push(uri);
    }
  };
  events.forEach(add);
  const known = new Set(before);
  after.filter(uri => !known.has(uri)).sort().forEach(add);
  return answer;
}
