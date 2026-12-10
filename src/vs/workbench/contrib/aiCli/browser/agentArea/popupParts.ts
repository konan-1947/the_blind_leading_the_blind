/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { getIconClasses } from '../../../../../editor/common/services/getIconClasses.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { localize } from '../../../../../nls.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { FileKind } from '../../../../../platform/files/common/files.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';

/** Builders of the popups' DOM (no HTML strings: the workbench only takes trusted HTML) */

const SVG_NS = 'http://www.w3.org/2000/svg';

export function svg(tag: string, attributes: Record<string, string | number>, ...children: SVGElement[]): SVGElement {
	const element = document.createElementNS(SVG_NS, tag);
	for (const [name, value] of Object.entries(attributes)) {
		element.setAttribute(name, String(value));
	}
	element.append(...children);
	return element;
}

/** The extension's 10px chevron (points right; turned by CSS when open) */
export function chevron(): SVGElement {
	return svg('svg', { class: 'ss-chevron', width: 10, height: 10, viewBox: '0 0 10 10', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
		svg('path', { d: 'M3.5 2l3 3-3 3' }));
}

/** The × of a popup header */
export function closeButton(onClose: () => void, label = localize('aiCli.popup.close', "Close")): HTMLButtonElement {
	const button = dom.$<HTMLButtonElement>('button.aicli-popup-close', { type: 'button', title: label, 'aria-label': label });
	button.append(svg('svg', { viewBox: '0 0 24 24', width: 14, height: 14, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
		svg('line', { x1: 18, y1: 6, x2: 6, y2: 18 }),
		svg('line', { x1: 6, y1: 6, x2: 18, y2: 18 })));
	button.addEventListener('click', onClose);
	return button;
}

/** A file's icon from the file icon theme (the popup root has `show-file-icons`) */
export function fileIcon(modelService: IModelService, languageService: ILanguageService, file: URI): HTMLElement {
	const icon = dom.$('span.aicli-file-icon');
	icon.classList.add(...getIconClasses(modelService, languageService, file, FileKind.FILE));
	return icon;
}

export function codicon(icon: ThemeIcon = Codicon.terminal): HTMLElement {
	return dom.$(`span${ThemeIcon.asCSSSelector(icon)}`);
}

/**
 * A pending file clicked in a popup: its editor, with the AI's changes drawn in it (and selected in
 * the Explorer when `aiCli.revealInExplorer` is on).
 */
export async function openPendingFile(file: URI, diffEditorService: IAiCliDiffEditorService, editorService: IEditorService, configurationService: IConfigurationService, commandService: ICommandService): Promise<void> {
	if (!await diffEditorService.openDiff(file)) {
		await editorService.openEditor({ resource: file, options: { pinned: true } });
	}
	if (configurationService.getValue<boolean>(AiCliSetting.RevealInExplorer)) {
		await commandService.executeCommand('revealInExplorer', file);
	}
}

/** Watch (the default) or Review */
export function isWatch(configurationService: IConfigurationService): boolean {
	return configurationService.getValue<string>(AiCliSetting.AgentModeStyle) !== 'review';
}
