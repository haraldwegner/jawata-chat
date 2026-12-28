/**
 * The screens page's html, on the model of the project page's (projectPage.ts): an empty root the entry mounts into, and the one script of
 * the built screens view, allowed to run by its nonce and nothing else. Pure: it takes what the webview gives it and imports no vscode module.
 * `theme` is the editor's colours as a stylesheet (theme.ts); it is the first style the html carries, and the rule of the host variables follows it.
 */

/**
 * The page's html.
 * @param input the script's uri, the uris of the studio page's script and style sheet (dist/studio-page), the webview's csp source, the
 *   nonce of the scripts, the editor's theme stylesheet, and optionally the one screen the page shows alone (its name goes to the root
 *   as data-screen; without it the root is the plain one)
 * @returns the full html of the page
 */
export function screensPageHtml({ scriptUri, pageScriptUri, pageStyleUri, cspSource, nonce, theme, screen }: { scriptUri: string; pageScriptUri: string; pageStyleUri: string; cspSource: string; nonce: string; theme: string; screen?: string }): string {
  const policy = [`default-src 'none'`, `style-src ${cspSource} 'unsafe-inline'`, `script-src 'nonce-${nonce}'`].join('; ');
  // The five names are the ones HOST_VARIABLES lists in @jawata/screens-port; the mapping from the editor's variables is the chief
  // engineer's choice of S7 e2b-1. The page reads these names only, so a change of the editor's variables is one change here. The rule also names :root[data-theme], because the screens' own dark values sit under that selector and win over a bare :root.
  const hostVariables = [
    '--screen-background: var(--vscode-editor-background)',
    '--screen-foreground: var(--vscode-foreground)',
    '--screen-accent: var(--vscode-textLink-foreground)',
    '--screen-font: var(--vscode-font-family)',
    '--screen-font-size: var(--vscode-font-size)',
  ];
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    `<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="${policy};"><title>Jawata Screens</title><link rel="stylesheet" href="${pageStyleUri}"><style>${theme}\n:root, :root[data-theme] { ${hostVariables.join('; ')}; }\nbutton { background: var(--vscode-button-secondaryBackground, var(--screen-background)); color: var(--vscode-button-secondaryForeground, var(--vscode-foreground)); border: 1px solid var(--vscode-button-border, var(--vscode-contrastBorder, transparent)); }\nbody input:not([type="checkbox"]), body select, body textarea { background: var(--vscode-input-background, var(--screen-background)); color: var(--vscode-input-foreground, var(--vscode-foreground)); border: 1px solid var(--vscode-input-border, var(--vscode-contrastBorder, transparent)); }\nbutton.tab { background: transparent; color: var(--vscode-foreground, var(--muted)); }\nbutton.tab.active { color: var(--vscode-textLink-foreground, var(--accent)); }</style></head>`,
    `<body>${screen === undefined ? `<div id="root" data-page="${pageScriptUri}"></div>` : `<div id="root" data-page="${pageScriptUri}" data-screen="${screen}"></div>`}<script nonce="${nonce}" src="${scriptUri}"></script></body>`,
    '</html>',
  ].join('\n');
}
