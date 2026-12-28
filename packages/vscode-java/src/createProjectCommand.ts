import * as vscode from 'vscode';
import { join } from 'path';

import { problemWithSpec, writeProject, type FolderPort, type ProjectSpec } from './createProject';

/** The folder port over the editor's file system: a folder that does not exist lists as undefined, anything else that goes wrong is thrown. */
function folderPort(): FolderPort {
  return {
    async list(folder: string): Promise<string[] | undefined> {
      try {
        return (await vscode.workspace.fs.readDirectory(vscode.Uri.file(folder))).map(([name]) => name);
      } catch (e) {
        if (e instanceof vscode.FileSystemError && e.code === 'FileNotFound') { return undefined; }
        throw e;
      }
    },
    async makeDir(folder: string): Promise<void> {
      await vscode.workspace.fs.createDirectory(vscode.Uri.file(folder));
    },
    async writeFile(file: string, content: string): Promise<void> {
      await vscode.workspace.fs.writeFile(vscode.Uri.file(file), new TextEncoder().encode(content));
    },
  };
}

/**
 * Asks for the project's group, artifact, version and Java version, then the folder to create it in, writes a Maven project with one class
 * into `<folder>/<artifactId>` and opens that folder in this window, so the engine loads it as any opened folder. A cancelled question ends
 * the command quietly; a refused answer or a failed write is shown to the person.
 */
export async function createJavaProject(): Promise<void> {
  const ask = (prompt: string, value: string) => vscode.window.showInputBox({ prompt, value });
  const groupId = await ask('Group id of the project', 'com.example');
  if (groupId === undefined) { return; }
  const artifactId = await ask('Artifact id of the project', 'demo');
  if (artifactId === undefined) { return; }
  const version = await ask('Version of the project', '0.1.0');
  if (version === undefined) { return; }
  const javaVersion = await ask('Java version of the project', '21');
  if (javaVersion === undefined) { return; }

  const spec: ProjectSpec = { groupId, artifactId, version, javaVersion };
  const problem = problemWithSpec(spec);
  if (problem) {
    void vscode.window.showErrorMessage(problem);
    return;
  }

  const chosen = await vscode.window.showOpenDialog({
    canSelectFolders: true,
    canSelectFiles: false,
    canSelectMany: false,
    openLabel: 'Create the project here',
  });
  if (!chosen || chosen.length === 0) { return; }

  const folder = join(chosen[0].fsPath, artifactId);
  try {
    await writeProject(folder, spec, folderPort());
  } catch (e) {
    void vscode.window.showErrorMessage(e instanceof Error ? e.message : String(e));
    return;
  }
  await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(folder));
}
