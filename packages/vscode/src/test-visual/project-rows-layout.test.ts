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
  moreRights: number[];
  foldLeftOfName: boolean;
  belowTopsBefore: number[];
  belowTopsAfter: number[];
  menuLabels: string[];
}

/** Reads the layout of the rows off the page; opens the first row's ⋯ menu for the last part. */
const LAYOUT = `(() => {
  const rows = [...document.querySelectorAll('[data-role="stage-row"]')];
  const tallRows = rows.filter(r => { const name = r.querySelector('[data-role="stage-id"]'); return name && r.getBoundingClientRect().height > name.getBoundingClientRect().height * 1.6; }).map(r => r.dataset.stageId);
  const shown = e => e.getClientRects().length > 0;
  const stateRights = [...document.querySelectorAll('[data-role="sprint-state"]')].filter(shown).map(s => Math.round(s.getBoundingClientRect().right));
  const moreRights = [...document.querySelectorAll('[data-role="row-menu-wrap"] > button')].filter(shown).map(b => Math.round(b.getBoundingClientRect().right));
  const sprint = document.querySelector('[data-role="sprint"]');
  const fold = sprint && sprint.querySelector('[data-role="fold-sprint"]');
  const name = sprint && [...sprint.querySelectorAll('[data-role="sprint-head"] span')].find(s => s.textContent.trim() === sprint.dataset.sprint);
  const foldLeftOfName = !!(fold && name) && fold.getBoundingClientRect().left < name.getBoundingClientRect().left;
  const wrap = document.querySelector('[data-role="stage-row"][data-marked="true"] [data-role="row-menu-wrap"]');
  const row = wrap && wrap.closest('[data-role="stage-row"]');
  const below = () => (row ? [...row.parentElement.children].slice([...row.parentElement.children].indexOf(row) + 1).map(e => Math.round(e.getBoundingClientRect().top)) : []);
  const belowTopsBefore = below();
  if (wrap) { wrap.querySelector('button').click(); }
  const menu = wrap && wrap.querySelector('div');
  const labels = menu ? [...menu.querySelectorAll('[data-role="menu-group-label"], .menu-group-label')].map(l => l.textContent.trim()) : [];
  const belowTopsAfter = below();
  return { rows: rows.length, tallRows, stateRights, moreRights, foldLeftOfName, belowTopsBefore, belowTopsAfter, menuLabels: labels };
})()`;

/** Reads the rows below the first row's menu and the group labels of that menu, once the page has drawn the open menu. */
const MENU_AFTER = `(() => {
  const wrap = document.querySelector('[data-role="stage-row"][data-marked="true"] [data-role="row-menu-wrap"]');
  const row = wrap && wrap.closest('[data-role="stage-row"]');
  const siblings = row ? [...row.parentElement.children] : [];
  const belowTopsAfter = siblings.slice(siblings.indexOf(row) + 1).map(e => Math.round(e.getBoundingClientRect().top));
  const menu = wrap && wrap.querySelector('div');
  const menuLabels = menu ? [...menu.querySelectorAll('[data-role="menu-group-label"]')].map(l => l.textContent.trim()) : [];
  return { belowTopsAfter, menuLabels };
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
      const layout = await project.evaluate(LAYOUT) as RowsLayout;
      await pause(300);
      const menu = await project.evaluate(MENU_AFTER) as { belowTopsAfter: number[]; menuLabels: string[] };
      layout.belowTopsAfter = menu.belowTopsAfter;
      layout.menuLabels = menu.menuLabels;
      assert.ok(layout.rows > 0, 'the page draws stage rows');
      assert.deepStrictEqual(layout.tallRows, [], `every row is one line high; taller rows: ${layout.tallRows.join(', ')}`);
      assert.ok(new Set(layout.stateRights).size <= 1, `the state words share one right edge: ${layout.stateRights.join(', ')}`);
      assert.ok(new Set(layout.moreRights).size <= 1, `the ⋯ buttons share one right edge: ${layout.moreRights.join(', ')}`);
      assert.ok(layout.foldLeftOfName, 'the fold ▾ of a sprint lies left of its name');
      assert.deepStrictEqual(layout.belowTopsAfter, layout.belowTopsBefore, 'with the row menu open the rows below keep their top (the menu is a pop-up over them)');
      for (const label of ['asks jawata in the chat', 'your mark, acts here', 'its release']) {
        assert.ok(layout.menuLabels.includes(label), `the row menu has the group label "${label}": ${layout.menuLabels.join(' | ')}`);
      }
      execFileSync('import', ['-window', windowOfTheRun(), path.join(out, 'project-rows-layout.png')]);
    } finally { devtools.close(); }
  });
});
