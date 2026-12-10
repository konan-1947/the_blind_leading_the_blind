/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createDecorator } from '../../../../instantiation/common/instantiation.js';
import { IClaudeUiHost } from './claudeUiHost.js';

export const IDialogService = createDecorator<IDialogService>('claudeUi.dialogService');

export interface IClaudeUiOpenDialogOptions {
	readonly title?: string;
	readonly defaultPath?: string;
	readonly canSelectFiles?: boolean;
	readonly canSelectFolders?: boolean;
	readonly canSelectMany?: boolean;
	readonly openLabel?: string;
}

export interface IClaudeUiSaveDialogOptions {
	readonly title?: string;
	readonly defaultPath?: string;
	readonly filters?: Record<string, string[]>;
}

/** Dialogs of the window (core quick input and file dialogs), shown through the renderer. */
export interface IDialogService {
	readonly _serviceBrand: undefined;
	showInputBox(options?: { prompt?: string; value?: string; placeHolder?: string; password?: boolean }): Promise<string | undefined>;
	showQuickPick(items: string[], options?: { placeHolder?: string; title?: string }): Promise<string | undefined>;
	/** Paths picked, undefined when cancelled. */
	showOpenDialog(options?: IClaudeUiOpenDialogOptions): Promise<string[] | undefined>;
	/** Path picked, undefined when cancelled. */
	showSaveDialog(options?: IClaudeUiSaveDialogOptions): Promise<string | undefined>;
}

export class DialogService implements IDialogService {
	declare readonly _serviceBrand: undefined;

	constructor(@IClaudeUiHost private readonly host: IClaudeUiHost) { }

	showInputBox(options?: { prompt?: string; value?: string; placeHolder?: string; password?: boolean }): Promise<string | undefined> {
		return this.host.ui('showInputBox', options ?? {});
	}

	showQuickPick(items: string[], options?: { placeHolder?: string; title?: string }): Promise<string | undefined> {
		return this.host.ui('showQuickPick', items, options ?? {});
	}

	showOpenDialog(options?: IClaudeUiOpenDialogOptions): Promise<string[] | undefined> {
		return this.host.ui('showOpenDialog', options ?? {});
	}

	showSaveDialog(options?: IClaudeUiSaveDialogOptions): Promise<string | undefined> {
		return this.host.ui('showSaveDialog', options ?? {});
	}
}
