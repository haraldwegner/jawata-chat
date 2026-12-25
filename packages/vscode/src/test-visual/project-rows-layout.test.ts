import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { Devtools, pageWhere } from './devtools';
import { sessionWithTheRecord } from './project-record';

const pause = (milliseconds: number) => new Promise(r => setTimeout(r, milliseconds));
const windowOfTheRun = () => execFileSync('xdotool', ['search', '--onlyvisible', '--name', 'Extension Development Host']).toString().trim().split('\n')[0];

/** What is read off the rows of the drawn project: one line high, the right edges of the state words and of the ⋯, the fold of a sprint against its name, and the rows below an open menu. */
interface RowsLayout {
  rows: number;
  tallRows: string[];
  stateRights: number[];
  stateKinds: string[];
  stateRoles: string[];
  stateTexts: string[];
  stateCellRights: number[];
  stateWidths: number[];
  moreRights: number[];
  foldLeftOfName: boolean;
  belowTopsBefore: number[];
  belowTopsAfter: number[];
  menuLabels: string[];
}

/** Opens every folded sprint of the page. */
const UNFOLD_SPRINTS = `(() => { const folds = [...document.querySelectorAll('[data-role="fold-sprint"][aria-expanded="false"]')]; folds.forEach(b => b.click()); return folds.length; })()`;

/** Opens every folded progress row, the lists that hold the stage rows (they are hidden until their fold is opened). */
const UNFOLD_ROWS = `(() => { const folds = [...document.querySelectorAll('[data-role="fold-row"][aria-expanded="false"]')]; folds.forEach(b => b.click()); return folds.length; })()`;

/** Reads the layout of the rows off the page and opens the menu of a visible stage row that has rows below it, so the pop-up covers them. */
const LAYOUT = `(() => {
  const rows = [...document.querySelectorAll('[data-role="stage-row"]')];
  const tallRows = rows.filter(r => { const name = r.querySelector('[data-role="stage-id"]'); return name && r.getBoundingClientRect().height > name.getBoundingClientRect().height * 1.6; }).map(r => r.dataset.stageId);
  const shown = e => e.getClientRects().length > 0;
  // every state word of the rows: to do, running and done of the stages, and the sprint's own state; each word's right edge
  const stateWords = ['mark-state', 'running', 'done-state'].flatMap(role => [...document.querySelectorAll('[data-role="' + role + '"]')].filter(shown));
  // the cell of each state word is widened, so a word sits at its cell's right edge only when it is aligned there
  const widest = Math.max(0, ...stateWords.map(s => s.getBoundingClientRect().width));
  stateWords.forEach(s => { const cell = s.parentElement; cell.style.flex = '0 0 ' + (widest + 24) + 'px'; cell.style.minWidth = '0px'; });
  const stateRights = stateWords.map(s => Math.round(s.getBoundingClientRect().right));
  const stateCellRights = stateWords.map(s => Math.round(s.parentElement.getBoundingClientRect().right));
  const stateWidths = stateWords.map(s => Math.round(s.getBoundingClientRect().width));
  const stateRoles = stateWords.map(s => s.dataset.role);
  const stateTexts = stateWords.map(s => s.textContent.trim());
  const stateKinds = [...new Set(stateWords.map(s => s.dataset.role))];
  const moreRights = [...document.querySelectorAll('[data-role="row-menu-wrap"] > button')].filter(shown).map(b => Math.round(b.getBoundingClientRect().right));
  const sprint = document.querySelector('[data-role="sprint"]');
  const fold = sprint && sprint.querySelector('[data-role="fold-sprint"]');
  const name = sprint && [...sprint.querySelectorAll('[data-role="sprint-head"] span')].find(s => s.textContent.trim() === sprint.dataset.sprint);
  const foldLeftOfName = !!(fold && name) && fold.getBoundingClientRect().left < name.getBoundingClientRect().left;
  // a visible stage row that has rows below it (not the last), so the pop-up covers rows
  const row = rows.find(r => r.nextElementSibling !== null && shown(r) && r.querySelector('[data-role="row-menu-wrap"]') !== null) || null;
  const wrap = row && row.querySelector('[data-role="row-menu-wrap"]');
  const below = () => (row ? [...row.parentElement.children].slice([...row.parentElement.children].indexOf(row) + 1).map(e => Math.round(e.getBoundingClientRect().top)) : []);
  const belowTopsBefore = below();
  if (wrap) { wrap.querySelector('button').click(); }
  return { rows: rows.length, tallRows, stateRights, stateKinds, stateRoles, stateTexts, stateCellRights, stateWidths, moreRights, foldLeftOfName, belowTopsBefore, belowTopsAfter: [], menuLabels: [] };
})()`;

/** Reads the rows below the row whose menu is open (drawn once the page has painted it). */
const BELOW_AFTER = `(() => {
  const row = [...document.querySelectorAll('[data-role="stage-row"]')].find(r => r.nextElementSibling !== null && r.getClientRects().length > 0 && r.querySelector('[data-role="row-menu-wrap"]') !== null) || null;
  const siblings = row ? [...row.parentElement.children] : [];
  return siblings.slice(siblings.indexOf(row) + 1).map(e => Math.round(e.getBoundingClientRect().top));
})()`;

/** Opens the menu of the first visible MARKED stage row (its to-do word is drawn), which carries the group "your mark, acts here". */
const OPEN_MARKED = `(() => {
  const wrap = [...document.querySelectorAll('[data-role="stage-row"]')].find(r => r.getClientRects().length > 0 && r.querySelector('[data-role="mark-state"]') !== null && r.querySelector('[data-role="row-menu-wrap"]') !== null);
  const button = wrap && wrap.querySelector('[data-role="row-menu-wrap"] > button');
  if (!button) { return false; }
  // the menu of this very row may be open already (it was the row whose rows below were measured): a second click would close it
  if (!wrap.querySelector('[data-role="row-menu-wrap"] > div')) { button.click(); }
  return true;
})()`;

/** Reads the group labels of the open menu of the marked row, once the page has drawn it. */
const MARKED_LABELS = `(() => {
  const wrap = [...document.querySelectorAll('[data-role="stage-row"]')].find(r => r.getClientRects().length > 0 && r.querySelector('[data-role="mark-state"]') !== null && r.querySelector('[data-role="row-menu-wrap"]') !== null);
  const menu = wrap && wrap.querySelector('[data-role="row-menu-wrap"] > div');
  return menu ? [...menu.querySelectorAll('[data-role="menu-group-label"], .menu-group-label')].map(l => l.textContent.trim()) : [];
})()`;

/**
 * Visual, 28i R1.2-3 round 2, T1: the rows of the Jawata Project Manager are laid out as one line each, the state words and the ⋯ keep
 * one right edge, the fold ▾ of a sprint is before its name, and an open row menu is a pop-up over the rows below it, in three labelled
 * groups. The window is started with a debugging port (`.vscode-test.project-rows.mjs`). Writes a picture to JAWATA_ROWS_OUT; it does
 * nothing when the run does not ask for it.
 */
suite('Visual: the rows of the Jawata Project Manager are laid out in lines', function () {
  this.timeout(240000);
  let folder: string | undefined;

  suiteTeardown(async () => {
    if (!process.env.JAWATA_ROWS_OUT) { return; }
    await vscode.commands.executeCommand('jawataChat.disconnectAgent');
    await vscode.workspace.getConfiguration('jawataChat').update('agent', undefined, vscode.ConfigurationTarget.Global);
    if (folder) { fs.rmSync(folder, { recursive: true, force: true }); }
  });

  test('one line a row, one right edge for the state words and the ⋯, the fold before the name, the pop-up over the rows', async function () {
    const out = process.env.JAWATA_ROWS_OUT;
    if (!out) { this.skip(); }
    const port = Number(process.env.JAWATA_ROWS_PORT ?? 9336);
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jawata-project-rows-'));

    await vscode.commands.executeCommand('jawataChat.disconnectAgent');
    await vscode.workspace.getConfiguration('jawataChat').update('agent', {
      command: process.env.npm_node_execpath || 'node',
      args: [require.resolve('@jawata/acp-contract/replay'), sessionWithTheRecord(folder)],
    }, vscode.ConfigurationTarget.Global);
    await vscode.commands.executeCommand('jawataChat.connectAgent', 'agent');
    await vscode.commands.executeCommand('workbench.view.explorer');
    await vscode.commands.executeCommand('jawataChat.project.focus');
    await pause(6000);

    const devtools = await Devtools.open(port);
    try {
      const project = await pageWhere(devtools, `document.querySelector('.project-view')`);
      await project.evaluate(UNFOLD_SPRINTS);
      await pause(500);
      await project.evaluate(UNFOLD_ROWS);
      await pause(500);
      const layout = await project.evaluate(LAYOUT) as RowsLayout;
      await pause(300);
      layout.belowTopsAfter = await project.evaluate(BELOW_AFTER) as number[];
      assert.ok(layout.rows > 0, 'the page draws stage rows');
      assert.deepStrictEqual(layout.tallRows, [], `every row is one line high; taller rows: ${layout.tallRows.join(', ')}`);
      assert.ok(layout.stateKinds.length >= 2, `the visible rows show state words of at least two kinds: ${layout.stateKinds.join(', ')}`);
      assert.ok(new Set(layout.stateRights).size === 1, `the state words (${layout.stateKinds.join(', ')}) share one right edge: ${layout.stateRights.join(', ')}`);
      layout.stateRoles.forEach((role, i) => assert.ok(Math.abs(layout.stateRights[i] - layout.stateCellRights[i]) <= 1, `${layout.stateTexts[i]} (${role}) sits at its cell's right edge: word ${layout.stateRights[i]}, cell ${layout.stateCellRights[i]}`));
      assert.ok(new Set(layout.stateWidths).size >= 2, `the visible state words differ in width: ${layout.stateWidths.join(', ')}`);
      assert.ok(new Set(layout.moreRights).size <= 1, `the ⋯ buttons share one right edge: ${layout.moreRights.join(', ')}`);
      assert.ok(layout.foldLeftOfName, 'the fold ▾ of a sprint lies left of its name');
      assert.ok(layout.belowTopsBefore.length > 0, 'a stage row with rows below it was found, and its menu opened');
      assert.deepStrictEqual(layout.belowTopsAfter, layout.belowTopsBefore, 'with the row menu open the rows below keep their top (the menu is a pop-up over them)');
      assert.ok(await project.evaluate(OPEN_MARKED), 'a marked stage row is drawn with its row menu');
      await pause(300);
      layout.menuLabels = await project.evaluate(MARKED_LABELS) as string[];
      for (const label of ['asks jawata in the chat', 'your mark, acts here', 'its release']) {
        assert.ok(layout.menuLabels.includes(label), `the row menu has the group label "${label}": ${layout.menuLabels.join(' | ')}`);
      }
      execFileSync('import', ['-window', windowOfTheRun(), path.join(out, 'project-rows-layout.png')]);
    } finally { devtools.close(); }
  });
});
