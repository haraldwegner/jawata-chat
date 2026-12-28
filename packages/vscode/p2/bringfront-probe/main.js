// Measurement probe for row 4 (28i-C2-arch-4). Plain JavaScript, no build step.
// Logs each window's state to $BF_DIR/state.log; performs one scripted openFolder call when $BF_DIR/act.json asks for it.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const dir = process.env.BF_DIR;
let acted = false;

function line(obj) {
    fs.appendFileSync(path.join(dir, 'state.log'), JSON.stringify(obj) + '\n');
}

function snap(tag) {
    const wf = vscode.workspace.workspaceFile;
    line({
        t: Date.now(),
        tag,
        sid: vscode.env.sessionId,
        workspaceFile: wf ? wf.fsPath : null,
        folders: (vscode.workspace.workspaceFolders || []).map((f) => f.uri.fsPath),
        focused: vscode.window.state.focused,
    });
}

// Runs the act's command once it is registered (the chat extension activates after the window). Logs the ACT line with the
// command and its arguments, then the command's failure, if any, as an ERR line (not a state line: the analysis skips it).
async function runCommand(act) {
    const known = await vscode.commands.getCommands(true);
    if (!known.includes(act.command)) return;
    acted = true;
    line({ t: Date.now(), tag: 'ACT', sid: vscode.env.sessionId, folder: act.target || null, command: act.command, arguments: act.arguments || [], forceNewWindow: false });
    try {
        await vscode.commands.executeCommand(act.command, ...(act.arguments || []));
    } catch (e) {
        line({ t: Date.now(), tag: 'ERR', sid: vscode.env.sessionId, error: String(e && e.message || e) });
    }
}

function activate(context) {
    snap('activate');
    context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => snap('folders')));
    context.subscriptions.push(vscode.window.onDidChangeWindowState(() => snap('window')));
    const timer = setInterval(() => {
        if (acted) return;
        const file = path.join(dir, 'act.json');
        if (!fs.existsSync(file)) return;
        if (vscode.workspace.workspaceFile) return; // a window with a workspace file does nothing with act.json
        let act;
        try {
            act = JSON.parse(fs.readFileSync(file, 'utf8'));
        } catch (e) {
            return; // partly written; try again on the next tick
        }
        // optional: act only in the window that holds this folder (case-a: W2 also has no workspace file)
        if (act.actorFolder && !(vscode.workspace.workspaceFolders || []).some((f) => f.uri.fsPath === act.actorFolder)) return;
        if (act.command) {
            // the click: run a command of the chat extension with its arguments; wait until the command is registered
            return runCommand(act);
        }
        acted = true;
        line({ t: Date.now(), tag: 'ACT', sid: vscode.env.sessionId, folder: act.folder, forceNewWindow: false });
        vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(act.folder), { forceNewWindow: false });
    }, 300);
    context.subscriptions.push({ dispose: () => clearInterval(timer) });
}

function deactivate() {}

module.exports = { activate, deactivate };
