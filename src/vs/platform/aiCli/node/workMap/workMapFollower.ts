/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { FSWatcher, promises as fs, watch } from 'fs';
import { RunOnceScheduler } from '../../../../base/common/async.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, IDisposable, MutableDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { basename, dirname, join } from '../../../../base/common/path.js';
import { IProcessEnvironment } from '../../../../base/common/platform.js';
import { IWorkMapOfFolder } from '../../common/workMap.js';
import { AGENT_STARTED_DIR, AgentStartedSessions } from './workMapAgentSessions.js';
import { WorkMapConversations } from './workMapConversations.js';
import { resolveWorkMapLocation, workMapsRoot } from './workMapLocation.js';
import { WorkMapStore } from './workMapStore.js';

/** An update appends to two files, one right after the other */
const CHANGE_DELAY_MS = 100;

/**
 * Reads a folder's work map for the UI and tells when it changes. Any window's process may write
 * it, so its folder is watched, from the first read on.
 */
export class WorkMapFollower extends Disposable {

	private readonly _onDidChange = this._register(new Emitter<void>());
	/** The map read last changed (coalesced) */
	readonly onDidChange: Event<void> = this._onDidChange.event;

	private readonly conversations: WorkMapConversations;
	private readonly watcher = this._register(new MutableDisposable());
	/** The map's folder that is followed, and the one watched for it: its parent until it exists */
	private followed: { readonly dir: string; readonly watched: string } | undefined;
	private readonly changedSoon = this._register(new RunOnceScheduler(() => void this.changed(), CHANGE_DELAY_MS));

	constructor(
		private readonly env: () => IProcessEnvironment,
		configDir: () => string,
		private readonly logWarning: (message: string) => void,
		private readonly root = workMapsRoot(),
	) {
		super();
		this.conversations = new WorkMapConversations(configDir, new AgentStartedSessions(join(root, AGENT_STARTED_DIR)));
	}

	async read(folder: string, sessionIds: readonly string[]): Promise<IWorkMapOfFolder> {
		const { dir, repo, projectName } = await resolveWorkMapLocation(folder, this.env(), this.root);
		// Watched first, so that no change falls between the read and the watch
		await this.follow(dir);
		const map = await new WorkMapStore(dir, repo, projectName).snapshot();
		const ids = new Set([...map.journal.map(line => line.sessionId), ...sessionIds]);
		return { projectName, map, conversations: await this.conversations.read(folder, [...ids]) };
	}

	private async follow(dir: string): Promise<void> {
		if (this.followed?.dir === dir) {
			return;
		}
		// Something to watch until the first update creates `dir`. Owner only, as in workMapOpener
		await fs.mkdir(dirname(dir), { recursive: true, mode: 0o700 });
		if (!this._store.isDisposed) {
			this.watch(dir);
		}
	}

	private watch(dir: string): void {
		const parent = dirname(dir);
		let watched = dir;
		let watcher = this.tryWatch(dir, dir);
		if (!watcher) {
			const outer = this.tryWatch(parent, dir);
			// It may have been created just before its parent was watched
			watcher = this.tryWatch(dir, dir);
			if (watcher) {
				outer?.dispose();
			} else {
				watcher = outer;
				watched = parent;
			}
		}
		this.watcher.value = watcher;
		// Not watched (an error): the next read tries again
		this.followed = watcher && { dir, watched };
	}

	private tryWatch(folder: string, dir: string): IDisposable | undefined {
		let watcher: FSWatcher;
		try {
			watcher = watch(folder, (_event, name) => {
				// In the parent only `dir` matters; in `dir` the writers' lock does not
				if (!name || (folder === dir ? !name.startsWith('.lock') : name === basename(dir))) {
					if (!this.changedSoon.isScheduled()) {
						this.changedSoon.schedule();
					}
				}
			});
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
				this.logWarning(`[WorkMap] cannot watch ${folder}: ${error}`);
			}
			return undefined;
		}
		const disposable = toDisposable(() => watcher.close());
		watcher.on('error', () => {
			if (this.watcher.value === disposable) {
				this.watcher.clear();
				this.followed = undefined; // the next read tries again
			}
		});
		return disposable;
	}

	private async changed(): Promise<void> {
		const { dir, watched } = this.followed ?? {};
		// The map's folder was created, or deleted
		if (dir && (watched !== dir || !await fs.access(dir).then(() => true, () => false)) && this.followed?.dir === dir && !this._store.isDisposed) {
			this.watch(dir);
		}
		this._onDidChange.fire();
	}
}
