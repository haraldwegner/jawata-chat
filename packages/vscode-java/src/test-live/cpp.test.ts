import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

/**
 * The D5 smoke of sprint 35a S6: the C++ language server of this extension, started by the real engine's launcher with --lsp-cpp, in a window
 * of its own profile. It reads a planted compile error of a copy of circle.cpp and goes to the definition of `area()` in report.cpp.
 * Run by packages/vscode-java/cpp-smoke.sh only (config .vscode-test.cpp.mjs); it is not part of npm test and not part of any suite.
 * The figures it measures are written into JAWATA_LIVE_OUT for the script to read beside its own.
 */
interface Figures {
  problem: { message: string; file: string; line: number } | null;
  definition: { file: string; line: number; count: number } | null;
}

const WAIT_PROBLEM_MS = 120000;
const WAIT_SHOT_MS = 90000;
const SHAPE_FILES = ['shape.hpp', 'circle.cpp', 'square.cpp'];

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** Waits until the problems of the file hold an Error, and gives the first one; rejects after the limit. */
async function errorOf(uri: vscode.Uri, limitMs: number): Promise<vscode.Diagnostic> {
  const until = Date.now() + limitMs;
  for (;;) {
    const errors = vscode.languages.getDiagnostics(uri).filter(d => d.severity === vscode.DiagnosticSeverity.Error);
    if (errors.length > 0) {
      return errors[0];
    }
    assert.ok(Date.now() < until, `no Error diagnostic for ${uri.fsPath} within ${limitMs} ms`);
    await sleep(500);
  }
}

suite('C++ smoke (D5, sprint 35a S6)', () => {
  test('a planted compile error shows as a problem, and go-to-definition on area() answers a location', async function () {
    const server = process.env.JAWATA_LIVE_SERVER;
    const workspace = process.env.JAWATA_LIVE_WORKSPACE;
    const file = process.env.JAWATA_LIVE_FILE;
    const out = process.env.JAWATA_LIVE_OUT;
    assert.ok(server && workspace && file && out, 'JAWATA_LIVE_SERVER, _WORKSPACE, _FILE and _OUT are set');

    await vscode.workspace.getConfiguration('jawataJava').update('server', JSON.parse(server), vscode.ConfigurationTarget.Global);
    // the extension started with the window, before this setting was written, so both its servers (Java and C++) are started again with the setting
    await vscode.extensions.getExtension('jawata.jawata-java')?.activate();
    await vscode.commands.executeCommand('jawataJava.restartServer');

    const figures: Figures = { problem: null, definition: null };

    // whatever fails below is kept, the window is shown to the script for the screenshot, and the failure is thrown after it
    let failure: unknown;
    try {
    // (a) the planted error, in the copy of circle.cpp
    const circleUri = vscode.Uri.file(path.join(workspace, file));
    const circleDoc = await vscode.workspace.openTextDocument(circleUri);
    await vscode.window.showTextDocument(circleDoc);
    const problem = await errorOf(circleUri, WAIT_PROBLEM_MS);
    figures.problem = {
      message: problem.message,
      file: path.basename(circleUri.fsPath),
      line: problem.range.start.line + 1,
    };

    // (b) go-to-definition on area() in report.cpp (line 6 of the copy)
    const reportUri = vscode.Uri.file(path.join(workspace, 'src', 'report.cpp'));
    const reportDoc = await vscode.workspace.openTextDocument(reportUri);
    const reportEditor = await vscode.window.showTextDocument(reportDoc);
    const lineText = reportDoc.lineAt(5).text;
    const column = lineText.indexOf('area');
    assert.ok(column >= 0, `line 6 of report.cpp holds area(): ${lineText}`);
    const at = new vscode.Position(5, column);
    const answer = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
      'vscode.executeDefinitionProvider', reportUri, at);
    assert.ok(answer && answer.length >= 1, 'go-to-definition on area() answers at least one location');
    const first = answer[0];
    const target = 'targetUri' in first ? first.targetUri : first.uri;
    const targetRange = 'targetRange' in first ? first.targetRange : first.range;
    figures.definition = {
      file: path.basename(target.fsPath),
      line: targetRange.start.line + 1,
      count: answer.length,
    };

    // the editor shows the jump: the answered file at its line, and the Problems panel
    const targetDoc = await vscode.workspace.openTextDocument(target);
    const targetEditor = await vscode.window.showTextDocument(targetDoc);
    targetEditor.selection = new vscode.Selection(targetRange.start, targetRange.start);
    targetEditor.revealRange(targetRange, vscode.TextEditorRevealType.InCenter);
    await vscode.commands.executeCommand('workbench.actions.view.problems');
    reportEditor.show();

    assert.ok(SHAPE_FILES.includes(path.basename(target.fsPath)),
      `the definition of area() is in shape.hpp, circle.cpp or square.cpp, it is ${path.basename(target.fsPath)}`);
    } catch (error) {
      failure = error;
    }

    fs.writeFileSync(out, JSON.stringify(figures, null, 2));

    // (c) the script takes the screenshot while the window shows both; it then answers with the shot-taken file
    fs.writeFileSync(`${out}.ready`, 'ready\n');
    const until = Date.now() + WAIT_SHOT_MS;
    while (!fs.existsSync(`${out}.shot-taken`)) {
      assert.ok(Date.now() < until, `the script did not take the screenshot within ${WAIT_SHOT_MS} ms`);
      await sleep(250);
    }

    if (failure) {
      throw failure;
    }
  });
});
