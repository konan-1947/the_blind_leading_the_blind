/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Performance benchmark of the AI CLI diff (Tasks 2.8 / 4.6 / 12.2 in
 * docs/superpowers/plans/2026-12-09-ai-cli-diff-view-native-port.md).
 *
 *   node scripts/ai-cli/bench-diff.mts [N...]      (default: 20 50)
 *
 * For each N: creates a temporary workspace with N files of 300 lines, opens the dev app
 * (./scripts/code.sh) with a temporary profile, waits for the window, then an outside process
 * changes the N files within 2 s. Records:
 *   - pendingMs: time from the first write until all N files are pending
 *     (read from `aiCli.snapshots` in the workspace's storage);
 *   - settleMs: time until the RSS of the app's whole process tree is stable
 *     (changes < 2% over 5 s), roughly when every diff tab has opened;
 *   - rssBeforeMB / rssPeakMB / rssAfterMB: total RSS of the app's process tree.
 * Tab switch latency (Alt+L) is not measured automatically: it needs a performance mark in the diff editor.
 */

import { spawn, execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const root = path.resolve(import.meta.dirname, '..', '..');
const sizes = process.argv.slice(2).map(Number).filter(n => n > 0);
const counts = sizes.length ? sizes : [20, 50];

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function treeRssKB(rootPid: number): number {
	const out = execFileSync('ps', ['-eo', 'pid=,ppid=,rss='], { encoding: 'utf8' });
	const children = new Map<number, number[]>();
	const rss = new Map<number, number>();
	for (const line of out.trim().split('\n')) {
		const [pid, ppid, kb] = line.trim().split(/\s+/).map(Number);
		rss.set(pid, kb);
		children.set(ppid, [...(children.get(ppid) ?? []), pid]);
	}
	let total = 0;
	const stack = [rootPid];
	while (stack.length) {
		const pid = stack.pop()!;
		total += rss.get(pid) ?? 0;
		stack.push(...(children.get(pid) ?? []));
	}
	return total;
}

function pendingCount(userDataDir: string): number {
	const storage = path.join(userDataDir, 'User', 'workspaceStorage');
	if (!fs.existsSync(storage)) {
		return 0;
	}
	let count = 0;
	for (const dir of fs.readdirSync(storage)) {
		const file = path.join(storage, dir, 'state.vscdb');
		if (!fs.existsSync(file)) {
			continue;
		}
		try {
			const db = new DatabaseSync(file, { readOnly: true });
			const core = db.prepare(`SELECT value FROM ItemTable WHERE key = 'aiCli.snapshots'`).get() as { value?: string } | undefined;
			db.close();
			const snapshots = core?.value ? JSON.parse(core.value) : undefined;
			count += snapshots ? Object.keys(snapshots).length : 0;
		} catch {
			// database busy: try again on the next poll
		}
	}
	return count;
}

/** The window is up: its extension host started (after the workbench restored) */
function windowUp(userDataDir: string): boolean {
	const logs = path.join(userDataDir, 'logs');
	return fs.existsSync(logs) && (fs.readdirSync(logs, { recursive: true }) as string[]).some(file => file.endsWith('exthost.log'));
}

async function bench(n: number) {
	const base = fs.mkdtempSync(path.join(os.tmpdir(), `ai-cli-bench-${n}-`));
	const ws = path.join(base, 'ws');
	const userDataDir = path.join(base, 'ud');
	fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
	const body = Array.from({ length: 300 }, (_, i) => `export const value${i} = ${i};`).join('\n') + '\n';
	for (let i = 0; i < n; i++) {
		fs.writeFileSync(path.join(ws, 'src', `file${i}.ts`), body);
	}

	const app = spawn(path.join(root, 'scripts', 'code.sh'), [
		'--disable-workspace-trust', '--skip-welcome', '--user-data-dir', userDataDir,
		'--extensions-dir', path.join(base, 'ext'), '--new-window', ws,
	], { cwd: root, env: { ...process.env, VSCODE_SKIP_PRELAUNCH: '1' }, stdio: 'ignore', detached: true });

	try {
		const startWait = Date.now();
		while (!windowUp(userDataDir)) {
			if (Date.now() - startWait > 120_000) {
				throw new Error('the window did not open within 120 s');
			}
			await sleep(500);
		}
		await sleep(10_000); // baseline scan
		const rssBefore = treeRssKB(app.pid!);

		const t0 = Date.now();
		for (let i = 0; i < n; i++) {
			const changed = body.replace(`value${i * 7 % 300} = `, `value${i * 7 % 300} = 1000 + `) + `// edited ${i}\n`;
			fs.writeFileSync(path.join(ws, 'src', `file${i}.ts`), changed);
			await sleep(2000 / n);
		}

		let pendingMs = -1;
		let peak = rssBefore;
		let last = rssBefore;
		let stableSince = Date.now();
		let settleMs = -1;
		while (Date.now() - t0 < 180_000) {
			await sleep(500);
			const rss = treeRssKB(app.pid!);
			peak = Math.max(peak, rss);
			if (pendingMs < 0 && pendingCount(userDataDir) >= n) {
				pendingMs = Date.now() - t0;
			}
			if (Math.abs(rss - last) / last > 0.02) {
				last = rss;
				stableSince = Date.now();
			} else if (pendingMs >= 0 && Date.now() - stableSince >= 5000) {
				settleMs = stableSince - t0;
				break;
			}
		}
		const rssAfter = treeRssKB(app.pid!);
		const mb = (kb: number) => Math.round(kb / 1024);
		return { n, pendingMs, settleMs, rssBeforeMB: mb(rssBefore), rssPeakMB: mb(peak), rssAfterMB: mb(rssAfter) };
	} finally {
		try {
			process.kill(-app.pid!, 'SIGTERM');
		} catch {
			// already gone
		}
		await sleep(3000);
		fs.rmSync(base, { recursive: true, force: true });
	}
}

const results = [];
for (const n of counts) {
	const result = await bench(n);
	console.log(JSON.stringify(result));
	results.push(result);
}
console.table(results);
