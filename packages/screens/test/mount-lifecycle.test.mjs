// The mounted screens: a handle that ends its own screen, and one style for the screens in the document, on a fake host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;

const { mountScreen } = await import('../dist/index.js');

/** A host whose seats reading is empty and which counts how often the Seats screen asks for it. */
function seatsHost() {
  const asked = { count: 0 };
  return {
    asked,
    theme: () => 'light',
    seatsView: async () => { asked.count += 1; return { seats: [], errors: [] }; },
    brainsStatus: async () => [],
    conversationBrains: async () => [],
  };
}

/** Waits until the condition holds; a render and a promise take their own time on a busy machine. */
async function until(condition, what) {
  for (let i = 0; i < 300; i++) {
    if (condition()) { return; }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(`timed out waiting for ${what}`);
}

test('unmount ends the screen: its root is emptied and the Seats screen is asked no more, not even by its timer', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const host = seatsHost();
  const handle = mountScreen(root, host, 'seats');
  await until(() => host.asked.count > 0, 'the first reading');
  handle.unmount();
  assert.equal(root.childNodes.length, 0, 'the element holds no child after unmount');
  const atUnmount = host.asked.count;
  await new Promise(resolve => setTimeout(resolve, 1500));
  assert.equal(host.asked.count, atUnmount, 'no reading after unmount');
});

test('calling unmount twice does not throw', async () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const handle = mountScreen(root, seatsHost(), 'seats');
  handle.unmount();
  assert.doesNotThrow(() => handle.unmount());
});

test('two screens in one document share exactly one screens style, placed before the page\'s own style in head', async () => {
  const pageStyle = document.createElement('style');
  pageStyle.id = 'page-own-style';
  pageStyle.textContent = ':root { --screen-background: var(--vscode-editor-background); }';
  document.head.appendChild(pageStyle);

  const first = document.createElement('div');
  const second = document.createElement('div');
  document.body.append(first, second);
  mountScreen(first, seatsHost(), 'seats');
  mountScreen(second, seatsHost(), 'seats');

  const screensStyles = [...document.head.querySelectorAll('style')].filter(style => style.textContent.includes('--screen-warning'));
  assert.equal(screensStyles.length, 1, 'exactly one screens style in head');
  assert.equal(document.head.firstElementChild, screensStyles[0], 'the screens style is the first child of head');
  assert.ok(screensStyles[0].compareDocumentPosition(pageStyle) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, 'the page style comes after it');
});
