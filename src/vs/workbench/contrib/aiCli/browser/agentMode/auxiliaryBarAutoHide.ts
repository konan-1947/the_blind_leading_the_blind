/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { mainWindow } from '../../../../../base/browser/window.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IWorkbenchLayoutService, Parts } from '../../../../services/layout/browser/layoutService.js';
import { NarrowCrossing } from '../../common/narrowCrossing.js';
import { IAiCliAgentModeService } from './agentModeService.js';

/**
 * Agent mode: dragging the auxiliary bar (the AI Changes view) narrower than a quarter of the screen
 * hides it, as the extension's panel did. It fires once per wide → narrow drag and does not touch a
 * bar that was already narrow when Agent mode started.
 */
export class AiCliAuxiliaryBarAutoHide extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.aiCliAuxiliaryBarAutoHide';

	private readonly watcher = this._register(new MutableDisposable());

	constructor(
		@IAiCliAgentModeService private readonly agentMode: IAiCliAgentModeService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
	) {
		super();
		this._register(agentMode.onDidChange(() => this.update()));
		this.update();
	}

	private update(): void {
		if (!this.agentMode.active) {
			this.watcher.clear();
			return;
		}
		if (this.watcher.value) {
			return;
		}
		const part = this.layoutService.getContainer(mainWindow, Parts.AUXILIARYBAR_PART);
		if (!part) {
			return;
		}
		const crossing = new NarrowCrossing();
		const observer = new mainWindow.ResizeObserver(() => {
			if (!this.layoutService.isVisible(Parts.AUXILIARYBAR_PART)) {
				crossing.reset();
				return;
			}
			const threshold = Math.floor((mainWindow.screen.availWidth || 1920) / 4);
			if (crossing.update(part.clientWidth, threshold)) {
				this.layoutService.setPartHidden(true, Parts.AUXILIARYBAR_PART);
			}
		});
		observer.observe(part);
		this.watcher.value = toDisposable(() => observer.disconnect());
	}
}
