import { createRoot } from 'react-dom/client';
import type { FunctionComponent } from 'react';
import type { ScreensPort } from '@jawata/screens-port';
import { Memory } from './Memory.js';
import { Comments } from './Comments.js';
import { Reporting } from './Reporting.js';
import { Seats } from './Seats.js';
import { Workflow } from './Workflow.js';
import { Wizard } from './Wizard.js';
import { SCREENS_CSS } from './screen.js';
import type { ScreenHandle, ScreenProps } from './screen.js';

/** The screens by the name a host opens them with. */
const SCREENS: ReadonlyMap<string, FunctionComponent<ScreenProps>> = new Map([
  ['memory', Memory], ['reporting', Reporting], ['seats', Seats], ['workflow', Workflow], ['wizard', Wizard], ['comments', Comments],
]);

/**
 * Shows one screen.
 *
 * @param element where it is shown
 * @param port    the host
 * @param name    which screen
 * @returns what the host can ask of it
 */
export function mountScreen(element: Element, port: ScreensPort, name: string): ScreenHandle {
  ensureStyle();
  document.documentElement.dataset.theme = port.theme();
  const handle: ScreenHandle = { refresh: () => Promise.resolve(), unmount: () => undefined };
  const Screen = SCREENS.get(name);
  const root = createRoot(element);
  root.render(Screen ? <Screen port={port} handle={handle} /> : <p className="screen-error">jawata has no screen named {name}.</p>);
  let mounted = true;
  handle.unmount = (): void => {
    if (!mounted) { return; }
    mounted = false;
    root.unmount();
    element.replaceChildren();
  };
  return handle;
}

/** The attribute that marks the screens' own style, so a second mount in the same document finds it and adds none. */
const STYLE_MARK = 'data-jawata-screens';

/**
 * Puts the screens' style in the document once, as the first child of head, so that a page's own style, which comes after it, wins over
 * the screens' values.
 */
function ensureStyle(): void {
  if (document.head.querySelector(`style[${STYLE_MARK}]`)) { return; }
  const style = document.createElement('style');
  style.setAttribute(STYLE_MARK, '');
  style.textContent = SCREENS_CSS;
  document.head.insertBefore(style, document.head.firstChild);
}
