/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../../base/test/node/testUtils.js';
import { SPLIT_SUB_SESSIONS_INSTRUCTION } from '../../../node/claude/shared/splitSubSessions.js';
import { readDialogue, readLastSaid, WorkMapTranscripts } from '../../../node/workMap/workMapTranscript.js';

suite('AiCli WorkMapTranscripts', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	let root: string;
	let file: string;
	let transcripts: WorkMapTranscripts;

	setup(async () => {
		root = getRandomTestPath(tmpdir(), 'vsctests', 'aicli-workmap-transcript');
		await fs.mkdir(root, { recursive: true });
		file = join(root, 's.jsonl');
		transcripts = new WorkMapTranscripts();
	});

	teardown(() => fs.rm(root, { recursive: true, force: true }));

	const entry = (type: string, content: unknown, rest: object = {}) => JSON.stringify({ type, message: { content }, ...rest }) + '\n';
	const said = (quote: string, startedByAgent = false) => transcripts.userWrote(file, startedByAgent, quote);
	const which = async (quotes: string[], startedByAgent = false) => {
		const result: string[] = [];
		for (const quote of quotes) {
			if (await said(quote, startedByAgent)) {
				result.push(quote);
			}
		}
		return result;
	};

	test('only what the user typed or answered counts', async () => {
		await fs.writeFile(file, [
			entry('user', 'typed as text'),
			entry('user', [{ type: 'text', text: '<ide_opened_file>the open file</ide_opened_file> typed in a block' }]),
			entry('assistant', [{ type: 'text', text: 'said by the agent about "user"' }, { type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: {} }]),
			entry('user', [{ type: 'tool_result', tool_use_id: 'q1', content: 'raw result text' }], { toolUseResult: { answers: { 'Which logo?': 'answered in the dialog' } } }),
			entry('user', [{ type: 'tool_result', tool_use_id: 't2', content: 'output of a tool' }], { toolUseResult: { answers: { x: 'answers of another tool' } } }),
			entry('user', 'meta information', { isMeta: true }),
			entry('user', 'sidechain prompt', { isSidechain: true }),
			entry('user', 'compaction summary', { isCompactSummary: true }),
			entry('user', '<command-name>started with a tag</command-name>'),
			'{"type":"user", broken\n',
			'null "user"\n',
		].join(''));
		assert.deepStrictEqual(await which(['typed as text', 'typed in a block', 'the open file', 'said by the agent', 'raw result text', 'answered in the dialog', 'output of a tool',
			'answers of another tool', 'meta information', 'sidechain prompt', 'compaction summary', 'started with a tag']),
			['typed as text', 'typed in a block', 'answered in the dialog']);
	});

	test('the instruction of "Split into sub sessions" is not the user\'s', async () => {
		const instruction = { type: 'text', text: SPLIT_SUB_SESSIONS_INSTRUCTION };
		const queued = (prompt: unknown) => JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', prompt } }) + '\n';
		await fs.writeFile(file, [
			entry('user', [instruction]),
			entry('user', SPLIT_SUB_SESSIONS_INSTRUCTION),
			entry('user', [instruction, { type: 'text', text: 'redo the three pages' }]),
			entry('user', `${SPLIT_SUB_SESSIONS_INSTRUCTION}\njoined into one text`),
			queued([instruction]),
			queued([instruction, { type: 'text', text: 'and the footer too' }]),
		].join(''));
		assert.deepStrictEqual(await which(['redo the three pages', 'joined into one text', 'and the footer too', 'split the work into independent parts', 'Split into sub sessions', 'do the work yourself']),
			['redo the three pages', 'joined into one text', 'and the footer too']);
		assert.deepStrictEqual((await readDialogue(file)).map(({ text }) => text), ['redo the three pages', 'joined into one text', 'and the footer too']);
	});

	test('messages sent while a turn runs count, what others sent does not', async () => {
		const queued = (prompt: unknown, rest: object = {}) => JSON.stringify({ type: 'attachment', isSidechain: false, attachment: { type: 'queued_command', commandMode: 'prompt', prompt, ...rest } }) + '\n';
		await fs.writeFile(file, [
			entry('user', 'task from the parent', { origin: { kind: 'human' } }),
			queued('queued by the user', { origin: { kind: 'human' } }),
			queued([{ type: 'text', text: '<system-reminder>reminder text</system-reminder>queued without origin' }]),
			queued('queued by a peer', { origin: { kind: 'peer' } }),
			queued('queued notification', { origin: { kind: 'task-notification' } }),
			queued('queued shell command', { commandMode: 'bash' }),
			queued('<tab-result>queued with a tag</tab-result>'),
			entry('user', 'sent by a peer', { origin: { kind: 'peer' } }),
			entry('user', 'continued by itself', { origin: { kind: 'auto-continuation' } }),
			entry('user', 'typed after that', { origin: { kind: 'human' } }),
		].join(''));
		assert.deepStrictEqual(await which(['task from the parent', 'queued by the user', 'reminder text', 'queued without origin', 'queued by a peer', 'queued notification', 'queued shell command',
			'queued with a tag', 'sent by a peer', 'continued by itself', 'typed after that'], true),
			['queued by the user', 'queued without origin', 'typed after that']);
	});

	test('a queued message is never the opening one', async () => {
		await fs.writeFile(file, JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'queued by the user' } }) + '\n' + entry('user', 'task from the parent'));
		assert.deepStrictEqual(await which(['queued by the user', 'task from the parent'], true), ['queued by the user']);
	});

	test('words that turn a tool or a plan down count, tool output in their place does not', async () => {
		const tool = 'The user doesn\'t want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).';
		const plan = 'The user doesn\'t want to proceed with this plan yet. Stay in plan mode';
		const result = (content: unknown, rest: object = { is_error: true }) => entry('user', [{ type: 'tool_result', tool_use_id: 't', content, ...rest }]);
		await fs.writeFile(file, [
			result(`${tool} To tell you how to proceed, the user said:\nuse the old logo\nand keep it`),
			result([{ type: 'text', text: `${plan} and revise the plan. The user said:\nsplit the plan in two` }]),
			result(`${tool} STOP what you are doing and wait for the user to tell you how to proceed.`),
			result(`${tool} To tell you how to proceed, the user said:\nthis was not an error`, {}),
			result(`Exit code 1\n${tool} To tell you how to proceed, the user said:\nprinted by a command`),
			result('Error. The user said:\nanother error text'),
		].join(''));
		assert.deepStrictEqual(await which(['use the old logo and keep it', 'split the plan in two', 'stop what you are doing', 'this was not an error', 'printed by a command', 'another error text']),
			['use the old logo and keep it', 'split the plan in two']);
	});

	test('messages with tags: what the user wrote counts, what was pasted or wrapped does not', async () => {
		const command = (name: string, args: string) => `<command-message>${name.replace('/', '')}</command-message>\n<command-name>${name}</command-name>\n<command-args>${args}</command-args>`;
		await fs.writeFile(file, [
			entry('user', '<Button> bị lệch, bỏ cách này đi'),
			entry('user', command('/review', 'look at the last commit')),
			entry('user', command('some-skill', 'arguments by the agent')),
			entry('user', command('/x', 'started by a tool'), { sourceToolUseID: 't1' }),
			entry('user', 'words before <pasted_content id="ab12">pasted words</pasted_content> still pasted</pasted_content id="ab12"> words after'),
			entry('user', '<pasted_content>only pasted</pasted_content>'),
			...['local-command-stdout', 'bash-input', 'task-notification', 'system-note', 'ide_selection', 'cross-session-message from="x"'].map(tag => entry('user', `<${tag}>wrapped in a tag`)),
			entry('user', [{ type: 'text', text: '[Request interrupted by user for tool use]' }]),
		].join(''));
		assert.deepStrictEqual(await which(['bị lệch, bỏ cách này đi', 'look at the last commit', 'arguments by the agent', 'started by a tool', 'words before', 'pasted words', 'still pasted', 'words after', 'only pasted',
			'wrapped in a tag', 'request interrupted', '[Request interrupted by user for tool use]']), ['bị lệch, bỏ cách này đi', 'look at the last commit', 'words before', 'words after']);
	});

	test('a parent\'s prompt may start with a tag or a command; after /clear there is none', async () => {
		for (const prompt of ['<task>task from the parent</task>', '<command-name>/review</command-name><command-args>task from the parent</command-args>']) {
			await fs.writeFile(file, entry('user', prompt) + entry('user', 'words of the user'));
			assert.deepStrictEqual(await which(['task from the parent', 'words of the user'], true), ['words of the user']);
		}
		await fs.writeFile(file, entry('user', '<command-name>/clear</command-name>\n<command-message>clear</command-message>\n<command-args></command-args>') + entry('user', 'words of the user'));
		assert.deepStrictEqual(await which(['words of the user'], true), ['words of the user']);
		await fs.writeFile(file, entry('user', 'Implement the following plan: written by the agent', { planContent: 'written by the agent', planFeedback: 'but keep the logo' }) + entry('user', 'words of the user'));
		assert.deepStrictEqual(await which(['written by the agent', 'but keep the logo', 'words of the user'], true), ['but keep the logo', 'words of the user']);
	});

	test('quotes are whole words', async () => {
		await fs.writeFile(file, entry('user', 'Disapproved, redo it. Đã duyệtx cách này. (approved, go on)'));
		assert.deepStrictEqual(await which(['approved, redo it', 'approved, go on', 'đã duyệt cách', 'duyệtx cách', 'duyệtx các', 'redo it. đã']), ['approved, go on', 'duyệtx cách', 'redo it. đã']);
	});

	test('question dialog: notes and free text count, skipped or timed-out questions do not', async () => {
		const ask = entry('assistant', [{ type: 'tool_use', id: 'q', name: 'AskUserQuestion', input: {} }]);
		const answer = (toolUseResult: object) => entry('user', [{ type: 'tool_result', tool_use_id: 'q', content: '' }], { toolUseResult });
		await fs.writeFile(file, ask
			+ answer({ answers: { a: 'chosen option', b: 'skipped by the user' }, annotations: { a: { notes: 'note on the option', preview: 'preview of the option' }, b: { unanswered: 'skipped' } }, response: 'typed instead' })
			+ answer({ answers: { a: 'chosen by timeout' }, afkTimeoutMs: 60000 }));
		assert.deepStrictEqual(await which(['chosen option', 'skipped by the user', 'note on the option', 'preview of the option', 'typed instead', 'chosen by timeout']), ['chosen option', 'note on the option', 'typed instead']);
	});

	test('comparison: case, white space, quotation marks, composed letters; short quotes are whole messages', async () => {
		await fs.writeFile(file, entry('user', 'Logo “đẹp”  rồi,\nđúng ý tôi') + entry('user', 'OK'));
		const quotes = ['logo đẹp rồi, "đúng ý"'.normalize('NFD'), 'ok', 'đẹp', '""'];
		assert.deepStrictEqual(await which(quotes), quotes.slice(0, 2));
	});

	test('in a sub session the first message is the parent agent\'s, answers and later ones are the user\'s', async () => {
		await fs.writeFile(file, entry('user', [{ type: 'text', text: 'task from the parent' }, { type: 'text', text: 'second part of it' }]) + entry('user', 'words of the user'));
		const quotes = ['task from the parent', 'second part of it', 'words of the user'];
		assert.deepStrictEqual(await which(quotes, true), ['words of the user']);
		assert.deepStrictEqual(await which(quotes, false), quotes);
	});

	test('reads what is added, also a line written in two goes', async () => {
		assert.strictEqual(await said('first message'), undefined);
		await fs.writeFile(file, entry('user', 'first message'));
		assert.strictEqual(await said('first message'), true);

		const line = Buffer.from(entry('user', 'tin nhắn thứ hai'));
		const cut = line.indexOf('ắ') + 1; // inside a letter
		await fs.appendFile(file, line.subarray(0, cut));
		assert.strictEqual(await said('tin nhắn thứ hai'), false);
		await fs.appendFile(file, line.subarray(cut, line.length - 1)); // whole, but no newline yet
		assert.strictEqual(await said('tin nhắn thứ hai'), true);
		await fs.appendFile(file, '\n' + entry('user', 'third message'));
		assert.deepStrictEqual(await which(['first message', 'tin nhắn thứ hai', 'third message']), ['first message', 'tin nhắn thứ hai', 'third message']);
	});

	test('does not parse again what it has read', async () => {
		const first = entry('user', 'first message');
		const filler = entry('assistant', 'x'.repeat(3000));
		await fs.writeFile(file, first + filler);
		await said('first message');
		// Same length, and too far back to be noticed: still known shows that it was not read again
		await fs.writeFile(file, entry('user', 'other message') + filler + entry('user', 'added message'));
		assert.deepStrictEqual(await which(['first message', 'other message', 'added message']), ['first message', 'added message']);
	});

	test('a file that shrank or was replaced is read from the start', async () => {
		await fs.writeFile(file, entry('user', 'first message') + entry('user', 'second message'));
		await said('first message');
		await fs.writeFile(file, entry('user', 'shorter message'));
		assert.deepStrictEqual(await which(['first message', 'shorter message']), ['shorter message']);
		await fs.writeFile(file, entry('user', 'a longer replacement of the file') + entry('user', 'with two lines in it'));
		assert.deepStrictEqual(await which(['shorter message', 'a longer replacement', 'with two lines']), ['a longer replacement', 'with two lines']);
		await fs.rm(file);
		assert.strictEqual(await said('a longer replacement'), undefined);
	});

	suite('last said', () => {
		const at = (minute: number) => ({ timestamp: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString() });
		const ask = (id: string) => entry('assistant', [{ type: 'tool_use', id, name: 'AskUserQuestion', input: {} }]);
		const answer = (id: string, toolUseResult: object, minute: number) => entry('user', [{ type: 'tool_result', tool_use_id: id, content: '' }], { toolUseResult, ...at(minute) });
		const filler = (bytes: number) => entry('assistant', 'x'.repeat(1000)).repeat(Math.ceil(bytes / 1000));
		const last = async (startedByAgent = false) => {
			const { said } = await readLastSaid(file, startedByAgent);
			return said && [said.text, (said.at - Date.UTC(2026, 0, 1)) / 60_000];
		};

		test('the last words of the user, not what others wrote after them', async () => {
			await fs.writeFile(file, [
				entry('user', 'an earlier message', at(1)),
				entry('user', [{ type: 'text', text: '<system-reminder>a reminder</system-reminder>Dùng logo gốc' }, { type: 'text', text: 'rồi đóng gói' }], at(2)),
				filler(3_000_000),
				entry('user', 'meta', { isMeta: true, ...at(3) }),
				entry('user', 'sidechain', { isSidechain: true, ...at(3) }),
				entry('user', 'summary', { isCompactSummary: true, ...at(3) }),
				entry('user', '<task-notification>done</task-notification>', at(3)),
				entry('user', 'from a peer', { origin: { kind: 'peer' }, ...at(3) }),
				entry('user', [{ type: 'tool_result', tool_use_id: 't', content: 'output' }], { toolUseResult: { answers: { x: 'of another tool' } }, ...at(3) }),
				'{"type":"user", half',
			].join(''));
			assert.deepStrictEqual(await last(), ['Dùng logo gốc\nrồi đóng gói', 2]);
			await fs.appendFile(file, '\n' + JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: 'có' }, ...at(4) }));
			assert.deepStrictEqual(await last(), ['có', 4]);
		});

		test('answers to a question count, a dialog that closed by itself does not', async () => {
			await fs.writeFile(file, entry('user', 'typed', at(1)) + ask('q1') + filler(200_000) + answer('q1', { answers: { a: 'Màu xanh' }, annotations: { a: { notes: 'nhạt thôi' } } }, 2)
				+ ask('q2') + answer('q2', { answers: { a: 'by timeout' }, afkTimeoutMs: 1 }, 3));
			assert.deepStrictEqual(await last(), ['Màu xanh\nnhạt thôi', 2]);
		});

		test('nothing of the message a parent agent wrote', async () => {
			await fs.writeFile(file, entry('mode', ''));
			assert.strictEqual(await last(true), undefined);
			await fs.appendFile(file, entry('user', 'task from the parent', at(1)) + filler(100_000));
			assert.deepStrictEqual([await last(true), await last()], [undefined, ['task from the parent', 1]]);
			await fs.appendFile(file, entry('user', 'words of the user', at(2)));
			assert.deepStrictEqual(await last(true), ['words of the user', 2]);
		});

		test('long messages are cut, not in the middle of a letter', async () => {
			await fs.writeFile(file, entry('user', '🎉'.repeat(300), at(1)));
			assert.deepStrictEqual(await last(), ['🎉'.repeat(200) + '…', 1]);
			await fs.writeFile(file, entry('user', [{ type: 'image', source: 'A'.repeat(2_500_000) }, { type: 'text', text: 'look' }], at(1)) + filler(100_000));
			assert.deepStrictEqual(await last(), ['look', 1]);
		});

		test('reads only what was added, and further back for the question of an answer', async () => {
			await fs.writeFile(file, entry('user', 'first', at(1)) + ask('q') + '{"type":"user","ti');
			const first = await readLastSaid(file, false);
			// Same length: still known shows that it was not read again
			await fs.writeFile(file, entry('user', 'other', at(1)) + ask('q') + filler(100_000));
			const second = await readLastSaid(file, false, first);
			assert.deepStrictEqual([first.said?.text, second.said?.text], ['first', 'first']);
			await fs.appendFile(file, answer('q', { answers: { a: 'yes' } }, 2));
			const third = await readLastSaid(file, false, second);
			assert.strictEqual(third.said?.text, 'yes');
			// Shorter than before: another file
			await fs.writeFile(file, entry('user', 'new', at(3)));
			assert.strictEqual((await readLastSaid(file, false, third)).said?.text, 'new');
		});
	});

	test('lines longer than one read', async () => {
		const image = [{ type: 'image', source: 'A'.repeat(2_500_000) }, { type: 'text', text: 'look at this picture' }];
		await fs.writeFile(file, entry('user', image) + entry('user', 'after the picture'));
		assert.deepStrictEqual(await which(['look at this picture', 'after the picture']), ['look at this picture', 'after the picture']);
	});
});
