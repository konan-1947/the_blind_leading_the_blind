/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { findTranscript } from './claudeSessionTitle.js';

/**
 * A session's idle line is the CLI's own `/recap` of the conversation (1-2 sentences: the goal,
 * where it stands, the next step), not its last message.
 *
 * Run once per finished turn, right away, while the conversation's prompt cache is warm (it then
 * costs one short request; a cold cache costs about ten times more):
 * `claude -p /recap --resume <id> --fork-session --no-session-persistence` in the conversation's
 * folder, with the model of its last answer (another model would not hit the cache). The fork
 * leaves the conversation untouched and writes no transcript. The user's hooks do not run for it;
 * their MCP servers do load, as without them the tools, and so the cached prompt, would differ.
 */

const TIMEOUT_MS = 90_000;
/** Bytes read from the end of the transcript for its folder and last model */
const TAIL_BYTES = 256 * 1024;
/** `--settings` of a recap. With Code Mode a Code Mode conversation can be resumed (the CLI refuses it otherwise) */
const recapSettings = (withCodeMode: boolean) => JSON.stringify({
	disableAllHooks: true,
	...(withCodeMode ? { env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' } } : {}),
});

/** The folder a conversation runs in and the model of its last answer, from its transcript's last lines */
export function conversationPlace(tail: string): { readonly cwd?: string; readonly model?: string } {
	let cwd: string | undefined;
	let model: string | undefined;
	const lines = tail.split('\n');
	for (let i = lines.length - 1; i >= 0 && (!cwd || !model); i--) {
		let line;
		try {
			line = JSON.parse(lines[i]);
		} catch {
			continue;
		}
		if (!cwd && typeof line?.cwd === 'string') {
			cwd = line.cwd;
		}
		const lineModel = line?.type === 'assistant' ? line.message?.model : undefined;
		if (!model && typeof lineModel === 'string' && lineModel !== '<synthetic>') {
			model = lineModel;
		}
	}
	return { cwd, model };
}

async function readTail(file: string): Promise<string> {
	const handle = await fs.open(file, 'r');
	try {
		const { size } = await handle.stat();
		const length = Math.min(size, TAIL_BYTES);
		const buffer = Buffer.alloc(length);
		await handle.read(buffer, 0, length, size - length);
		return buffer.toString('utf8');
	} finally {
		await handle.close();
	}
}

/** Conversations that need Code Mode to be resumed */
const codeMode = new Set<string>();

/** The `/recap` of the conversation `sessionId` (undefined when its transcript or folder is unknown, or `signal` stopped it) */
export async function recapClaudeSession(cliPath: string, configDir: string, sessionId: string, env: NodeJS.ProcessEnv, log: (line: string) => void, signal?: AbortSignal): Promise<string | undefined> {
	const file = await findTranscript(configDir, sessionId);
	if (!file) {
		return undefined;
	}
	const { cwd, model } = conversationPlace(await readTail(file));
	if (!cwd) {
		return undefined;
	}
	const first = await run(cliPath, sessionId, cwd, model, codeMode.has(sessionId), env, log, signal);
	if (signal?.aborted) {
		return undefined;
	}
	if (first.ok) {
		return first.text;
	}
	// A Code Mode conversation is only resumed with Code Mode on (and the CLI says so for free)
	if (!codeMode.has(sessionId) && /code mode/i.test(first.text)) {
		codeMode.add(sessionId);
		const again = await run(cliPath, sessionId, cwd, model, true, env, log, signal);
		if (signal?.aborted) {
			return undefined;
		}
		if (again.ok) {
			return again.text;
		}
		throw new Error(again.text);
	}
	throw new Error(first.text);
}

async function run(cliPath: string, sessionId: string, cwd: string, model: string | undefined, withCodeMode: boolean, baseEnv: NodeJS.ProcessEnv, log: (line: string) => void, signal: AbortSignal | undefined): Promise<{ ok: boolean; text: string }> {
	if (signal?.aborted) {
		return { ok: false, text: '' };
	}
	const args = [
		'-p', '/recap', '--resume', sessionId, '--fork-session', '--no-session-persistence',
		'--output-format', 'json',
		...(model ? ['--model', model] : []),
		'--settings', recapSettings(withCodeMode),
	];
	const [command, argv] = /\.(c|m)?js$/i.test(cliPath) ? [process.execPath, [cliPath, ...args]] : [cliPath, args];
	const env: NodeJS.ProcessEnv = { ...baseEnv };
	// Not a nested session of a Claude Code that started this app
	delete env.CLAUDECODE;
	delete env.CLAUDE_CODE_ENTRYPOINT;
	if (command === process.execPath) {
		env.ELECTRON_RUN_AS_NODE = '1';
	}
	const out = await new Promise<{ code: number | null; stdout: string }>((resolve, reject) => {
		const child = spawn(command, argv, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
		let stdout = '';
		child.stdout.on('data', chunk => { stdout += chunk; });
		child.stderr.on('data', () => undefined);
		const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
		const stop = () => { child.kill(); };
		signal?.addEventListener('abort', stop);
		const ended = () => { clearTimeout(timer); signal?.removeEventListener('abort', stop); };
		child.on('error', error => { ended(); reject(error); });
		child.on('close', code => { ended(); resolve({ code, stdout }); });
	});
	let result;
	try {
		result = JSON.parse(out.stdout.trim().split('\n').pop() ?? '');
	} catch {
		return { ok: false, text: out.stdout.trim().slice(0, 300) || `exit ${out.code}` };
	}
	if (result?.is_error || typeof result?.result !== 'string') {
		const errors = Array.isArray(result?.errors) ? result.errors.join(' ') : String(result?.result ?? '');
		return { ok: false, text: errors || `exit ${out.code}` };
	}
	const usage: Record<string, { costUSD?: unknown }> = result.model_usage_since_last_result ?? {};
	const cost = Object.values(usage).reduce((sum, u) => sum + (typeof u?.costUSD === 'number' ? u.costUSD : 0), 0);
	log(`[recap] ${sessionId.slice(0, 8)} ${result.duration_ms ?? '?'}ms ~${cost.toFixed(3)} USD`);
	return { ok: true, text: result.result.trim() };
}
