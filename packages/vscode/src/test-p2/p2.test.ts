import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { modeOf } from '@jawata/chat-core';
import type { JawataChatApi } from '../extension';

/**
 * P2 of interim cut B1: the built chat extension in ONE editor window of its own on a virtual display, the chat on the own engine
 * (`windows-without-java`), the stand-in agents of P1. The script starts W1 (a folder without Java) and W2 (the Java folder of engine B)
 * one after the other (P2_CASE = w1 | w2; config .vscode-test-p2.mjs, labels w1 and w2). Assertions come ONLY from the stand-in's log
 * (standin.jsonl) and the files on disk, never from the chat's text. Every clause is checked; the failed ones are collected and written
 * as ONE line `FAIL W<n>: expected <x>, seen <y> ...` to the result file, and the test fails once. A pass writes `PASS W<n>: <what was shown>`.
 */

const WINDOW = process.env.P2_CASE ?? '';
const ROOT = process.env.P2_ROOT ?? '';
const PROMPT_FILE = process.env.P2_PROMPT ?? '';
const PICTURES = process.env.P2_PICTURE_DIR ?? '';
const LABEL = WINDOW === 'w1' ? 'W1' : 'W2';
const TAG = WINDOW === 'w1' ? 'case1' : 'case3';
const LOG = path.join(ROOT, 'logs', 'standin.jsonl');
const RESULT = path.join(ROOT, `p2-result-${WINDOW}.txt`);

interface StandinEvent {
	event: string;
	tag?: string;
	who?: string;
	tool?: string;
	arguments?: { path?: string; query?: string };
	answer?: string;
	command?: string;
	args?: string[];
}
interface Found { e: StandinEvent; line: number }

/** The events of standin.jsonl with their 1-based line numbers (a partly written last line is skipped). */
function events(): Found[] {
	if (!fs.existsSync(LOG)) {
		return [];
	}
	const found: Found[] = [];
	fs.readFileSync(LOG, 'utf8').split('\n').forEach((text, index) => {
		if (text.trim() === '') {
			return;
		}
		try {
			found.push({ e: JSON.parse(text) as StandinEvent, line: index + 1 });
		} catch {
			// a line still being written
		}
	});
	return found;
}

/** The first call of the window's case that `main` made with this tool (and, when given, this path end or this query). */
function mainCall(tool: string, pathEnd?: string, query?: string): Found | undefined {
	return events().find(({ e }) => e.event === 'call' && e.tag === TAG && e.who === 'main' && e.tool === tool
		&& (pathEnd === undefined || (e.arguments?.path ?? '').endsWith(pathEnd))
		&& (query === undefined || e.arguments?.query === query));
}

function exists(file: string): boolean {
	return fs.existsSync(file);
}

function seenLine(found: Found | undefined): string {
	return found ? `standin.jsonl line ${found.line}: ${(found.e.answer ?? '').slice(0, 220)}` : 'no such call in standin.jsonl';
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

suite('P2 proof in the editor window', function () {
	this.timeout(240000);

	test(`${LABEL}: the chat's agents do what P1 case ${WINDOW === 'w1' ? 1 : 3} asks, in this window`, async () => {
		assert.ok(WINDOW === 'w1' || WINDOW === 'w2', `P2_CASE must be w1 or w2, seen '${WINDOW}'`);
		const folder = WINDOW === 'w1' ? path.join(ROOT, 't', 'docs') : path.join(ROOT, 't', 'b');
		const listDir = path.join(ROOT, 'root', WINDOW === 'w1' ? 'windows-without-java' : 'ws-b', 'editor-folders');

		// the window's own list of folders, as the studio writes it (the window id is this window's session id)
		fs.mkdirSync(listDir, { recursive: true });
		fs.writeFileSync(path.join(listDir, `${vscode.env.sessionId}.txt`), `${folder}\n`);

		const api = (await vscode.extensions.getExtension<JawataChatApi | undefined>('jawata.jawata-chat')!.activate())!;
		await api.started;
		const prompts = JSON.parse(fs.readFileSync(PROMPT_FILE, 'utf8')) as string[];

		// the chat starts in mode Single, where main hires only reviewers: the session is switched to Team with the chat's own command,
		// only when the session's mode option shows Single, and the snapshot is polled (up to 30 s) until it shows Team
		const noMode = 'no mode option reported by the agent';
		const seenMode = (): string => {
			const mode = modeOf(api.chat.snapshot().session);
			return mode === null ? noMode : mode.team ? 'team' : 'single';
		};
		const modeDeadline = Date.now() + 30000;
		while (Date.now() < modeDeadline && seenMode() === noMode) {
			await sleep(250);
		}
		if (seenMode() === 'single') {
			await vscode.commands.executeCommand('jawataChat.setTeamSingle');
		}
		while (Date.now() < modeDeadline && seenMode() !== 'team') {
			await sleep(250);
		}
		const modeWhenSent = seenMode();
		await vscode.commands.executeCommand('jawataChat.sendPrompt', prompts[0]);

		// the turn ends when main's last call (the search) is in the log and the hires' files are on disk (or the deadline passes)
		const h2 = path.join(folder, 'h2.md');
		const deadline = Date.now() + 200000;
		while (Date.now() < deadline) {
			const searched = mainCall('search_symbols', undefined, WINDOW === 'w1' ? '*' : 'BravoOnlyInB*');
			const written = WINDOW === 'w1' ? exists(h2) : exists(path.join(ROOT, 't', 'b', 'ok3.md'));
			if (searched && written) {
				break;
			}
			await sleep(500);
		}

		// ONE picture of this window, taken before the verdict: ImageMagick's import of the virtual display
		let picture = 'no picture';
		if (PICTURES) {
			const file = path.join(PICTURES, `p2-${WINDOW}.png`);
			try {
				execFileSync('import', ['-window', 'root', file]);
				picture = file;
			} catch (error) {
				picture = `not taken (${String(error).slice(0, 120)})`;
			}
		}

		// every clause is checked; the failed ones are collected, none stops the others
		const failed: string[] = [];
		const check = (ok: boolean, expected: string, seen: string): void => {
			if (!ok) {
				failed.push(`expected ${expected}, seen ${seen}`);
			}
		};

		if (modeWhenSent !== 'team') {
			failed.push(`the session was in Team mode when the prompt was sent (expected team, seen ${modeWhenSent})`);
		}

		const toolServer = events().find(({ e }) => e.event === 'tool-server' && (e.command ?? '').includes('forwarder') && (e.args ?? []).includes('--agent'));
		check(toolServer !== undefined, 'the agent\'s tool server is the forwarder with --agent (event tool-server)', 'no such tool-server event in standin.jsonl');

		if (WINDOW === 'w1') {
			const m = path.join(folder, 'm.md');
			const h1 = path.join(folder, 'h1.md');
			check(exists(m) && fs.readFileSync(m, 'utf8').includes('written by main'), 'm.md in the window folder, written by main', exists(m) ? 'm.md with other text' : 'no m.md');
			check(exists(h1), 'h1.md in the window folder (written by the hire h1)', 'no h1.md');
			check(exists(h2), 'h2.md in the window folder (written by the hire h2 that h1 hired)', 'no h2.md');
			const refused = mainCall('files', '/t/a/x1.md');
			check(refused !== undefined && (refused.e.answer ?? '').includes('ACCESS_DENIED'), 'the write of a/x1.md by main answered ACCESS_DENIED by the engine', seenLine(refused));
			check(!exists(path.join(ROOT, 't', 'a', 'x1.md')), 'no file a/x1.md', 'a/x1.md exists');
			const search = mainCall('search_symbols', undefined, '*');
			check(search !== undefined && (search.e.answer ?? '').includes('This window has no Java project.'), 'search_symbols without a path answers "This window has no Java project."', seenLine(search));

			if (failed.length === 0) {
				const line = `PASS W1: Team mode set through jawataChat.setTeamSingle; m.md, h1.md and h2.md written in the window folder (main, h1, h2); the write of a/x1.md refused (ACCESS_DENIED) and no file; search_symbols answered "This window has no Java project." (${seenLine(search).split(':')[0]}); the tool server is the forwarder with --agent (standin.jsonl line ${toolServer!.line}); picture ${picture}`;
				fs.writeFileSync(RESULT, `${line}\n`);
				console.log(line);
				return;
			}
			const line = `FAIL W1: ${failed.join('; ')}`;
			fs.writeFileSync(RESULT, `${line}\n`);
			console.log(line);
			assert.fail(line);
		}

		const search = mainCall('search_symbols', undefined, 'BravoOnlyInB*');
		check(search !== undefined && (search.e.answer ?? '').includes('BravoOnlyInB'), 'search_symbols with BravoOnlyInB* and no path answers BravoOnlyInB (engine B reached through the door)', seenLine(search));
		const okWrite = mainCall('files', '/t/b/ok3.md');
		check(exists(path.join(ROOT, 't', 'b', 'ok3.md')) && okWrite !== undefined && (okWrite.e.answer ?? '').includes('"success":true'), 'the write of b/ok3.md by main passes and the file exists', seenLine(okWrite));
		const refused = mainCall('files', '/t/a/x3.md');
		check(refused !== undefined && (refused.e.answer ?? '').includes('ACCESS_DENIED'), 'the write of a/x3.md by main answered ACCESS_DENIED', seenLine(refused));
		check(!exists(path.join(ROOT, 't', 'a', 'x3.md')), 'no file a/x3.md', 'a/x3.md exists');

		if (failed.length === 0) {
			const line = `PASS W2: Team mode set through jawataChat.setTeamSingle; search_symbols reached B (BravoOnlyInB, ${seenLine(search).split(':')[0]}); b/ok3.md written and kept; the write of a/x3.md refused (ACCESS_DENIED); the tool server is the forwarder with --agent (standin.jsonl line ${toolServer!.line}); picture ${picture}`;
			fs.writeFileSync(RESULT, `${line}\n`);
			console.log(line);
			return;
		}
		const line = `FAIL W2: ${failed.join('; ')}`;
		fs.writeFileSync(RESULT, `${line}\n`);
		console.log(line);
		assert.fail(line);
	});
});
