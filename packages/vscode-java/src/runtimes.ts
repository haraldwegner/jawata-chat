/**
 * The Java runtimes the extension keeps in its settings: recognising a JDK folder, and adding one to the list. Pure: this
 * module imports nothing from 'vscode'; the editor's side is given to it as RuntimeHost.
 */
import { join } from 'node:path';

/** One Java runtime as the settings keep it: its name, its home folder, and whether it is the default. */
export interface Runtime {
    /** The runtime's name, such as JavaSE-21. */
    name: string;
    /** The home folder of the JDK, as the person gave it. */
    path: string;
    /** True for the runtime the language server uses by default. */
    default?: boolean;
}

/** The file reads a runtime check needs, given to it so the check runs without the disk. */
export interface RuntimeFiles {
    /** True when a file or folder exists at the path. */
    exists(path: string): boolean;
    /** The text of the file at the path, or undefined when it cannot be read. */
    read(path: string): string | undefined;
}

/** The editor's side of adding a runtime: the folder pick, the files, the settings and the message to the person. */
export interface RuntimeHost {
    /** Asks the person for a folder; answers undefined when they cancel. */
    pickFolder(): Promise<string | undefined>;
    /** The file reads the check runs on. */
    files: RuntimeFiles;
    /** The runtimes the settings hold now. */
    read(): Runtime[];
    /** Stores the whole list of runtimes in the settings. */
    write(list: Runtime[]): Promise<void>;
    /** Shows one line to the person. */
    tell(text: string): void;
}

/**
 * Recognises a JDK folder and names it. The folder counts as a JDK when bin/java or bin/java.exe exists in it and its
 * release file holds a JAVA_VERSION line. The name is JavaSE-<major>, or JavaSE-1.<minor> for a version that starts 1.
 * The failure case answers an error that names the home and what is missing: the java program, the release file, the
 * JAVA_VERSION line, or a version that is not a number.
 * @param home the folder the person picked
 * @param files the file reads the check runs on
 * @returns the runtime, or an error that names the home and what is missing
 */
export function runtimeOf(home: string, files: RuntimeFiles): Runtime | { error: string } {
    if (!files.exists(join(home, 'bin', 'java')) && !files.exists(join(home, 'bin', 'java.exe'))) {
        return { error: `${home} is not a JDK: it has no bin/java or bin/java.exe` };
    }
    const release = join(home, 'release');
    const text = files.read(release);
    if (text === undefined) {
        return { error: `${home} has no release file` };
    }
    const match = /^JAVA_VERSION="([^"]+)"/m.exec(text);
    if (match === null) {
        return { error: `the release file of ${home} has no JAVA_VERSION line` };
    }
    const version = match[1];
    const parts = version.split('.');
    const major = parseInt(version.startsWith('1.') ? parts[1] : parts[0], 10);
    if (Number.isNaN(major)) {
        return { error: `the JAVA_VERSION of ${home} is not a version: ${version}` };
    }
    const name = version.startsWith('1.') ? `JavaSE-1.${major}` : `JavaSE-${major}`;
    return { name, path: home };
}

/**
 * The list with one runtime added or replaced. A runtime with the same path replaces its entry in place and keeps that
 * entry's default flag; otherwise it is appended. When no entry is default after that, the added runtime becomes the
 * default. The list it is given is not changed.
 * @param existing the runtimes the settings hold
 * @param added the runtime to add
 * @returns a new list; the input is not changed
 */
export function withRuntime(existing: readonly Runtime[], added: Runtime): Runtime[] {
    const list = existing.map(r => ({ ...r }));
    const at = list.findIndex(r => r.path === added.path);
    if (at >= 0) {
        list[at] = { name: added.name, path: added.path, ...(list[at].default === true ? { default: true } : {}) };
    } else {
        list.push({ name: added.name, path: added.path });
    }
    if (!list.some(r => r.default === true)) {
        const mark = at >= 0 ? at : list.length - 1;
        list[mark] = { ...list[mark], default: true };
    }
    return list;
}

/**
 * Adds a Java runtime the person picks. A cancelled pick writes nothing and answers undefined. A folder that is no JDK
 * tells the person the error and writes nothing. A JDK is written into the list once and the person is told it was added.
 * @param host the editor's side
 * @returns the runtime added, or undefined when the pick was cancelled or the folder is not a JDK
 */
export async function addJavaRuntime(host: RuntimeHost): Promise<Runtime | undefined> {
    const home = await host.pickFolder();
    if (home === undefined) {
        return undefined;
    }
    const found = runtimeOf(home, host.files);
    if ('error' in found) {
        host.tell(found.error);
        return undefined;
    }
    await host.write(withRuntime(host.read(), found));
    host.tell(`Added ${found.name}: ${found.path}`);
    return found;
}
