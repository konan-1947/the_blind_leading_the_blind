/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { isWindows } from '../../../../../base/common/platform.js';
import { AcknowledgeDocCommentsToken, IAccessibilitySignalService, Sound } from '../../../../../platform/accessibilitySignal/browser/accessibilitySignalService.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ExtensionIdentifier } from '../../../../../platform/extensions/common/extensions.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { LEGACY_EXTENSION_ID } from '../../common/legacyTabs.js';
import { IAiCliSessionsService } from './aiCliCoreSessions.js';
import { ISessionRow, SessionRowState } from './sessionMonitor.js';

/** Set once the extension's sound hooks were looked for in Claude's settings */
const LEGACY_HOOKS_REMOVED_KEY = 'aiCli.legacySoundHooksRemoved';

/** What a session's state change sounds like: its turn ended, or it waits for the user */
export type SessionSound = 'done' | 'needs';

/** The sound of one session that went from `before` to `after` */
export function soundOf(before: string | undefined, after: string): SessionSound | undefined {
	return before === undefined || before === after ? undefined
		: after === 'needs' ? 'needs'
			: before === 'working' && (after === 'doneUnseen' || after === 'idle') ? 'done' : undefined;
}

/**
 * The sounds for going from the states of `before` to those of `after` (session key to state):
 * one per kind at most. A session seen for the first time makes none.
 */
export function sessionSounds(before: ReadonlyMap<string, SessionRowState>, after: ReadonlyMap<string, SessionRowState>): SessionSound[] {
	const sounds = new Set<SessionSound>();
	for (const [key, state] of after) {
		const sound = soundOf(before.get(key), state);
		if (sound) {
			sounds.add(sound);
		}
	}
	return [...sounds];
}

/**
 * With `aiCli.soundNotifications`, plays a sound when a session of the Sessions view finishes its
 * turn or needs the user (permission, question). Core's sounds: every platform, no Claude hooks.
 */
export class AiCliSoundNotifications extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.soundNotifications';

	private states = new Map<string, SessionRowState>();

	constructor(
		@IAiCliSessionsService private readonly sessions: IAiCliSessionsService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IAccessibilitySignalService private readonly signalService: IAccessibilitySignalService,
		@IStorageService private readonly storageService: IStorageService,
		@IExtensionService private readonly extensionService: IExtensionService,
		@IAiCliHostService private readonly hostService: IAiCliHostService,
	) {
		super();
		this.states = statesOf(this.sessions.rows());
		this._register(this.sessions.onDidChange(() => this.update()));
		// Done in a host started for something else: a fresh profile must not start one for it
		if (isWindows && !this.storageService.getBoolean(LEGACY_HOOKS_REMOVED_KEY, StorageScope.APPLICATION, false)) {
			if (this.hostService.started) {
				void this.removeLegacyHooks();
			} else {
				this._register(Event.once(this.hostService.onDidStart)(() => void this.removeLegacyHooks()));
			}
		}
	}

	/**
	 * The extension played its sounds through Claude hooks (Windows): once it is gone they would
	 * sound twice, so they are taken out of Claude's settings, once
	 */
	private async removeLegacyHooks(): Promise<void> {
		if (this.storageService.getBoolean(LEGACY_HOOKS_REMOVED_KEY, StorageScope.APPLICATION, false)) {
			return;
		}
		await this.extensionService.whenInstalledExtensionsRegistered();
		if (this.extensionService.extensions.some(extension => ExtensionIdentifier.equals(extension.identifier, LEGACY_EXTENSION_ID))) {
			return;
		}
		try {
			await (await this.hostService.host()).removeLegacySoundHooks();
			this.storageService.store(LEGACY_HOOKS_REMOVED_KEY, true, StorageScope.APPLICATION, StorageTarget.MACHINE);
		} catch {
			// The host is down: next start
		}
	}

	private update(): void {
		const states = statesOf(this.sessions.rows());
		const sounds = sessionSounds(this.states, states);
		this.states = states;
		if (!sounds.length || this.configurationService.getValue<boolean>(AiCliSetting.SoundNotifications) !== true) {
			return;
		}
		for (const sound of sounds) {
			void this.signalService.playSound(sound === 'needs' ? Sound.terminalBell : Sound.taskCompleted, true, AcknowledgeDocCommentsToken);
		}
	}
}

function statesOf(rows: readonly ISessionRow[]): Map<string, SessionRowState> {
	return new Map(rows.map(row => [row.key, row.state]));
}
