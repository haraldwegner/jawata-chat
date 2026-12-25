import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { Devtools, pageWhere } from './devtools';
import { sessionWithTheRecord, sprintNamesOf } from './project-record';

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

  test('at 300 and 350 px no state word, count or sprint line is cut and the release question\'s Cancel is in view', async function () {
    const out = process.env.JAWATA_ROWS_OUT;
    if (!out) { this.skip(); }
    const port = Number(process.env.JAWATA_ROWS_PORT ?? 9336);
    folder = folder ?? fs.mkdtempSync(path.join(os.tmpdir(), 'jawata-project-rows-'));
    const fixtures = ['release-states.json', 'closed-startup-missing.json', 'marked-three.json', 'stages-28h-bugfixes.json'];
    const widths = [300, 350];
    const required = ['released', 'after 2a', 'waits for you', 'run stops here', 'document missing'];
    const problems: string[] = [];
    const words = new Set<string>();
    const diag: string[] = [];
    let questions = 0;

    for (const fixture of fixtures) {
      await vscode.commands.executeCommand('jawataChat.disconnectAgent');
      await vscode.workspace.getConfiguration('jawataChat').update('agent', {
        command: process.env.npm_node_execpath || 'node',
        args: [require.resolve('@jawata/acp-contract/replay'), sessionWithTheRecord(folder, fixture)],
      }, vscode.ConfigurationTarget.Global);
      await vscode.commands.executeCommand('jawataChat.connectAgent', 'agent');
      await vscode.commands.executeCommand('workbench.view.explorer');
      await vscode.commands.executeCommand('jawataChat.project.focus');
      await pause(6000);

      let devtools = await Devtools.open(port);
      try {
        let project = await pageWhere(devtools, `document.querySelector('.project-view')`);
        await project.evaluate(UNFOLD_SPRINTS);
        await pause(500);
        await project.evaluate(UNFOLD_ROWS);
        await pause(500);
        const expected = sprintNamesOf(fixture);
        const drawn = await project.evaluate(DRAWN_SPRINTS) as string[];
        if (JSON.stringify([...drawn].sort()) !== JSON.stringify([...expected].sort())) {
          devtools.close();
          await vscode.commands.executeCommand('workbench.action.webview.reloadWebviewAction');
          await vscode.commands.executeCommand('jawataChat.project.focus');
          await pause(6000);
          devtools = await Devtools.open(port);
          project = await pageWhere(devtools, `document.querySelector('.project-view')`);
          await project.evaluate(UNFOLD_SPRINTS);
          await pause(500);
          await project.evaluate(UNFOLD_ROWS);
          await pause(500);
          const again = await project.evaluate(DRAWN_SPRINTS) as string[];
          if (JSON.stringify([...again].sort()) !== JSON.stringify([...expected].sort())) {
            problems.push(`${fixture}: the page drew ${again.join(', ')}, not ${expected.join(', ')}`);
            continue;
          }
        }
        for (const width of widths) {
          await project.evaluate(setWidth(width));
          await pause(300);
          const asked = await project.evaluate(OPEN_RELEASE_QUESTION) as boolean;
          await pause(300);
          const m = await project.evaluate(MEASURE) as Measure;
          if (asked) { questions += 1; }
          m.words.forEach(w => words.add(w));
          diag.push(`${fixture} at ${width} px: sprints [${m.sprints.join(', ')}]; release-state ${m.releaseStateDom} in the DOM, ${m.releaseStateDrawn} drawn; document-missing ${m.documentMissingDom} in the DOM, ${m.documentMissingDrawn} drawn; progress-row ${m.progressRows} in the DOM`);
          for (const cut of m.cut) { problems.push(`${fixture} at ${width} px: ${cut} is cut`); }
          if (asked && (m.cancelRight < 0 || m.cancelRight > m.rootRight + 0.5)) {
            problems.push(`${fixture} at ${width} px: the release question's Cancel is not in view (right edge ${m.cancelRight}, page right edge ${m.rootRight})`);
          }
          if (m.rootScroll > m.rootClient + 1) { problems.push(`${fixture} at ${width} px: a sideways scrollbar (scroll ${m.rootScroll}, client ${m.rootClient})`); }
        }
      } finally { devtools.close(); }
    }

    const missing = required.filter(text => ![...words].some(w => w.includes(text)));
    assert.deepStrictEqual(problems, [], problems.join('\n'));
    assert.deepStrictEqual(missing, [], `the measured texts lack: ${missing.join(', ')}\n${diag.join('\n')}`);
    assert.ok([...words].some(w => /marked/.test(w)), 'no sprint state word with a count of marked stages was measured');
    assert.ok(questions > 0, 'no fixture offered the release question to open');
  });

  test('at 300 and 350 px the ⋯ of a row stays on the first line of the row, the parts of a document row keep a gap between them, and the ⋯ also takes its own room: no text of its row lies under it, it stays within its row and touches no other row', async function () {
    const out = process.env.JAWATA_ROWS_OUT;
    if (!out) { this.skip(); }
    const port = Number(process.env.JAWATA_ROWS_PORT ?? 9336);
    folder = folder ?? fs.mkdtempSync(path.join(os.tmpdir(), 'jawata-project-rows-'));
    const fixtures = ['marked-three.json', 'marked-two.json', 'single-paused.json', 'closed-startup-missing.json', 'release-states.json', 'stages-28h-bugfixes.json'];
    const widths = [300, 350];
    const problems: string[] = [];
    const diag: string[] = [];
    let rowsMeasured = 0;
    let moreMeasured = 0;
    let gapPairsMeasured = 0;

    for (const fixture of fixtures) {
      await vscode.commands.executeCommand('jawataChat.disconnectAgent');
      await vscode.workspace.getConfiguration('jawataChat').update('agent', {
        command: process.env.npm_node_execpath || 'node',
        args: [require.resolve('@jawata/acp-contract/replay'), sessionWithTheRecord(folder, fixture)],
      }, vscode.ConfigurationTarget.Global);
      await vscode.commands.executeCommand('jawataChat.connectAgent', 'agent');
      await vscode.commands.executeCommand('workbench.view.explorer');
      await vscode.commands.executeCommand('jawataChat.project.focus');
      await pause(6000);

      let devtools = await Devtools.open(port);
      try {
        let project = await pageWhere(devtools, `document.querySelector('.project-view')`);
        await project.evaluate(UNFOLD_SPRINTS);
        await pause(500);
        await project.evaluate(UNFOLD_ROWS);
        await pause(500);
        const expected = sprintNamesOf(fixture);
        const drawn = await project.evaluate(DRAWN_SPRINTS) as string[];
        if (JSON.stringify([...drawn].sort()) !== JSON.stringify([...expected].sort())) {
          devtools.close();
          await vscode.commands.executeCommand('workbench.action.webview.reloadWebviewAction');
          await vscode.commands.executeCommand('jawataChat.project.focus');
          await pause(6000);
          devtools = await Devtools.open(port);
          project = await pageWhere(devtools, `document.querySelector('.project-view')`);
          await project.evaluate(UNFOLD_SPRINTS);
          await pause(500);
          await project.evaluate(UNFOLD_ROWS);
          await pause(500);
          const again = await project.evaluate(DRAWN_SPRINTS) as string[];
          if (JSON.stringify([...again].sort()) !== JSON.stringify([...expected].sort())) {
            problems.push(`${fixture}: the page drew ${again.join(', ')}, not ${expected.join(', ')}`);
            continue;
          }
        }
        for (const width of widths) {
          await project.evaluate(setWidth(width));
          await pause(300);
          const m = await project.evaluate(MEASURE_LINES) as LinesMeasure;
          rowsMeasured += m.rowsMeasured;
          moreMeasured += m.moreMeasured;
          gapPairsMeasured += m.gapPairsMeasured;
          diag.push(`${fixture} at ${width} px: rows ${m.rowsMeasured}, ⋯ ${m.moreMeasured}, gap pairs ${m.gapPairsMeasured}; ⋯ on a line of its own ${m.moreOnOwnLine.length}; parts run together ${m.partsRunTogether.length}; text under a ⋯ (a) ${m.textUnderMore.length}; a ⋯ over another row (b) ${m.moreOverlapsOtherRow.length}; a ⋯ taller than its row (c) ${m.moreTallerThanRow.length}`);
          for (const p of m.moreOnOwnLine) { problems.push(`${fixture} at ${width} px: ${p}`); }
          for (const p of m.partsRunTogether) { problems.push(`${fixture} at ${width} px: ${p}`); }
          for (const p of m.textUnderMore) { problems.push(`${fixture} at ${width} px: ${p}`); }
          for (const p of m.moreOverlapsOtherRow) { problems.push(`${fixture} at ${width} px: ${p}`); }
          for (const p of m.moreTallerThanRow) { problems.push(`${fixture} at ${width} px: ${p}`); }
        }
      } finally { devtools.close(); }
    }

    assert.ok(rowsMeasured > 0, 'the page draws rows to measure');
    assert.ok(moreMeasured > 0, 'the page draws ⋯ buttons to measure');
    assert.ok(gapPairsMeasured > 0, 'the page draws document-row parts that sit on one line, so a gap can be measured');
    assert.deepStrictEqual(problems, [], `${problems.join('\n')}\n${diag.join('\n')}`);
  });
});

interface Measure {
  words: string[];
  cut: string[];
  cancelRight: number;
  rootRight: number;
  rootScroll: number;
  rootClient: number;
  sprints: string[];
  releaseStateDom: number;
  releaseStateDrawn: number;
  documentMissingDom: number;
  documentMissingDrawn: number;
  progressRows: number;
}

/** Sets the width of the page's root, so the page is drawn at the side bar's width. */
const setWidth = (px: number) => "(() => { const root = document.querySelector('.project-view'); root.style.width = '" + px + "px'; root.style.maxWidth = '" + px + "px'; return true; })()";

/** Opens the release question where the page offers it (the first stage menu that holds Release…); true when it is open. */
const OPEN_RELEASE_QUESTION = `(() => {
  if (document.querySelector('[data-role="question"]')) { return true; }
  for (const more of [...document.querySelectorAll('[data-role="stage-more"]')]) {
    more.click();
    const entry = document.querySelector('[data-role="release-entry"]');
    if (entry) { entry.click(); return true; }
    more.click();
  }
  return false;
})()`;

/** The names of the sprints the page draws, in order. */
const DRAWN_SPRINTS = `[...document.querySelectorAll('[data-role="sprint"]')].map(s => s.dataset.sprint)`;

/** What the layout measurement of one page finds: the ⋯ buttons that sit on a line of their own, the parts of a document row that run together, and what was measured. */
interface LinesMeasure {
  moreOnOwnLine: string[];
  partsRunTogether: string[];
  rowsMeasured: number;
  moreMeasured: number;
  gapPairsMeasured: number;
  /** Text of a row line that is laid out under the ⋯ button of that row (more than 0.5 px both ways). */
  textUnderMore: string[];
  /** A ⋯ button that overlaps (more than 0.5 px both ways) a drawn row other than its own. */
  moreOverlapsOtherRow: string[];
  /** A ⋯ button that is taller than its own row line, or reaches past its top or bottom by more than 0.5 px. */
  moreTallerThanRow: string[];
}

/** Measures every drawn ⋯ against the first part of its row line, and every two neighbouring parts of a document row that sit on one visual line for a gap of at least 2 px. */
const MEASURE_LINES = `(() => {
  const TOLERANCE = 3;
  const shown = e => e.getClientRects().length > 0;
  const moreOnOwnLine = [];
  const textUnderMore = [];
  const moreOverlapsOtherRow = [];
  const moreTallerThanRow = [];
  const partsRunTogether = [];
  let gapPairsMeasured = 0;
  const docRows = [...document.querySelectorAll('[data-role="phase"], [data-role="startup-document"], [data-role="closed-document"]')].filter(shown);
  const stageRows = [...document.querySelectorAll('[data-role="stage-row"]')].filter(shown);
  const buttons = [...document.querySelectorAll('[data-role="row-menu-wrap"] > button')].filter(shown);
  // Two rectangles overlap when they share more than 0.5 px both horizontally and vertically.
  const overlaps = (x, y) => Math.min(x.right, y.right) - Math.max(x.left, y.left) > 0.5 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 0.5;
  // Every drawn row: each stage row and each element that holds a ⋯ wrap (a row line).
  const rowLines = [...new Set([...stageRows, ...buttons.map(b => b.parentElement.parentElement)])];
  for (const b of buttons) {
    const wrap = b.parentElement;
    const line = wrap.parentElement;
    const br = b.getBoundingClientRect();
    const lr = line.getBoundingClientRect();
    const label = line.textContent.trim().slice(0, 40);
    // (a) text of the row line, outside the ⋯ wrap, whose drawn rectangles lie under this ⋯ button.
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (wrap.contains(node) || !node.textContent.trim()) { continue; }
      const range = document.createRange();
      range.selectNodeContents(node);
      if ([...range.getClientRects()].some(rr => overlaps(rr, br))) {
        textUnderMore.push('(a) the text "' + node.textContent.trim().slice(0, 40) + '" of the row "' + label + '" lies under its ⋯ (⋯ left ' + Math.round(br.left) + ' right ' + Math.round(br.right) + ', top ' + Math.round(br.top) + ' bottom ' + Math.round(br.bottom) + ')');
      }
    }
    // (b) this ⋯ overlaps a drawn row other than its own row line (and the elements that contain or sit in it).
    for (const other of rowLines) {
      if (other === line || other.contains(line) || line.contains(other) || !shown(other)) { continue; }
      if (overlaps(other.getBoundingClientRect(), br)) {
        moreOverlapsOtherRow.push('(b) the ⋯ of the row "' + label + '" overlaps the row "' + other.textContent.trim().slice(0, 40) + '"');
      }
    }
    // (c) this ⋯ is taller than its own row line, or reaches above its top or below its bottom.
    if (br.height > lr.height + 0.5 || br.top < lr.top - 0.5 || br.bottom > lr.bottom + 0.5) {
      moreTallerThanRow.push('(c) the ⋯ of the row "' + label + '" is taller than its row or reaches past it (⋯ top ' + Math.round(br.top) + ' bottom ' + Math.round(br.bottom) + ', row top ' + Math.round(lr.top) + ' bottom ' + Math.round(lr.bottom) + ')');
    }
    const parts = [...line.children].filter(e => e !== wrap && shown(e));
    if (parts.length === 0) { continue; }
    const lineTop = line.getBoundingClientRect().top;
    const buttonTop = b.getBoundingClientRect().top;
    const firstBottom = parts[0].getBoundingClientRect().bottom;
    const onFirstLine = buttonTop < firstBottom && buttonTop <= lineTop + TOLERANCE;
    if (!onFirstLine) {
      moreOnOwnLine.push('the ⋯ of "' + line.textContent.trim().slice(0, 40) + '" is on a line of its own (top ' + Math.round(buttonTop) + ', row top ' + Math.round(lineTop) + ')');
    }
  }
  for (const r of docRows) {
    const line = r.dataset.role === 'phase' ? r.firstElementChild : r;
    const parts = [...line.children].filter(e => !e.matches('[data-role="row-menu-wrap"]') && shown(e));
    const rowText = line.textContent.trim().slice(0, 40);
    for (let i = 0; i + 1 < parts.length; i++) {
      const a = parts[i].getBoundingClientRect();
      const c = parts[i + 1].getBoundingClientRect();
      if (!(a.top < c.bottom && c.top < a.bottom)) { continue; }
      gapPairsMeasured += 1;
      if (a.right + 2 > c.left) {
        partsRunTogether.push('in the row "' + rowText + '" the part "' + parts[i].textContent.trim() + '" runs into "' + parts[i + 1].textContent.trim() + '" (right ' + Math.round(a.right) + ', next left ' + Math.round(c.left) + ')');
      }
    }
  }
  return { moreOnOwnLine, partsRunTogether, textUnderMore, moreOverlapsOtherRow, moreTallerThanRow, rowsMeasured: stageRows.length + docRows.length, moreMeasured: buttons.length, gapPairsMeasured };
})()`;

/** Reads each state word, count and sprint line that is drawn, whether it is cut at its own right edge or in its cell, and the Cancel of the open question. */
const MEASURE = `(() => {
  const roles = ['sprint-state', 'release-state', 'run-stops-here', 'document-missing', 'mark-state', 'running', 'done-state', 'progress-count', 'bar-count'];
  const root = document.querySelector('.project-view');
  const rootRight = root.getBoundingClientRect().right;
  const cut = [];
  const words = [];
  for (const role of roles) {
    for (const el of [...document.querySelectorAll('[data-role="' + role + '"]')]) {
      if (el.getClientRects().length === 0) { continue; }
      const text = el.textContent.trim();
      words.push(text);
      if (el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > rootRight + 0.5) { cut.push(role + ' "' + text + '"'); }
    }
  }
  const question = document.querySelector('[data-role="question"]');
  const cancel = question ? [...question.querySelectorAll('button')].find(b => b.textContent.trim() === 'Cancel') : null;
  const drawnOf = (role) => [...document.querySelectorAll('[data-role="' + role + '"]')].filter(el => el.getClientRects().length > 0).length;
  const domOf = (role) => document.querySelectorAll('[data-role="' + role + '"]').length;
  const sprints = [...document.querySelectorAll('[data-role="sprint"]')].map(s => s.dataset.sprint);
  return { words, cut, cancelRight: cancel ? cancel.getBoundingClientRect().right : -1, rootRight, rootScroll: root.scrollWidth, rootClient: root.clientWidth, sprints, releaseStateDom: domOf('release-state'), releaseStateDrawn: drawnOf('release-state'), documentMissingDom: domOf('document-missing'), documentMissingDrawn: drawnOf('document-missing'), progressRows: domOf('progress-row') };
})()`;
