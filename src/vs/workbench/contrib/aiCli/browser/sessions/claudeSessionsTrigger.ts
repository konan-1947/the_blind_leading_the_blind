/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { env } from '../../../../../base/common/process.js';
import { basename, joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { FileChangeType, IFileService } from '../../../../../platform/files/common/files.js';
import { IPathService } from '../../../../services/path/common/pathService.js';

/**
 * Tells when a `claude` CLI runs on this machine, without the AI CLI host: Claude Code registers
 * each running session as `<config>/sessions/<pid>.json` (`<config>` is `$CLAUDE_CONFIG_DIR`, else
 * `~/.claude`). The sessions service starts the host (which finds the CLIs in the window's
 * terminals and folders) only once that happens, so a window that never runs an agent never
 * starts the host.
 *
 * Watches the deepest of `sessions/`, `<config>/` and the home folder that exists (one
 * non-recursive watcher), and fires `onClaudeRunning` once: at once when a session is registered
 * already, else at the first registration.
 */
export class AiCliClaudeSessionsTrigger extends Disposable {

	private readonly watcher = this._register(new MutableDisposable());
	private fired = false;

	constructor(
		private readonly onClaudeRunning: () => void,
		@IFileService private readonly fileService: IFileService,
		@IPathService private readonly pathService: IPathService,
	) {
		super();
		void this.start();
	}

	private async start(): Promise<void> {
		const home = this.pathService.userHome({ preferLocal: true });
		const configured = typeof env.CLAUDE_CONFIG_DIR === 'string' && env.CLAUDE_CONFIG_DIR ? URI.file(env.CLAUDE_CONFIG_DIR) : undefined;
		const config = configured ?? joinPath(home, '.claude');
		const sessions = joinPath(config, 'sessions');
		await this.watch([sessions, config, home]);
	}

	/** Watches the first of `chain` (deepest first) that exists; one level up waits for the next one to appear */
	private async watch(chain: readonly URI[]): Promise<void> {
		for (let i = 0; i < chain.length; i++) {
			if (this._store.isDisposed || this.fired) {
				return;
			}
			const dir = chain[i];
			let children: readonly { readonly name: string }[] | undefined;
			try {
				const stat = await this.fileService.resolve(dir);
				if (!stat.isDirectory) {
					continue;
				}
				children = stat.children ?? [];
			} catch {
				continue; // missing: one level up
			}
			if (this._store.isDisposed || this.fired) {
				return;
			}
			if (i === 0 && children.some(child => child.name.endsWith('.json'))) {
				this.fire();
				return;
			}
			const store = new DisposableStore();
			const watcher = store.add(this.fileService.createWatcher(dir, { recursive: false, excludes: [] }));
			const below = i > 0 ? chain[i - 1] : undefined;
			store.add(watcher.onDidChange(e => {
				if (!below) {
					if ([...e.rawAdded, ...e.rawUpdated].some(file => basename(file).endsWith('.json'))) {
						this.fire();
					}
				} else if (e.contains(below, FileChangeType.ADDED)) {
					// The folder below appeared: watch it instead (or fire, if a session is in it already)
					void this.watch(chain.slice(i - 1));
				}
			}));
			this.watcher.value = store;
			return;
		}
	}

	private fire(): void {
		if (this.fired || this._store.isDisposed) {
			return;
		}
		this.fired = true;
		this.watcher.clear();
		this.onClaudeRunning();
	}
}
