import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';

const moduleUrl = new URL('../.vscode-test-engine.mjs', import.meta.url).href;
const configUrl = new URL('../.vscode-test.mjs', import.meta.url);

describe('engine jar reading', () => {
	it('with env empty and the jar missing, answers the default path and the not-run line', async () => {
		const { engineJarReading } = await import(moduleUrl);
		const answer = engineJarReading({
			env: {},
			defaultPath: '/d/dist/jawata.jar',
			exists: () => false,
			listFolder: () => [],
		});
		assert.deepEqual(answer, {
			path: '/d/dist/jawata.jar',
			found: false,
			version: null,
			line: 'not run: engine jar missing at /d/dist/jawata.jar',
		});
	});

	it('with JAWATA_ENGINE_JAR set and the jar missing, uses that path in the not-run line', async () => {
		const { engineJarReading } = await import(moduleUrl);
		const answer = engineJarReading({
			env: { JAWATA_ENGINE_JAR: '/x/jawata.jar' },
			defaultPath: '/d/dist/jawata.jar',
			exists: () => false,
			listFolder: () => [],
		});
		assert.equal(answer.path, '/x/jawata.jar');
		assert.equal(answer.found, false);
		assert.equal(answer.line, 'not run: engine jar missing at /x/jawata.jar');
	});

	it('with JAWATA_ENGINE_JAR set to the empty string, treats it as unset and uses the default path', async () => {
		const { engineJarReading } = await import(moduleUrl);
		const answer = engineJarReading({
			env: { JAWATA_ENGINE_JAR: '' },
			defaultPath: '/d/dist/jawata.jar',
			exists: () => false,
			listFolder: () => [],
		});
		assert.equal(answer.path, '/d/dist/jawata.jar');
	});

	it('with the jar present and its bundle folder naming mcp version 4.6.44, answers found with that version and the version line', async () => {
		const { engineJarReading } = await import(moduleUrl);
		const answer = engineJarReading({
			env: {},
			defaultPath: '/d/dist/jawata.jar',
			exists: p => p === '/d/dist/jawata.jar',
			listFolder: folder => {
				assert.equal(folder, '/d/dist/bundles');
				return ['org.jawata.core-4.6.44.jar', 'org.jawata.mcp-4.6.44.jar', 'asm-9.10.1.jar'];
			},
		});
		assert.equal(answer.found, true);
		assert.equal(answer.version, '4.6.44');
		assert.equal(answer.line, 'engine jar: /d/dist/jawata.jar version 4.6.44');
	});

	it('with the jar present and no mcp file in its bundle folder, or a folder that throws, answers version unknown', async () => {
		const { engineJarReading } = await import(moduleUrl);
		const withoutMcp = engineJarReading({
			env: {},
			defaultPath: '/d/dist/jawata.jar',
			exists: () => true,
			listFolder: () => ['org.jawata.core-4.6.44.jar', 'asm-9.10.1.jar'],
		});
		assert.equal(withoutMcp.version, 'unknown');
		assert.equal(withoutMcp.line, 'engine jar: /d/dist/jawata.jar version unknown');

		const throwing = engineJarReading({
			env: {},
			defaultPath: '/d/dist/jawata.jar',
			exists: () => true,
			listFolder: () => {
				throw new Error('no folder');
			},
		});
		assert.equal(throwing.version, 'unknown');
		assert.equal(throwing.line, 'engine jar: /d/dist/jawata.jar version unknown');
	});

	it('the vscode-test config imports engineJarReading, prints its line, and no longer reads the env var inline', () => {
		const text = fs.readFileSync(configUrl, 'utf8');
		assert.ok(text.includes("import { engineJarReading } from './.vscode-test-engine.mjs'"));
		assert.ok(text.includes('console.log'));
		assert.ok(!text.includes('process.env.JAWATA_ENGINE_JAR ||'));
	});
});
