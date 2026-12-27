/**
 * The Java commands the jawata language server serves through its engine tools: the map from an editor command id to the
 * engine tool it runs, with the arguments that tool takes. Pure: this module imports nothing from 'vscode', so the node
 * tests load it from out/.
 */

/** One command the engine serves: the editor's id, the engine tool it runs, and the arguments that tool takes. */
export interface JavaCommand {
    /** The command id the editor sends, such as java.workspace.compile. */
    id: string;
    /** The engine tool name the command runs through workspace/executeCommand. */
    tool: string;
    /** The arguments of the engine tool, when they do not come from the folder the person picks. */
    args: Record<string, unknown>;
}

/**
 * The commands the engine serves through its tools. java.project.import.command takes its projectPath from the folder
 * the person picks, and java.clean.workspace restarts the language client after its refresh; both are handled in
 * runJavaCommand rather than from this table alone.
 */
export const JAVA_COMMANDS: readonly JavaCommand[] = [
    { id: 'java.projectConfiguration.update', tool: 'refresh_workspace', args: {} },
    { id: 'java.project.import.command', tool: 'project', args: { action: 'add' } },
    { id: 'java.workspace.compile', tool: 'compile_workspace', args: { clean: false } },
    { id: 'java.project.build', tool: 'compile_workspace', args: { clean: true } },
    { id: 'java.clean.workspace', tool: 'refresh_workspace', args: {} },
];

/** The editor's side of a Java command: the engine call, the folder pick and the restart of the language client. */
export interface JavaDoor {
    /** Sends one engine tool call with its argument object and answers the engine's answer. */
    execute(tool: string, args: Record<string, unknown>): Promise<unknown>;
    /** Asks the person for a folder; answers undefined when they cancel. */
    pickFolder(): Promise<string | undefined>;
    /** Restarts the language client. */
    restart(): Promise<void>;
}

/**
 * Runs one Java command through the door. The import command makes one project call with action add and the picked folder
 * as projectPath, which keeps the projects already loaded; a cancelled pick makes no call. The clean command refreshes the workspace first and restarts the client only after the
 * refresh answers; a refresh that rejects leaves the client as it was and rejects to the caller. An id that is not one of
 * the five rejects with "unknown java command <id>" and makes no engine call.
 * @param id the editor command id
 * @param door the editor's side
 * @returns the engine's answer, or undefined when the person cancelled a folder pick
 */
export async function runJavaCommand(id: string, door: JavaDoor): Promise<unknown> {
    const command = JAVA_COMMANDS.find(c => c.id === id);
    if (command === undefined) {
        throw new Error(`unknown java command ${id}`);
    }
    if (id === 'java.project.import.command') {
        const folder = await door.pickFolder();
        if (folder === undefined) {
            return undefined;
        }
        return door.execute(command.tool, { ...command.args, projectPath: folder });
    }
    const answer = await door.execute(command.tool, command.args);
    if (id === 'java.clean.workspace') {
        await door.restart();
    }
    return answer;
}

/**
 * Registers each id with the register call and keeps what each call answers. An id whose call throws is left out and listed
 * as skipped; the ids after it are still registered.
 * @param ids the ids to register, in their order
 * @param register registers one id and answers what the registration gives back
 * @returns the answers of the ids that registered, in the order of ids, and the ids whose call threw
 */
export function registerEach<T>(ids: readonly string[], register: (id: string) => T): { registered: T[]; skipped: string[] } {
    const registered: T[] = [];
    const skipped: string[] = [];
    for (const id of ids) {
        try {
            registered.push(register(id));
        } catch {
            skipped.push(id);
        }
    }
    return { registered, skipped };
}
