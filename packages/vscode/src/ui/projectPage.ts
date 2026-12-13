/**
 * The project page's html, on the model of the chat page's (chatPage.ts): an empty root the entry mounts into, and the one script of the
 * built project view, allowed to run by its nonce and nothing else. Pure: it takes what the webview gives it and imports no vscode module.
 */
export function projectPageHtml({ scriptUri, cspSource, nonce }: { scriptUri: string; cspSource: string; nonce: string }): string {
  const policy = [`default-src 'none'`, `style-src ${cspSource} 'unsafe-inline'`, `script-src 'nonce-${nonce}'`].join('; ');
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    `<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="${policy};"><title>Jawata Project Manager</title></head>`,
    `<body><div id="root"></div><script nonce="${nonce}" src="${scriptUri}"></script></body>`,
    '</html>',
  ].join('\n');
}
