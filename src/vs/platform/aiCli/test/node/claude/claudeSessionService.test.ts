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
import { ClaudeSessionService } from '../../../node/claude/services/claude/ClaudeSessionService.js';
import { readTranscript, withoutToolImages } from '../../../node/claude/services/claude/transcriptReader.js';
import { ILogService } from '../../../node/claude/services/logService.js';

const log = new Proxy({}, { get: () => () => undefined }) as ILogService;
const sid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
const IMAGE = 'A'.repeat(3 * 1024 * 1024);

suite('AiCli Claude session service', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	let configDir: string;
	let folder: string;
	let oldConfigDir: string | undefined;

	setup(async () => {
		configDir = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-sessions');
		folder = join(configDir, 'projects', '-p');
		await fs.mkdir(folder, { recursive: true });
		oldConfigDir = process.env.CLAUDE_CONFIG_DIR;
		process.env.CLAUDE_CONFIG_DIR = configDir;
	});

	teardown(async () => {
		if (oldConfigDir === undefined) {
			delete process.env.CLAUDE_CONFIG_DIR;
		} else {
			process.env.CLAUDE_CONFIG_DIR = oldConfigDir;
		}
		await fs.rm(configDir, { recursive: true, force: true });
	});

	const write = (n: number, entries: readonly object[], end = '\n') =>
		fs.writeFile(join(folder, `${sid(n)}.jsonl`), entries.map(entry => JSON.stringify(entry)).join('\n') + end);
	const user = (uuid: string, parentUuid: string | null, n: number, content: unknown, more: object = {}) =>
		({ type: 'user', uuid, parentUuid, timestamp: at(n), message: { role: 'user', content }, ...more });
	const assistant = (uuid: string, parentUuid: string | null, n: number, more: object = {}) =>
		({ type: 'assistant', uuid, parentUuid, timestamp: at(n), message: { id: `m-${uuid}`, model: 'claude-x', content: [{ type: 'text', text: uuid }] }, ...more });
	const toolResult = [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: IMAGE } }, { type: 'text', text: 'shot' }] }];

	test('lines are read across chunks, damaged ones left out, and reading can stop', async () => {
		const file = join(folder, 'x.jsonl');
		const long = '\u00e9'.repeat(700_000); // two bytes each: split by the 1 MB chunks
		await fs.writeFile(file, `{"n":1}\n\n{"n":\n${JSON.stringify({ n: 2, long })}\n{"n":3}`);
		const seen: unknown[] = [];
		await readTranscript(file, entry => { seen.push(entry.n === 2 ? entry.long === long : entry.n); });
		assert.deepStrictEqual(seen, [1, true, 3]);
		let count = 0;
		await readTranscript(file, () => ++count < 2);
		assert.strictEqual(count, 2);
		await readTranscript(join(folder, 'missing.jsonl'), () => assert.fail());
	});

	test('tool images lose their data, attached images and the rest of the results stay', () => {
		const attached = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'mine' } };
		const patch = [{ lines: ['+a'] }];
		assert.deepStrictEqual(withoutToolImages({ type: 'user', message: { content: [attached, ...toolResult] }, tool_use_result: { type: 'image', file: { base64: IMAGE, type: 'image/png' } } }), {
			type: 'user',
			message: { content: [attached, { ...toolResult[0], content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: '' } }, { type: 'text', text: 'shot' }] }] },
			tool_use_result: { type: 'image', file: { base64: '', type: 'image/png' } },
		});
		const slim = (toolUseResult: unknown) => (withoutToolImages({ type: 'user', toolUseResult }) as { toolUseResult: unknown }).toolUseResult;
		assert.deepStrictEqual(slim({ originalFile: 'all of it', structuredPatch: patch }), { structuredPatch: patch });
		assert.deepStrictEqual(slim({ stdout: 'data:image/png;base64,AA', isImage: true }), { stdout: '', isImage: true });
		assert.deepStrictEqual(slim({ stdout: 'text', isImage: false, data: 'kept' }), { stdout: 'text', isImage: false, data: 'kept' });
		assert.deepStrictEqual(slim([{ type: 'image', data: IMAGE, mimeType: 'image/png' }]), [{ type: 'image', data: '', mimeType: 'image/png' }]);
		assert.strictEqual(slim('Error: no'), 'Error: no');
		const message = { type: 'assistant', message: { content: toolResult } };
		assert.strictEqual(withoutToolImages(message), message);
	});

	test('a session is its newest chain, across a compaction and another transcript, with its last settings', async () => {
		await write(1, [user('a', null, 1, 'first'), assistant('b', 'a', 2), assistant('dead end', 'a', 3)]);
		await write(2, [
			user('c', 'b', 4, 'second', { permissionMode: 'plan' }),
			assistant('d', 'c', 5, { effort: 'high', requestedModel: 'claude-y' }),
			assistant('sub', null, 6, { isSidechain: true, effort: 'low' }),
			{ type: 'system', subtype: 'compact_boundary', uuid: 'e', parentUuid: null, logicalParentUuid: 'd', timestamp: at(7), compactMetadata: { trigger: 'auto' } },
			user('f', 'e', 8, toolResult, { toolUseResult: { file: { base64: IMAGE } } }),
		]);
		const service = new ClaudeSessionService(log);
		const { messages, settings } = await service.getSession(sid(2), '/p');
		assert.deepStrictEqual(messages.map(m => m.subtype ?? m.session_id), ['a', 'b', 'c', 'd', 'compact_boundary', 'f']);
		assert.ok(JSON.stringify(messages).length < 5000);
		assert.deepStrictEqual(settings, { permissionMode: 'plan', effort: 'high', model: 'claude-y' });
		assert.deepStrictEqual(await service.getSession(sid(9), '/p'), { messages: [], settings: {} });
		assert.deepStrictEqual(await service.getRewindPoint(sid(2), 'd', '/p'), { found: true, parentUuid: 'c' });
		assert.deepStrictEqual(await service.getRewindPoint(sid(2), 'zz', '/p'), { found: false, parentUuid: null });
	});

	test('the list has one row per conversation, from the ends of the files, and follows changes', async () => {
		const filler = Array.from({ length: 5 }, (_, i) => user(`f${i}`, null, i, toolResult));
		await write(1, [user('a', null, 1, 'Fix  the\nbuild'), ...filler, { type: 'ai-title', aiTitle: 'Build fix' }, assistant('z', 'a', 50)]);
		await write(2, [user('m', null, 1, 'meta', { isMeta: true }), user('n', null, 2, '<command-name>/x</command-name>'), user('a', null, 3, `Explain\nthis ${'x'.repeat(60)}`), assistant('dead end', 'a', 4), assistant('b', 'a', 5)]);
		await write(3, [{ type: 'custom-title', customTitle: 'Mine' }, { type: 'ai-title', aiTitle: 'Theirs' }, ...filler, user('last', null, 60, toolResult)]);
		await write(4, [{ type: 'ai-title', aiTitle: 'nothing said yet' }]);
		await fs.writeFile(join(folder, 'agent-1.jsonl'), JSON.stringify(user('a', null, 1, 'sub agent')));
		for (const n of [1, 2, 3, 4]) {
			await fs.utimes(join(folder, `${sid(n)}.jsonl`), 100 + n, 100 + n);
		}
		const service = new ClaudeSessionService(log);
		const rows = async (limit?: number) => {
			const { sessions, hasMore } = await service.listSessions('/p', limit);
			return [hasMore, ...sessions.map(s => [Number(s.id.slice(-2)), s.summary, new Date(s.lastModified).toISOString()])];
		};
		assert.deepStrictEqual(await rows(), [
			false,
			[3, 'Mine', at(60)],
			[2, `Explain this ${'x'.repeat(32)}...`, at(5)],
			[1, 'Build fix', at(50)],
		]);
		await fs.appendFile(join(folder, `${sid(1)}.jsonl`), JSON.stringify({ type: 'custom-title', customTitle: 'Renamed' }) + '\n' + JSON.stringify(assistant('y', 'z', 70)) + '\n');
		assert.deepStrictEqual(await rows(1), [true, [1, 'Renamed', at(70)]]);
	});
});
