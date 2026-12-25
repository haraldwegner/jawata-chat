import * as fs from 'fs';
import * as path from 'path';

/** The project record a picture test has the Jawata Project Manager draw: the one the page's own tests draw, with sprints, stages and audits in it. */
const FIXTURES = path.join(__dirname, '..', '..', '..', 'project-view', 'test', 'fixtures');

/**
 * A recorded session of the engine with the project record's answer added to it, written into `folder`: the page asks the engine for
 * `_jawata/project/snapshot`, which no recording holds. The answer is there several times, once for each time the page may ask. Whoever
 * made `folder` removes it.
 */
export function sessionWithTheRecord(folder: string, fixture = 'stages-28h-bugfixes.json'): string {
	const recorded = fs.readFileSync(require.resolve('@jawata/acp-contract/sessions/R1-jawata.jsonl'), 'utf8').trim().split('\n');
	const record: unknown = JSON.parse(fs.readFileSync(path.join(FIXTURES, fixture), 'utf8'));
	const asked = Array.from({ length: 8 }, (_, i) => [
		JSON.stringify({ dir: 'send', msg: { jsonrpc: '2.0', id: 900 + i, method: '_jawata/project/snapshot' } }),
		JSON.stringify({ dir: 'recv', msg: { jsonrpc: '2.0', id: 900 + i, result: record } }),
	]).flat();
	const file = path.join(folder, 'session.jsonl');
	fs.writeFileSync(file, `${[...recorded, ...asked].join('\n')}\n`);
	return file;
}

/** The names of the sprints of a fixture whose standing is not closed; a sprint without a standing counts as open. */
export function sprintNamesOf(fixture: string): string[] {
	const record = JSON.parse(fs.readFileSync(path.join(FIXTURES, fixture), 'utf8')) as { sprints?: { name: string; standing?: string }[] };
	return (record.sprints ?? []).filter(s => (s.standing ?? 'open') !== 'closed').map(s => s.name);
}
