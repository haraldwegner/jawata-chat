import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { ProjectPage, createProxySource } from '@jawata/project-view';
import { STYLE_SCOPE, installStyle } from '@jawata/chat-view/styles';

/**
 * The project page in a VS Code webview: the page from `project-view`, talking to the host's bridge through the webview's message passing.
 * This is the only place that knows it is a VS Code webview. Built as its own bundle (dist/project-webview.js).
 * Its look is the chat's: the one stylesheet of `chat-view` is put into the page and its scope on the root, and the page has no style of its own.
 */
declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const api = acquireVsCodeApi();
const root = document.getElementById('root');
if (!root) { throw new Error('the page has no root element'); }

// the editor gives a webview page a margin of its own; the project page fills the page, as the chat does
const reset = document.createElement('style');
reset.textContent = 'html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; }';
document.head.appendChild(reset);

installStyle(document);
root.classList.add(STYLE_SCOPE);

const proxy = createProxySource(message => { api.postMessage(message); });
window.addEventListener('message', event => proxy.receive(event.data));

createRoot(root).render(createElement(ProjectPage, { source: proxy.source }));
