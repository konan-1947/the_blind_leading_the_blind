/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../../base/common/event.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { IAiCliClaudeUiMessage, IAiCliClaudeUiTabRequest, IAiCliHost } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { IAiCliOmpEvent, IAiCliOmpStart } from '../../../../../platform/aiCli/common/omp.js';
import { IWorkMapOfFolder } from '../../../../../platform/aiCli/common/workMap.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';

/** The chat half of the AI CLI host (Claude UI and OMP), recording what the editors ask */
export class FakeAiCliHost {
	readonly calls: string[] = [];
	readonly onRestart: Emitter<void>;
	readonly onClaudeUiMessage: Emitter<IAiCliClaudeUiMessage>;
	readonly onClaudeUiTabRequest: Emitter<IAiCliClaudeUiTabRequest>;
	readonly onOmpEvent: Emitter<IAiCliOmpEvent>;
	readonly onDidChangeWorkMap: Emitter<void>;
	/** Answers `readWorkMap` */
	workMap: (folder: string, sessionIds: readonly string[]) => Promise<IWorkMapOfFolder> = async () => { throw new Error('no work map'); };

	constructor(store: DisposableStore) {
		this.onRestart = store.add(new Emitter<void>());
		this.onClaudeUiMessage = store.add(new Emitter<IAiCliClaudeUiMessage>());
		this.onClaudeUiTabRequest = store.add(new Emitter<IAiCliClaudeUiTabRequest>());
		this.onOmpEvent = store.add(new Emitter<IAiCliOmpEvent>());
		this.onDidChangeWorkMap = store.add(new Emitter<void>());
	}

	readonly host: IAiCliHost = {
		onClaudeUiMessage: (listener: (e: IAiCliClaudeUiMessage) => void) => this.onClaudeUiMessage.event(listener),
		onClaudeUiTabRequest: (listener: (e: IAiCliClaudeUiTabRequest) => void) => this.onClaudeUiTabRequest.event(listener),
		onOmpEvent: (listener: (e: IAiCliOmpEvent) => void) => this.onOmpEvent.event(listener),
		sendClaudeUiMessage: async (id: string, message: unknown) => { this.calls.push(`claude ${id} ${JSON.stringify(message)}`); },
		releaseClaudeUiTab: async (id: string) => { this.calls.push(`release ${id}`); },
		updateClaudeUiTab: async (id: string, info: { title?: string; parentId?: string }) => { this.calls.push(`update ${id} ${info.title} ${info.parentId}`); },
		startOmp: async (start: IAiCliOmpStart) => { this.calls.push(`startOmp ${start.id} ${start.cols}x${start.rows} ${start.resume}`); },
		sendOmpMessage: async (id: string, message: { type: string }) => { this.calls.push(`omp ${id} ${message.type}`); },
		closeOmp: async (id: string) => { this.calls.push(`closeOmp ${id}`); },
		setOmpDark: async () => { },
		onDidChangeWorkMap: (listener: () => void) => this.onDidChangeWorkMap.event(listener),
		readWorkMap: (folder: string, sessionIds: readonly string[]) => {
			this.calls.push(`workMap ${folder} ${sessionIds.join()}`);
			return this.workMap(folder, sessionIds);
		},
	} satisfies Partial<IAiCliHost> as unknown as IAiCliHost;

	readonly service: IAiCliHostService = {
		_serviceBrand: undefined,
		onDidRestart: listener => this.onRestart.event(listener),
		onDidStart: () => ({ dispose() { } }),
		started: true,
		host: async () => this.host,
		ping: async () => ({ pid: 1, path: undefined }),
	};
}
