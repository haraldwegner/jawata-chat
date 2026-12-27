// T2b (28i R1.2-3 round 4): the Stages row, the plan's order, the release rows beside their stages.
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

/** Draws the page. The caller disposes it. */
async function drawWith(snapshot, props = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(ProjectView, { snapshot, onCommand() {}, onOpen() {}, ...props }));
  });
  return {
    container,
    $$: (selector) => [...container.querySelectorAll(selector)],
    click: async (target) => { await act(async () => { target.click(); }); },
    dispose: () => { act(() => root.unmount()); container.remove(); },
  };
}

const FOLLOWING = 4; // Node.DOCUMENT_POSITION_FOLLOWING
/** True when b stands after a in the document. */
const precedes = (a, b) => Boolean(a.compareDocumentPosition(b) & FOLLOWING);
const openSprints = (snapshot) => snapshot.sprints.filter(s => (s.standing ?? 'open') !== 'closed');
const sectionOf = (v, name) => v.$$(`section[data-role="sprint"][data-sprint="${name}"]`)[0] ?? null;
const planOrder = (sprint) => [...sprint.stages].sort((a, b) => a.order - b.order);
const FIXTURES = ['stages-28h-bugfixes.json', 'marked-three.json', 'marked-two.json', 'release-states.json', 'deliverables-fixes-additions.json'];
const COUNT_TITLE = 'Stages closed or released, of the stages the plan names. Release rows are not counted.';

/** The stage ids that a drawn non-release progress row names (an unplaced row is never drawn). */
const namedByDrawnRows = (sprint) => new Set(
  (sprint.progress ?? []).filter(r => r.row !== 'unplaced' && r.row !== 'release').flatMap(r => r.stages)
);

for (const fixtureName of FIXTURES) {
  test(`(1) within a sprint the phases, the stages-count, the stages-list and the progress list stand in that order (${fixtureName})`, async () => {
    const snapshot = fixture(fixtureName);
    const v = await drawWith(snapshot);
    try {
      for (const sprint of openSprints(snapshot)) {
        const section = sectionOf(v, sprint.name);
        assert.ok(section, `sprint ${sprint.name} is drawn`);
        if (sprint.stages.length > 0) {
          assert.equal(section.querySelector('[data-role="stages-list"]') !== null, true, `${sprint.name}: the stages-list is drawn`);
        }
        const parts = [
          ['phases', section.querySelector('[data-role="phases"]')],
          ['stages-count', section.querySelector('[data-role="stages-count"]')],
          ['stages-list', section.querySelector('[data-role="stages-list"]')],
          ['progress', section.querySelector('[data-role="progress"]')],
        ].filter(([, el]) => el !== null);
        for (let i = 1; i < parts.length; i++) {
          assert.equal(precedes(parts[i - 1][1], parts[i][1]), true, `${sprint.name}: ${parts[i - 1][0]} stands before ${parts[i][0]}`);
        }
      }
    } finally {
      v.dispose();
    }
  });

  test(`(2) the stages-count row holds the fold, the name Stages and the figure with its mouseover, in that order (${fixtureName})`, async () => {
    const snapshot = fixture(fixtureName);
    const v = await drawWith(snapshot);
    try {
      for (const sprint of openSprints(snapshot).filter(s => s.stagesTotal > 0)) {
        const section = sectionOf(v, sprint.name);
        assert.ok(section, `sprint ${sprint.name} is drawn`);
        const row = section.querySelector('[data-role="stages-count"]');
        assert.equal(row !== null, true, `${sprint.name}: the stages-count row is drawn`);
        const fold = row.querySelector('[data-role="fold-stages"]');
        const name = row.querySelector('[data-role="stages-count-name"]');
        const figure = row.querySelector('[data-role="stages-count-figure"]');
        assert.equal(fold !== null && name !== null && figure !== null, true, `${sprint.name}: the row holds fold-stages, the name and the figure`);
        assert.equal(fold.getAttribute('aria-expanded'), 'true', `${sprint.name}: the fold is open by default`);
        assert.equal(precedes(fold, name), true, `${sprint.name}: the fold stands before the name`);
        assert.equal(precedes(name, figure), true, `${sprint.name}: the name stands before the figure`);
        assert.equal(name.textContent, 'Stages', `${sprint.name}: the name reads Stages`);
        assert.equal(figure.textContent, `${sprint.stagesDone} of ${sprint.stagesTotal}`, `${sprint.name}: the figure reads done of total`);
        assert.equal(figure.getAttribute('title'), COUNT_TITLE, `${sprint.name}: the figure's mouseover`);
      }
    } finally {
      v.dispose();
    }
  });

  test(`(3) the stage rows of the stages-list stand in the plan's order, and no stage id appears twice in the sprint (${fixtureName})`, async () => {
    const snapshot = fixture(fixtureName);
    const v = await drawWith(snapshot);
    try {
      for (const sprint of openSprints(snapshot)) {
        const section = sectionOf(v, sprint.name);
        assert.ok(section, `sprint ${sprint.name} is drawn`);
        const list = section.querySelector('[data-role="stages-list"]');
        if (sprint.stages.length > 0) {
          assert.equal(list !== null, true, `${sprint.name}: the stages-list is drawn`);
        }
        const drawnIds = list ? [...list.querySelectorAll(':scope > [data-role="stage-row"]')].map(el => el.getAttribute('data-stage-id')) : [];
        const named = namedByDrawnRows(sprint);
        const expected = planOrder(sprint).map(s => s.id).filter(id => !named.has(id));
        assert.deepEqual(drawnIds, expected, `${sprint.name}: the stages-list holds the plan's stages in plan order`);
        const allIds = section.querySelectorAll('[data-role="stage-row"]').length;
        const uniqueIds = new Set([...section.querySelectorAll('[data-role="stage-row"]')].map(el => el.getAttribute('data-stage-id'))).size;
        assert.equal(uniqueIds === allIds, true, `${sprint.name}: no stage id appears twice`);
      }
    } finally {
      v.dispose();
    }
  });

  test(`(4) each release row is a child of the stages-list, right after the last stage row it names, or last when it names none in the list (${fixtureName})`, async () => {
    const snapshot = fixture(fixtureName);
    const v = await drawWith(snapshot);
    try {
      for (const sprint of openSprints(snapshot)) {
        const section = sectionOf(v, sprint.name);
        assert.ok(section, `sprint ${sprint.name} is drawn`);
        const list = section.querySelector('[data-role="stages-list"]');
        const releases = [...section.querySelectorAll('[data-role="progress-row"][data-row="release"]')];
        for (const release of releases) {
          const name = release.getAttribute('data-name');
          const progressRow = (sprint.progress ?? []).find(r => r.row === 'release' && r.name === name);
          assert.ok(progressRow, `${sprint.name}: the release row ${name} is in the snapshot`);
          assert.equal(list !== null && release.parentElement === list, true, `${sprint.name}: release ${name} stands inside the stages-list`);
          assert.equal(release.querySelector('[data-role="fold-row"]') === null, true, `${sprint.name}: release ${name} has no fold`);
          assert.equal(release.querySelector('[data-role="row-stages"]') === null, true, `${sprint.name}: release ${name} holds no row-stages list`);
          const kids = [...list.children];
          const idx = kids.indexOf(release);
          const namedIdx = kids
            .map((el, i) => ({ el, i }))
            .filter(({ el }) => el.getAttribute('data-role') === 'stage-row' && progressRow.stages.includes(el.getAttribute('data-stage-id')))
            .map(x => x.i);
          const want = namedIdx.length > 0 ? Math.max(...namedIdx) + 1 : kids.length - 1;
          assert.equal(idx, want, `${sprint.name}: release ${name} stands after the last stage it names in the list`);
        }
        const snapshotReleases = (sprint.progress ?? []).filter(r => r.row === 'release').length;
        assert.equal(releases.length, snapshotReleases, `${sprint.name}: every release row of the snapshot is drawn (drawn ${releases.length} of ${snapshotReleases})`);
      }
    } finally {
      v.dispose();
    }
  });

  test(`(5) no marked stage row is hidden in the page as first drawn (${fixtureName})`, async () => {
    const snapshot = fixture(fixtureName);
    const v = await drawWith(snapshot);
    try {
      for (const sprint of openSprints(snapshot)) {
        const section = sectionOf(v, sprint.name);
        assert.ok(section, `sprint ${sprint.name} is drawn`);
        for (const row of section.querySelectorAll('[data-role="stage-row"][data-marked="true"]')) {
          const id = row.getAttribute('data-stage-id');
          assert.equal(row.closest('[hidden]') === null, true, `${sprint.name}: marked stage ${id} is not hidden`);
        }
      }
    } finally {
      v.dispose();
    }
  });

  test(`(6) the non-release progress rows stay in the progress list after the stages-list, and their stages are not drawn again in it (${fixtureName})`, async () => {
    const snapshot = fixture(fixtureName);
    const v = await drawWith(snapshot);
    try {
      for (const sprint of openSprints(snapshot)) {
        const section = sectionOf(v, sprint.name);
        assert.ok(section, `sprint ${sprint.name} is drawn`);
        const list = section.querySelector('[data-role="stages-list"]');
        const progress = section.querySelector('[data-role="progress"]');
        const others = (sprint.progress ?? []).filter(r => r.row !== 'unplaced' && r.row !== 'release');
        for (const r of others) {
          const el = [...section.querySelectorAll('[data-role="progress-row"]')]
            .find(p => p.getAttribute('data-row') === r.row && p.getAttribute('data-name') === r.name);
          assert.ok(el, `${sprint.name}: the progress row ${r.name} is drawn`);
          assert.equal(progress !== null && progress.contains(el), true, `${sprint.name}: the progress row ${r.name} stands in the progress list`);
        }
        if (list && progress) {
          assert.equal(precedes(list, progress), true, `${sprint.name}: the stages-list stands before the progress list`);
        }
        const listIds = list ? [...list.querySelectorAll(':scope > [data-role="stage-row"]')].map(el => el.getAttribute('data-stage-id')) : [];
        const named = namedByDrawnRows(sprint);
        if (fixtureName === 'deliverables-fixes-additions.json' && sprint.progress) {
          assert.equal(named.size > 0, true, `${sprint.name}: a non-release row names a stage in this fixture`);
        }
        const doubled = listIds.filter(id => named.has(id));
        assert.deepEqual(doubled, [], `${sprint.name}: stage ${doubled.join(', ')} is named by a non-release row and drawn again in the stages-list`);
      }
    } finally {
      v.dispose();
    }
  });

  test(`(7) clicking fold-stages hides the stages-list and keeps the count row, and a second click draws the same stage rows again (${fixtureName})`, async () => {
    const snapshot = fixture(fixtureName);
    const v = await drawWith(snapshot);
    try {
      for (const sprint of openSprints(snapshot).filter(s => s.stagesTotal > 0)) {
        const selector = `section[data-role="sprint"][data-sprint="${sprint.name}"] [data-role="fold-stages"]`;
        const before = sectionOf(v, sprint.name).querySelectorAll(':scope [data-role="stages-list"] > [data-role="stage-row"]').length;
        await v.click(v.$$(selector)[0]);
        const folded = sectionOf(v, sprint.name);
        assert.equal(folded.querySelector('[data-role="stages-list"]') === null, true, `${sprint.name}: the stages-list is not drawn when the stages fold is closed`);
        assert.equal(folded.querySelector('[data-role="stages-count"]') !== null, true, `${sprint.name}: the count row stays`);
        await v.click(v.$$(selector)[0]);
        const reopened = sectionOf(v, sprint.name);
        const after = reopened.querySelectorAll(':scope [data-role="stages-list"] > [data-role="stage-row"]').length;
        assert.equal(after, before, `${sprint.name}: the same stage rows are drawn again`);
      }
    } finally {
      v.dispose();
    }
  });
}
