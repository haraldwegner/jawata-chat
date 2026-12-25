// T3b (28i R1.2-3 round 4, page part): a menu draws its groups, then its Open entries outside any group behind one separator;
// the start-up document row is one line whose name is not a button; the cells of a found sprint are spaced apart.
// Same helpers as page-row-menu-entries.test.mjs.
import { JSDOM } from 'jsdom';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const { window } = dom;
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
for (const key of Object.getOwnPropertyNames(window)) {
  if (!(key in globalThis)) { try { globalThis[key] = window[key]; } catch { /* a read-only global */ } }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
after(() => window.close());

const { ProjectView } = await import('../dist/index.js');

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8'));

const BASE = fixture('stages-28h-bugfixes.json');
const SIGN_STEP = BASE.sprints[0].documentSteps[0];
const BOUND = { sprint: '28i', stage: '2a' };
const RELEASE_ROWS = [{ row: 'release', name: 'Release', passed: 0, total: 1, percent: 0, stages: ['2a'] }];

/** One open sprint 28i with stage 2a: marked, bound to the release word, with its spec, plan and findings. */
function snap() {
  const sprint = BASE.sprints[0];
  const stage = {
    ...sprint.stages[0], id: '2a', order: 1, mark: true,
    release: { ...sprint.stages[0].release, row: true },
    findings: { file: '/plans/28i-2a-findings.md', count: 1 },
  };
  const documentSteps = [
    { ...SIGN_STEP, documentStep: 'SPEC', document: '/plans/28i-spec.md' },
    { ...SIGN_STEP, documentStep: 'PLAN', document: '/plans/28i-plan.md' },
  ];
  return {
    ...BASE,
    closed: [],
    waitingForYou: [],
    releaseWordBindsTo: BOUND,
    sprints: [{
      ...BASE.sprints[0], name: '28i', standing: 'open', documentSteps, stages: [stage], progress: RELEASE_ROWS,
      findings: { file: '/plans/28i-findings.md', count: 2 },
    }],
  };
}

/** Draws the page. The caller disposes it. */
async function drawWith(snapshot) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {} }));
  });
  return {
    $: (selector) => container.querySelector(selector),
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (target) => { await act(async () => { target.click(); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

/** The direct children of a menu that are groups, in order. */
const groupsOf = (menu) => [...menu.children].filter(e => e.dataset.role === 'menu-group');
const labelOf = (group) => group.querySelector('[data-role="menu-group-label"]').textContent;
const inGroup = (el) => el.closest('[data-role="menu-group"]') !== null;
const indexIn = (menu, el) => [...menu.children].indexOf(el);

test('(1) the stage menu draws its groups in order, the Release… entry in the decision group, and the Open entries after the last group in no group', async () => {
  const v = await drawWith(snap());
  try {
    const stageRow = v.$('[data-role="stage-row"][data-stage-id="2a"]');
    assert.equal(stageRow !== null, true, 'stage 2a is drawn');
    await v.click(stageRow.querySelector('[data-role="stage-more"]'));
    const menu = v.$('[data-role="stage-menu"]');
    assert.equal(menu !== null, true, 'the stage menu is open');
    assert.deepEqual(groupsOf(menu).map(labelOf), ['asks jawata in the chat', 'your decision, acts here', 'your mark, acts here', 'its release'], 'the drawn groups, in order');
    const release = v.$('[data-role="release-entry"]');
    assert.equal(release !== null, true, 'the Release… entry is drawn');
    assert.equal(labelOf(release.closest('[data-role="menu-group"]')), 'your decision, acts here', 'Release… stands in the decision group');
    const planOpen = v.$('[data-role="open-stage-plan-entry"]');
    const findingsOpen = v.$('[data-role="open-stage-findings-entry"]');
    assert.equal(planOpen !== null && findingsOpen !== null, true, 'both Open entries of the stage are drawn');
    assert.equal(inGroup(planOpen) || inGroup(findingsOpen), false, 'the Open entries stand in no group');
    const lastGroup = Math.max(...groupsOf(menu).map(g => indexIn(menu, g)));
    assert.equal(indexIn(menu, planOpen) > lastGroup && indexIn(menu, findingsOpen) > lastGroup, true, 'the Open entries come after the last group');
  } finally {
    v.dispose();
  }
});

test('(2) the sprint menu holds the mark entry in its mark group, and the three Open entries after it in no group', async () => {
  const v = await drawWith(snap());
  try {
    await v.click(v.$('[data-role="sprint-more"]'));
    const menu = v.$('[data-role="sprint-menu"]');
    assert.equal(menu !== null, true, 'the sprint menu is open');
    const markGroup = groupsOf(menu).find(g => labelOf(g) === 'your mark, acts here');
    assert.equal(markGroup !== undefined, true, 'the sprint menu has the group your mark, acts here');
    const markEntry = v.$('[data-role="mark-sprint-entry"]') ?? v.$('[data-role="unmark-sprint-entry"]');
    assert.equal(markEntry !== null && markGroup.contains(markEntry), true, 'the mark group holds the mark entry');
    const opens = ['open-sprint-document-entry', 'open-sprint-plan-entry', 'open-sprint-findings-entry'].map(role => v.$(`[data-role="${role}"]`));
    assert.equal(opens.every(el => el !== null), true, 'the three Open entries are drawn');
    assert.equal(opens.some(inGroup), false, 'the Open entries stand in no group');
    const lastGroup = Math.max(...groupsOf(menu).map(g => indexIn(menu, g)));
    assert.equal(opens.every(el => indexIn(menu, el) > lastGroup), true, 'the Open entries come after the last group');
  } finally {
    v.dispose();
  }
});

test('(3) the release row menu holds Release… in its decision group, No release here in its release group, and the Open entry last in no group', async () => {
  const v = await drawWith(snap());
  try {
    await v.click(v.$('[data-role="release-more"]'));
    const menu = v.$('[data-role="release-menu"]');
    assert.equal(menu !== null, true, 'the release row menu is open');
    const release = v.$('[data-role="release-row-release-entry"]');
    const no = v.$('[data-role="release-row-no-entry"]');
    const open = v.$('[data-role="release-row-open-entry"]');
    assert.equal(release !== null && no !== null && open !== null, true, 'the three entries are drawn');
    assert.equal(labelOf(release.closest('[data-role="menu-group"]')), 'your decision, acts here', 'Release… stands in the decision group');
    assert.equal(labelOf(no.closest('[data-role="menu-group"]')), 'its release', 'No release here stands in the release group');
    assert.equal(inGroup(open), false, 'the Open entry stands in no group');
    const lastGroup = Math.max(...groupsOf(menu).map(g => indexIn(menu, g)));
    assert.equal(indexIn(menu, open) > lastGroup, true, 'the Open entry comes after the last group');
  } finally {
    v.dispose();
  }
});

test('(4) each opened menu draws one separator before every group but the first, and one before the first Open entry after a group, and none at its ends', async () => {
  const v = await drawWith(snap());
  try {
    const cases = [['[data-role="stage-more"]', 'stage-menu'], ['[data-role="sprint-more"]', 'sprint-menu'], ['[data-role="release-more"]', 'release-menu']];
    for (const [moreSelector, menuRole] of cases) {
      await v.click(v.$(moreSelector));
      const menu = v.$(`[data-role="${menuRole}"]`);
      assert.equal(menu !== null, true, `${menuRole} is open`);
      const children = [...menu.children];
      const groups = groupsOf(menu).length;
      const opens = children.filter(c => c.dataset.role !== 'menu-group' && c.dataset.role !== 'menu-separator').length;
      const separators = children.filter(c => c.dataset.role === 'menu-separator').length;
      const expected = Math.max(groups - 1, 0) + (groups > 0 && opens > 0 ? 1 : 0);
      assert.equal(separators, expected, `${menuRole} draws ${expected} separators for ${groups} groups and ${opens} Open entries`);
      assert.equal(children[0].dataset.role !== 'menu-separator', true, `${menuRole} does not start with a separator`);
      assert.equal(children[children.length - 1].dataset.role !== 'menu-separator', true, `${menuRole} does not end with a separator`);
    }
  } finally {
    v.dispose();
  }
});

test('(5) the start-up document row: the name is a span, not a button; the cut text is green; its menu holds Cut into sprints again and Open the document', async () => {
  const v = await drawWith(fixture('closed-startup-missing.json'));
  try {
    const row = v.$('[data-role="startup-document"]');
    assert.equal(row !== null, true, 'the start-up document row is drawn');
    const name = v.$('[data-role="startup-name"]');
    assert.equal(name !== null, true, 'the start-up name is drawn');
    assert.equal(name.tagName, 'SPAN', 'the start-up name is a span');
    assert.equal(v.$('button[data-role="startup-name"]') === null, true, 'no button carries the start-up name');
    assert.equal(name.getAttribute('title'), 'The first description of what you want.', 'the name keeps its title');
    const cut = v.$('[data-role="startup-cut"]');
    assert.equal(cut.getAttribute('style').includes('var(--jc-ok, #89d185)'), true, 'the cut text takes the ok colour');
    assert.equal(cut.getAttribute('title'), 'The sprints this document was cut into.', 'the cut text has its mouseover');
    await v.click(v.$('[data-role="startup-more"]'));
    const menu = v.$('[data-role="startup-menu"]');
    assert.equal(menu !== null, true, 'the start-up menu is open');
    assert.equal(menu.querySelectorAll('[data-role="startup-open-entry"]').length, 1, 'the menu holds Open the document once');
    assert.equal(menu.querySelectorAll('[data-role="startup-cut-again-entry"]').length, 1, 'the menu holds the cut entry once, by its role');
    assert.equal(menu.querySelectorAll('button').length, 2, 'the menu holds the cut entry and the open entry, and no other button');
  } finally {
    v.dispose();
  }
});

test('(6) every cell of a found sprint row after its name, except the ⋯ wrap, has a left margin of 0.5em', async () => {
  const v = await drawWith(fixture('import-found.json'));
  try {
    const found = v.$('[data-role="found-sprint"]');
    assert.equal(found !== null, true, 'a found sprint row is drawn');
    const cells = [...found.children[0].children].filter(c => c.dataset.role !== 'row-menu-wrap');
    assert.equal(cells.length >= 3, true, 'the row draws its name and at least two cells');
    assert.equal(cells.slice(1).every(c => c.style.marginLeft === '0.5em'), true, 'each cell after the name has a left margin of 0.5em');
  } finally {
    v.dispose();
  }
});
