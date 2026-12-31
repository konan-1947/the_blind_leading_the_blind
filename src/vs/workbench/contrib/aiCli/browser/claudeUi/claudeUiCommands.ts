/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { isEqual } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { getCodeEditor } from '../../../../../editor/browser/editorBrowser.js';
import { IClipboardService } from '../../../../../platform/clipboard/common/clipboardService.js';
import { CommandsRegistry, ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IFileDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { TextEditorSelectionRevealType } from '../../../../../platform/editor/common/editor.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { INotificationService, Severity } from '../../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { DEFAULT_EDITOR_ASSOCIATION } from '../../../../common/editor.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IPreferencesService } from '../../../../services/preferences/common/preferences.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { ITerminalService } from '../../../terminal/browser/terminal.js';
import './chatVisibility.js';

/**
 * The window side of the Claude chat backend (which runs in the AI CLI host): each
 * `_aiCli.ui.<name>` command does one thing the backend asks of the window. Paths are absolute
 * file system paths; lines and columns are 0-based.
 */

interface IClaudeUiSelection {
	readonly startLine: number;
	readonly startColumn: number;
	readonly endLine: number;
	readonly endColumn: number;
}

interface IClaudeUiTerminalOptions {
	readonly name?: string;
	readonly cwd?: string;
	readonly env?: Record<string, string>;
	readonly text?: string;
}

interface IClaudeUiOpenDialogOptions {
	readonly title?: string;
	readonly defaultPath?: string;
	readonly canSelectFiles?: boolean;
	readonly canSelectFolders?: boolean;
	readonly canSelectMany?: boolean;
	readonly openLabel?: string;
}

interface IClaudeUiSaveDialogOptions {
	readonly title?: string;
	readonly defaultPath?: string;
	readonly filters?: Record<string, string[]>;
	readonly saveLabel?: string;
}

function register(name: string, handler: (accessor: ServicesAccessor, ...args: never[]) => unknown): void {
	CommandsRegistry.registerCommand(`_aiCli.ui.${name}`, handler);
}

register('showMessage', (accessor, severity: 'info' | 'warning' | 'error', message: string, items: string[] = []) => {
	const notificationService = accessor.get(INotificationService);
	const level = severity === 'error' ? Severity.Error : severity === 'warning' ? Severity.Warning : Severity.Info;
	if (!items.length) {
		notificationService.notify({ severity: level, message });
		return undefined;
	}
	return new Promise<string | undefined>(resolve => {
		const handle = notificationService.prompt(level, message, items.map(label => ({ label, run: () => resolve(label) })));
		const store = new DisposableStore();
		store.add(handle.onDidClose(() => {
			store.dispose();
			resolve(undefined);
		}));
	});
});

register('runInTerminal', async (accessor, options: IClaudeUiTerminalOptions) => {
	const terminalService = accessor.get(ITerminalService);
	const terminal = await terminalService.createTerminal({ config: { name: options.name, cwd: options.cwd, env: options.env } });
	terminalService.setActiveInstance(terminal);
	await terminalService.revealActiveTerminal();
	if (options.text) {
		await terminal.sendText(options.text, true);
	}
});

register('revealInExplorer', (accessor, path: string) => {
	return accessor.get(ICommandService).executeCommand('revealInExplorer', URI.file(path));
});

register('openFile', async (accessor, path: string, selection?: IClaudeUiSelection) => {
	await accessor.get(IEditorService).openEditor({
		resource: URI.file(path),
		options: selection ? {
			selection: {
				startLineNumber: selection.startLine + 1,
				startColumn: selection.startColumn + 1,
				endLineNumber: selection.endLine + 1,
				endColumn: selection.endColumn + 1,
			},
			selectionRevealType: TextEditorSelectionRevealType.CenterIfOutsideViewport,
		} : undefined,
	});
});

/** The active editor's non-empty selection in a file (1-based lines, 0-based columns), or undefined. */
register('currentSelection', accessor => {
	const editor = getCodeEditor(accessor.get(IEditorService).activeTextEditorControl);
	const model = editor?.getModel();
	const selection = editor?.getSelection();
	if (!model || !selection || selection.isEmpty() || model.uri.scheme !== 'file') {
		return undefined;
	}
	return {
		filePath: model.uri.fsPath,
		startLine: selection.startLineNumber,
		endLine: selection.endLineNumber,
		startColumn: selection.startColumn - 1,
		endColumn: selection.endColumn - 1,
		selectedText: model.getValueInRange(selection),
	};
});

register('openDiff', async (accessor, left: string, right: string, title: string) => {
	await accessor.get(IEditorService).openEditor({
		original: { resource: URI.file(left) },
		modified: { resource: URI.file(right) },
		label: title,
	});
});

register('openUntitled', async (accessor, content: string, languageId: string) => {
	await accessor.get(IEditorService).openEditor({ resource: undefined, contents: content, languageId, options: { pinned: true } });
});

/**
 * Opens `path` and resolves with its text once the user saves it, or undefined once its editor
 * closes unsaved (the backend then reads the file).
 */
register('editFile', async (accessor, path: string) => {
	const editorService = accessor.get(IEditorService);
	const textFileService = accessor.get(ITextFileService);
	const resource = URI.file(path);
	// As text: a preview has nothing to save
	await editorService.openEditor({ resource, options: { pinned: true, override: DEFAULT_EDITOR_ASSOCIATION.id } });
	return new Promise<string | undefined>(resolve => {
		const store = new DisposableStore();
		const done = (value: string | undefined) => {
			store.dispose();
			resolve(value);
		};
		store.add(textFileService.files.onDidSave(event => {
			if (isEqual(event.model.resource, resource)) {
				done(event.model.textEditorModel?.getValue());
			}
		}));
		store.add(editorService.onDidCloseEditor(event => {
			if (isEqual(event.editor.resource, resource) && !editorService.isOpened({ resource, typeId: event.editor.typeId, editorId: event.editor.editorId })) {
				done(undefined);
			}
		}));
	});
});

register('openExternal', async (accessor, url: string) => {
	await accessor.get(IOpenerService).open(URI.parse(url), { openExternal: true });
});

register('showOpenDialog', async (accessor, options: IClaudeUiOpenDialogOptions = {}) => {
	const picked = await accessor.get(IFileDialogService).showOpenDialog({
		title: options.title,
		defaultUri: options.defaultPath ? URI.file(options.defaultPath) : undefined,
		canSelectFiles: options.canSelectFiles ?? true,
		canSelectFolders: options.canSelectFolders ?? false,
		canSelectMany: options.canSelectMany ?? false,
		openLabel: options.openLabel,
	});
	return picked?.map(uri => uri.fsPath);
});

register('showSaveDialog', async (accessor, options: IClaudeUiSaveDialogOptions = {}) => {
	const picked = await accessor.get(IFileDialogService).showSaveDialog({
		title: options.title,
		defaultUri: options.defaultPath ? URI.file(options.defaultPath) : undefined,
		filters: Object.entries(options.filters ?? {}).map(([name, extensions]) => ({ name, extensions })),
		saveLabel: options.saveLabel,
	});
	return picked?.fsPath;
});

register('showInputBox', (accessor, options: { prompt?: string; value?: string; placeHolder?: string; password?: boolean } = {}) => {
	return accessor.get(IQuickInputService).input(options);
});

register('showQuickPick', async (accessor, items: string[], options: { placeHolder?: string; title?: string } = {}) => {
	const picked = await accessor.get(IQuickInputService).pick(items.map(label => ({ label })), options);
	return picked?.label;
});

register('markdownPreview', (accessor, path: string) => {
	return accessor.get(ICommandService).executeCommand('markdown.showPreview', URI.file(path));
});

register('openSettings', async (accessor, query: string) => {
	await accessor.get(IPreferencesService).openSettings({ query });
});

register('writeClipboard', (accessor, text: string) => {
	return accessor.get(IClipboardService).writeText(text);
});
