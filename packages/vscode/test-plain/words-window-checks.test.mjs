// The window checks (src/test-visual/words-window-checks.ts): the CHECK line, the grey word count, and the two verdicts for
// Tab and Shift+Tab. No vscode host. The file is compiled alone with the package's TypeScript compiler into a fresh folder,
// and the compiled module is imported.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pkgRoot, '..', '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');

let mod;

/** Compile the checks module alone and import it: the test asks only what the module answers. */
before(async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wordswindow-'));
  fs.writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ type: 'module' }));
  const run = spawnSync(process.execPath, [
    tsc, path.join(pkgRoot, 'src', 'test-visual', 'words-window-checks.ts'),
    '--module', 'es2022', '--moduleResolution', 'bundler', '--target', 'es2022', '--skipLibCheck',
    '--typeRoots', path.join(repoRoot, 'node_modules', '@types'), '--types', 'node',
    '--rootDir', path.join(pkgRoot, 'src', 'test-visual'), '--outDir', outDir,
  ], { encoding: 'utf8', cwd: outDir });
  assert.equal(run.status, 0, `tsc failed:\n${run.stdout}${run.stderr}`);
  mod = await import(pathToFileURL(path.join(outDir, 'words-window-checks.js')).href);
});

describe('checkLine', () => {
  it('writes a pass line with its value', () => {
    assert.equal(mod.checkLine('tab-one-word', true, '2 words'), 'CHECK tab-one-word pass 2 words');
  });
  it('writes a fail line with its value', () => {
    assert.equal(mod.checkLine('tab-one-word', false, 'x'), 'CHECK tab-one-word fail x');
  });
  it('writes one line only when the value holds a line break', () => {
    const line = mod.checkLine('grey-appeared', true, 'a\nb\r\nc');
    assert.equal(line.split('\n').length, 1);
    assert.equal(line.includes('\r'), false);
  });
});

describe('greyWordCount', () => {
  it('counts the non-blank runs of the grey text', () => {
    assert.equal(mod.greyWordCount(' would like to go'), 4);
  });
  it('counts an empty or blank grey text as 0', () => {
    assert.equal(mod.greyWordCount(''), 0);
    assert.equal(mod.greyWordCount('   '), 0);
  });
});

describe('tabTookOneWord', () => {
  it('is true when the field gained the leading blanks and the first word of the grey text', () => {
    assert.equal(mod.tabTookOneWord('I would', 'I would like', ' like to go'), true);
  });
  it('is false when the field gained more than one word', () => {
    assert.equal(mod.tabTookOneWord('I would', 'I would like to', ' like to go'), false);
  });
  it('is false when the grey text is blank', () => {
    assert.equal(mod.tabTookOneWord('I would', 'I would   ', '   '), false);
  });
});

describe('shiftTabTookWhole', () => {
  it('is true when the field gained the whole grey text', () => {
    assert.equal(mod.shiftTabTookWhole('I would', 'I would like to go', ' like to go'), true);
  });
  it('is false when the field gained only part of the grey text', () => {
    assert.equal(mod.shiftTabTookWhole('I would', 'I would like', ' like to go'), false);
  });
  it('is false when the grey text is blank', () => {
    assert.equal(mod.shiftTabTookWhole('I would', 'I would   ', '   '), false);
  });
});

describe('emptyFieldDrawsNothing', () => {
  it('is true when the field is empty and no grey word is drawn', () => {
    assert.equal(mod.emptyFieldDrawsNothing('', ''), true);
  });
  it('is false when the field is empty but a grey word is drawn', () => {
    assert.equal(mod.emptyFieldDrawsNothing('', ' would like'), false);
  });
});

describe('greyWordsRiseOneByOne', () => {
  it('is true when the grey word count grows one word at a time', () => {
    assert.equal(mod.greyWordsRiseOneByOne([1, 2, 3, 4]), true);
  });
  it('is false when the grey text jumps to the full text at once', () => {
    assert.equal(mod.greyWordsRiseOneByOne([0, 4]), false);
  });
  it('is false when the count never rises', () => {
    assert.equal(mod.greyWordsRiseOneByOne([2, 2, 2]), false);
  });
});

describe('differentWordContinues', () => {
  it('is true when the grey text changes to a new continuation after he types another word', () => {
    assert.equal(mod.differentWordContinues(' like to go', ' to the shop'), true);
  });
  it('is false when the grey text stays the same', () => {
    assert.equal(mod.differentWordContinues(' like to go', ' like to go'), false);
  });
  it('is false when the grey text restarts with the old words', () => {
    assert.equal(mod.differentWordContinues(' like to go', ' would like to go'), false);
  });
});

describe('typoCorrectedAndRestored', () => {
  it('is true when the space corrects "teh" to "the" and Backspace brings "teh" back', () => {
    assert.equal(mod.typoCorrectedAndRestored('teh ', 'the ', 'teh '), true);
  });
  it('is false when the space leaves "teh" unchanged', () => {
    assert.equal(mod.typoCorrectedAndRestored('teh ', 'teh ', 'teh '), false);
  });
  it('is false when Backspace does not restore "teh"', () => {
    assert.equal(mod.typoCorrectedAndRestored('teh ', 'the ', 'th '), false);
  });
});

describe('projectNameKept', () => {
  it('is true when the field still holds the project name as typed', () => {
    assert.equal(mod.projectNameKept('Forn', 'Forn'), true);
  });
  it('is false when the field holds the common word one keystroke away', () => {
    assert.equal(mod.projectNameKept('Forn', 'Form'), false);
  });
});

describe('hisWordMessages', () => {
  it('answers at least minCount texts', () => {
    assert.ok(mod.hisWordMessages('the', 3).length >= 3);
  });
  it('answers at least five texts when five are asked for', () => {
    assert.ok(mod.hisWordMessages('the', 5).length >= 5);
  });
  it('has every text contain the word as a whole word', () => {
    const re = /\bthe\b/;
    for (const text of mod.hisWordMessages('the', 3)) {
      assert.match(text, re);
    }
  });
  it('answers no two equal texts', () => {
    const texts = mod.hisWordMessages('the', 5);
    assert.equal(new Set(texts).size, texts.length);
  });
  it('answers no text that starts with "You are", the start that makes a session not his', () => {
    for (const text of mod.hisWordMessages('the', 3)) {
      assert.equal(text.startsWith('You are'), false);
    }
  });
});

describe('toolAnswer', () => {
  const rpc = (result) => JSON.stringify({ jsonrpc: '2.0', id: 1, result });
  it('answers the parsed tool answer, found true, from a result whose text is JSON', () => {
    const answer = mod.toolAnswer(rpc({ content: [{ type: 'text', text: '{"success":true,"found":true}' }] }));
    assert.equal(answer.found, true);
  });
  it('answers success false from a result whose text says success false', () => {
    const answer = mod.toolAnswer(rpc({ content: [{ type: 'text', text: '{"success":false}' }] }));
    assert.equal(answer.success, false);
  });
  it('answers success false from a message with an error member', () => {
    const answer = mod.toolAnswer(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'no' } }));
    assert.equal(answer.success, false);
  });
  it('answers success false and keeps the raw text when the text is not JSON', () => {
    const answer = mod.toolAnswer('Error: boom');
    assert.equal(answer.success, false);
    assert.equal(answer.raw, 'Error: boom');
  });
  it('answers the result itself when the result has no content', () => {
    assert.deepEqual(mod.toolAnswer(rpc({ x: 1 })), { x: 1 });
  });
});

describe('tinyJavaProject', () => {
  it('answers a path ending in the type name .java whose content declares a public class of that name', () => {
    const files = mod.tinyJavaProject('Forn');
    const source = files.find((f) => f.relativePath.endsWith('Forn.java'));
    assert.ok(source, 'no Forn.java path');
    assert.match(source.content, /public\s+class\s+Forn\b/);
  });
  it('answers no path that starts with a slash or contains ..', () => {
    for (const f of mod.tinyJavaProject('Forn')) {
      assert.equal(f.relativePath.startsWith('/'), false);
      assert.equal(f.relativePath.includes('..'), false);
    }
  });
});

// The answer of the failed run, character for character: transcript_verify found the message at data.found.
const VERBATIM_FOUND = '{"success":true,"data":{"quote":"Message 1: the is in this sentence.","checked":true,"found":true,"entry":{"id":"transcript:words-wi#1","type":"transcript","lane":"transcript","summary":"Message 1: the is in this sentence.","situation":"he said on 2026-12-27 17:52 UTC, turn 1 of session words-wi","session":"words-window-his","turn":1,"ts":"2026-12-27T17:52:29.834Z","who":"he"}}}';

describe('transcriptArrived', () => {
  it('is true for the verbatim answer of the failed run, found at data.found', () => {
    assert.equal(mod.transcriptArrived(JSON.parse(VERBATIM_FOUND)), true);
  });
  it('is false when data.found is false', () => {
    assert.equal(mod.transcriptArrived({ success: true, data: { found: false } }), false);
  });
  it('is false when the answer has no data', () => {
    assert.equal(mod.transcriptArrived({ success: true }), false);
  });
  it('is false for the flat answer {success true, found true}', () => {
    assert.equal(mod.transcriptArrived({ success: true, found: true }), false);
  });
});

describe('transcriptAppended', () => {
  it('is ok for stored, duplicate and completed when enabled is true', () => {
    for (const appended of ['stored', 'duplicate', 'completed']) {
      assert.equal(mod.transcriptAppended({ success: true, data: { appended, enabled: true } }).ok, true, appended);
    }
  });
  it('is not ok for disabled', () => {
    const r = mod.transcriptAppended({ success: true, data: { appended: 'disabled', enabled: true } });
    assert.equal(r.ok, false);
    assert.match(r.why, /disabled/);
  });
  it('is not ok for failed, and its why holds the reason text', () => {
    const r = mod.transcriptAppended({ success: true, data: { appended: 'failed', enabled: true, reason: 'disk full' } });
    assert.equal(r.ok, false);
    assert.match(r.why, /failed/);
    assert.match(r.why, /disk full/);
  });
  it('is not ok when enabled is false', () => {
    const r = mod.transcriptAppended({ success: true, data: { appended: 'stored', enabled: false } });
    assert.equal(r.ok, false);
  });
});

describe('projectLoaded', () => {
  it('is true when data.loaded is true', () => {
    assert.equal(mod.projectLoaded({ success: true, data: { loaded: true, projectPath: '/tmp/x' } }), true);
  });
  it('is false when data.loaded is false', () => {
    assert.equal(mod.projectLoaded({ success: true, data: { loaded: false } }), false);
  });
  it('is false for an error answer {success false}', () => {
    assert.equal(mod.projectLoaded({ success: false }), false);
  });
});

describe('riseVerdict', () => {
  it('passes for counts 1,2,3,4 with one word received before each change', () => {
    const changes = [{ at: 500, count: 1 }, { at: 1000, count: 2 }, { at: 1500, count: 3 }, { at: 2000, count: 4 }];
    const arrivals = [400, 900, 1400, 1900];
    assert.equal(mod.riseVerdict(changes, arrivals).pass, true);
  });
  it('passes for counts 1,5,9,10 with 4, 4 and 1 words received between the changes, and reports 4 as the most in one frame', () => {
    const changes = [{ at: 500, count: 1 }, { at: 1000, count: 5 }, { at: 1500, count: 9 }, { at: 2000, count: 10 }];
    const arrivals = [400, 600, 700, 800, 900, 1100, 1200, 1300, 1400, 1800];
    const verdict = mod.riseVerdict(changes, arrivals);
    assert.equal(verdict.pass, true);
    assert.match(verdict.value, /most words in one drawn frame 4\b/);
  });
  it('fails for counts 1,5 with only one word received between the two changes (an unexplained jump)', () => {
    const changes = [{ at: 500, count: 1 }, { at: 1000, count: 5 }];
    const arrivals = [400, 900];
    assert.equal(mod.riseVerdict(changes, arrivals).pass, false);
  });
  it('fails for counts 3,2 (a fall)', () => {
    const changes = [{ at: 500, count: 3 }, { at: 1000, count: 2 }];
    const arrivals = [400, 600, 700, 800, 900];
    assert.equal(mod.riseVerdict(changes, arrivals).pass, false);
  });
  it('fails for a single change to count 1 (the last count is below 2)', () => {
    assert.equal(mod.riseVerdict([{ at: 500, count: 1 }], [400]).pass, false);
  });
  it('writes the value text in the exact format for counts 1,2,3,4', () => {
    const changes = [{ at: 500, count: 1 }, { at: 1000, count: 2 }, { at: 1500, count: 3 }, { at: 2000, count: 4 }];
    const arrivals = [400, 900, 1400, 1900];
    assert.equal(mod.riseVerdict(changes, arrivals).value,
      'changes 4, most words in one drawn frame 1, words received 4, counts 1,2,3,4');
  });
});

describe('wireSummary', () => {
  it('writes the exact text for a start, two words and a correction, counted from since', () => {
    const events = [
      { type: 'phraseStart', at: 1100, requestId: 3 },
      { type: 'phraseWord', at: 1250.4, requestId: 3, index: 0 },
      { type: 'phraseWord', at: 1400.6, requestId: 3, index: 1 },
      { type: 'phraseCorrection', at: 1600, requestId: 3 },
    ];
    assert.equal(mod.wireSummary(events, 1000),
      'wire(4 messages): start r3 +100, word#0 r3 +250, word#1 r3 +401, correction r3 +600');
  });
  it('writes exactly wire(0 messages) for an empty list', () => {
    assert.equal(mod.wireSummary([], 1000), 'wire(0 messages)');
  });
});

describe('wireInstallScript', () => {
  it('answers text that parses as JavaScript', () => {
    const text = mod.wireInstallScript();
    assert.doesNotThrow(() => new Function(text));
  });
  it('mentions the three phrase message types, the ghost element and both window arrays', () => {
    const text = mod.wireInstallScript();
    for (const word of ['phraseStart', 'phraseWord', 'phraseCorrection', '.phrase-ghost-phrase', '__w6wire', '__w6grey']) {
      assert.ok(text.includes(word), `the script mentions ${word}`);
    }
  });
});

describe('afterCorrectionDelay', () => {
  it('writes the delay in ms when the field changed', () => {
    assert.equal(mod.afterCorrectionDelay(1000, 1420.7), 'correction applied 421 ms after the space');
  });
  it('writes no correction within the wait when the field did not change', () => {
    assert.equal(mod.afterCorrectionDelay(1000, undefined), 'no correction within the wait');
  });
});

describe('riseChangesAt', () => {
  it('answers a baseline of count 0 and the later changes unchanged when no change came before the last key', () => {
    const all = [{ at: 600, count: 2 }, { at: 900, count: 3 }];
    assert.deepEqual(mod.riseChangesAt(all, 500), [{ at: 500, count: 0 }, { at: 600, count: 2 }, { at: 900, count: 3 }]);
  });
  it('answers the count of the last change before the last key as the baseline, and leaves out the earlier changes', () => {
    const all = [{ at: 100, count: 1 }, { at: 300, count: 2 }, { at: 600, count: 4 }];
    assert.deepEqual(mod.riseChangesAt(all, 500), [{ at: 500, count: 2 }, { at: 600, count: 4 }]);
  });
  it('keeps a change exactly at the last key after the baseline', () => {
    const all = [{ at: 200, count: 1 }, { at: 500, count: 3 }];
    assert.deepEqual(mod.riseChangesAt(all, 500), [{ at: 500, count: 1 }, { at: 500, count: 3 }]);
  });
  it('answers just the baseline of count 0 for an empty list', () => {
    assert.deepEqual(mod.riseChangesAt([], 500), [{ at: 500, count: 0 }]);
  });
  it('gives riseVerdict a pass when the baseline is used, and a fail for the unconverted list', () => {
    const all = [{ at: 100, count: 3 }, { at: 600, count: 4 }];
    const arrivals = [150, 200, 250, 550];
    assert.equal(mod.riseVerdict(mod.riseChangesAt(all, 500), arrivals).pass, true);
    assert.equal(mod.riseVerdict(all, [550]).pass, false);
  });
});

describe('greyHasWords', () => {
  it('is false for an empty grey text with minimum 3', () => {
    assert.equal(mod.greyHasWords('', 3), false);
  });
  it('is false for two grey words with minimum 3', () => {
    assert.equal(mod.greyHasWords(' would like', 3), false);
  });
  it('is true for three grey words with minimum 3', () => {
    assert.equal(mod.greyHasWords(' would like to', 3), true);
  });
});

describe('modelLoadsInLog', () => {
  const load = 'completion model loaded: 352824384 bytes of weights in 1500 ms';
  it('counts 1 for a log whose first line is a model load line', () => {
    assert.equal(mod.modelLoadsInLog([load, 'engine started']), 1);
  });
  it('counts 0 for a log with no model load line', () => {
    assert.equal(mod.modelLoadsInLog(['engine started', 'chat opened']), 0);
  });
  it('counts 2 for a log with two model load lines among other lines', () => {
    assert.equal(mod.modelLoadsInLog(['engine started', load, 'chat opened', load]), 2);
  });
  it('counts 0 for an empty log', () => {
    assert.equal(mod.modelLoadsInLog([]), 0);
  });
});

describe('abcModelOffNoLoadVerdict', () => {
  it('passes for 0 model load lines', () => {
    assert.equal(mod.abcModelOffNoLoadVerdict(0).pass, true);
  });
  it('fails for 1 model load line, with the value model load lines 1', () => {
    const verdict = mod.abcModelOffNoLoadVerdict(1);
    assert.equal(verdict.pass, false);
    assert.equal(verdict.value, 'model load lines 1');
  });
});
