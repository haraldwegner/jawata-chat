import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { ChatController } from '@jawata/chat-core';
import { chatCommands } from '../commands';

/**
 * Every command a harness drives takes its argument, so it can be bound to a key or called by another extension without a person
 * answering a dialog (ledger 28i-C56-3): send a prompt, set a mode or a model, attach a file, open a session.
 */
suite('Commands take their arguments', () => {
	function fakeChat() {
		const did: unknown[] = [];
		const chat = {
			flow: { open: async (id: string) => { did.push(['open', id]); }, connect: async () => { did.push(['connect']); } },
			handle: async (intent: unknown) => { did.push(['handle', intent]); },
			attachFile: (path: string) => { did.push(['attach', path]); },
			sendPrompt: async (text: string) => { did.push(['prompt', text]); },
			showHistory: async () => { did.push(['history']); },
		};
		return { chat: chat as unknown as ChatController, did };
	}
	const commands = (chat: ChatController) => chatCommands({ chat, showChat: async () => undefined });

	test('attachFile takes a path, or the file the explorer passes, and asks nothing', async () => {
		const { chat, did } = fakeChat();
		await commands(chat).attachFile('/w/notes.txt');
		await commands(chat).attachFile(vscode.Uri.file('/w/other.txt'));
		assert.deepStrictEqual(did, [['attach', '/w/notes.txt'], ['attach', vscode.Uri.file('/w/other.txt').fsPath]]);
	});

	test('openSession takes the id of a session and opens it, without the list', async () => {
		const { chat, did } = fakeChat();
		await commands(chat).openSession('s-42');
		assert.deepStrictEqual(did, [['open', 's-42']]);
	});

	test('setTeamSingle sends the other value of the engine mode option: single when it reads team, team when it reads single', async () => {
		const { chat, did } = fakeChat();
		const reporting = (value: string) => ({ ...chat, snapshot: () => ({ session: { configOptions: [{ id: 'mode', type: 'select', currentValue: value, options: [{ value: 'team' }, { value: 'single' }] }] } }) }) as unknown as ChatController;
		await commands(reporting('team')).setTeamSingle();
		await commands(reporting('single')).setTeamSingle();
		const intent = (value: string) => ['handle', { type: 'setConfigOption', configId: 'mode', value }];
		assert.deepStrictEqual(did, [intent('single'), intent('team')]);
	});

	test('setTeamSingle sends nothing when the session has no engine mode option', async () => {
		const { chat, did } = fakeChat();
		const bare = { ...chat, snapshot: () => ({ session: { configOptions: [{ id: 'autonomy', type: 'select', currentValue: 'on', options: [] }] } }) } as unknown as ChatController;
		await commands(bare).setTeamSingle();
		assert.deepStrictEqual(did, []);
	});

	test('package.json holds jawataChat.setTeamSingle on ctrl+alt+a, with no setAutonomy left and jawataChat.setMode untouched', () => {
		const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8'));
		const key = pkg.contributes.keybindings.find((k: { command: string }) => k.command === 'jawataChat.setTeamSingle');
		assert.ok(key, 'a keybinding for jawataChat.setTeamSingle');
		assert.strictEqual(key.key, 'ctrl+alt+a');
		assert.ok(pkg.contributes.commands.some((c: { command: string; title: string }) => c.command === 'jawataChat.setTeamSingle' && c.title === 'jawata chat: Team or Single'));
		assert.ok(!JSON.stringify(pkg).includes('setAutonomy'), 'no setAutonomy left in package.json');
		assert.ok(pkg.contributes.commands.some((c: { command: string; title: string }) => c.command === 'jawataChat.setMode' && c.title === 'jawata chat: Set Agent Mode'));
	});

	test('askSide takes the question and sends it to the side panel; the chat is left where it is, and nothing is asked', async () => {
		const { chat, did } = fakeChat();
		const shown: string[] = [];
		const withShow = chatCommands({ chat, showChat: async () => { shown.push('shown'); return undefined; } });
		await withShow.askSide('what time is it');
		assert.deepStrictEqual(did, [['handle', { type: 'openSide', text: 'what time is it' }]]);
		assert.deepStrictEqual(shown, []);
	});

	test('sendPrompt, setMode and setModel take theirs', async () => {
		const { chat, did } = fakeChat();
		await commands(chat).sendPrompt('hello');
		await commands(chat).setMode('plan');
		await commands(chat).setModel('m1');
		assert.deepStrictEqual(did, [['prompt', 'hello'], ['handle', { type: 'setMode', modeId: 'plan' }], ['handle', { type: 'setModel', modelId: 'm1' }]]);
	});
});
