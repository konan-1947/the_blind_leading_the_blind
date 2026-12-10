/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AppResourcePath, FileAccess } from '../../../../../base/common/network.js';
import * as paths from '../../../../../base/common/path.js';
import { OperatingSystem, OS } from '../../../../../base/common/platform.js';
import { isEqual, joinPath, relativePath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { asWebviewUri, webviewGenericCspSource } from '../../../webview/common/webview.js';

/**
 * The old AI CLI Diff View extension's webview HTML code (Agent page, pending tree, sessions list,
 * hunk calculator), kept verbatim in ai-cli-ui/agent/ and built into media/agent/agentUi.js
 * (`npm run compile-ai-cli-ui`). Core imports that module at runtime and gives it, through
 * `configure()`, what it used to get from the `vscode` API and Node's `path`.
 */

const AGENT_MEDIA: AppResourcePath = 'vs/workbench/contrib/aiCli/browser/media/agent';

/** Root of the agent media folder: what the extension's code calls `extensionUri`. */
export function agentMediaRoot(): URI {
	return FileAccess.asFileUri(AGENT_MEDIA);
}

/**
 * `vscode.Uri.joinPath` for the extension's code. Below the extension root the files moved:
 * `node_modules/<lib>/...` is copied to `vendor/<lib>/...`, and `dist/claude-ui` is core's
 * Claude chat UI bundle next to the agent folder.
 */
export function agentJoinPath(root: URI, base: URI, segments: readonly string[]): URI {
	if (isEqual(base, root)) {
		if (segments[0] === 'node_modules') {
			return joinPath(root, 'vendor', ...segments.slice(1));
		}
		if (segments[0] === 'dist' && segments[1] === 'claude-ui') {
			return joinPath(root, '..', 'claude-ui', ...segments.slice(2));
		}
	}
	return joinPath(base, ...segments);
}

/** `vscode.Webview` as the extension's HTML code uses it. */
export interface IAgentUiWebview {
	asWebviewUri(uri: URI): URI;
	readonly cspSource: string;
}

export const agentUiWebview: IAgentUiWebview = {
	asWebviewUri: uri => asWebviewUri(uri),
	cspSource: webviewGenericCspSource,
};

/** The extension's hunk (ai-cli-ui/agent/src/diff/hunkCalculator.ts), what diff.monaco.js reads. */
export interface IAgentUiHunk {
	readonly id: string;
	readonly groupId: string;
	readonly modifiedStart: number;
	readonly originalStart: number;
	readonly removedLines: readonly { readonly text: string; readonly originalLineIndex: number }[];
	readonly addedLines: readonly { readonly text: string; readonly modifiedLineIndex: number }[];
}

export interface IAgentUiPendingFile {
	readonly filePath: string;
	readonly additions: number;
	readonly deletions: number;
	readonly hunks: number;
}

/** What agentUi.js exports (see ai-cli-ui/agent/index.ts). */
export interface IAgentUiModule {
	configure(host: IAgentUiHost): void;
	buildTerminalHtml(args: { webview: IAgentUiWebview; extensionUri: URI }): string;
	renderPendingTree(metadata: readonly IAgentUiPendingFile[], activeFilePath: string | undefined, iconBase: string): string;
	renderPendingTreeGrouped(groups: readonly { key: string; label: string; files: readonly IAgentUiPendingFile[] }[], activeFilePath: string | undefined, iconBase: string): string;
	renderSessionList(rows: readonly unknown[], opts: { labels?: Map<string, string>; watch: boolean; currentTabId?: string; iconBase: string }): string;
	calculateHunks(original: string, current: string): IAgentUiHunk[];
	/** The per-file diff editor's page (the extension's `DiffEditorProvider.buildHtml`). */
	buildDiffEditorHtml(args: { webview: IAgentUiWebview; extensionUri: URI }): string;
	/** Monaco language id of a file in the diff editor, from its extension. */
	detectLanguageId(filePath: string): string;
	fileIconName(filePath: string): string;
	isSameFile(a: string, b: string | undefined): boolean;
	findInstallableForPrimary(primary: string): { id: string; displayName: string; primary: string; files: { url: string; filename: string; regName: string }[] } | undefined;
	readonly PENDING_TREE_CSS: string;
	readonly SESSION_LIST_CSS: string;
	readonly SESSION_LIST_CLIENT: string;
	readonly SCROLLBAR_CSS: string;
	readonly TERMINAL_THEMES: readonly { id: string; label: string; group: 'dark' | 'light' }[];
	readonly DEFAULT_SETTINGS: Record<string, unknown>;
	readonly DEFAULT_BURST_DETECTION_SETTINGS: Record<string, unknown>;
	readonly DEFAULT_SOUND_NOTIFICATION_SETTINGS: Record<string, unknown>;
	readonly DEFAULT_FOCUS_SETTINGS: { preventAltMenuFocus: boolean; revealInExplorer: boolean; agentModeStyle: 'review' | 'watch' };
	readonly DEFAULT_FILE_LIMIT_SETTINGS: Record<string, unknown>;
	readonly DEFAULT_EXCLUSION_SETTINGS: Record<string, unknown>;
	readonly DEFAULT_CLAUDE_UI_APPEARANCE: Record<string, unknown>;
	readonly CLAUDE_UI_LIMITS: Record<string, { min?: number; max: number }>;
}

/** See ai-cli-ui/agent/shims/host.ts. */
export interface IAgentUiHost {
	joinPath(base: URI, ...segments: string[]): URI;
	file(fsPath: string): URI;
	getWorkspaceFolder(uri: URI): { uri: URI; name: string } | undefined;
	asRelativePath(pathOrUri: string | URI, includeWorkspaceFolder?: boolean): string;
	getConfiguration?(key: string): unknown;
	readonly platform: string;
	path: {
		sep: string;
		basename(p: string, ext?: string): string;
		extname(p: string): string;
		relative(from: string, to: string): string;
		join(...paths: string[]): string;
		dirname(p: string): string;
	};
}

/** Settings for the extension's code (`vscode.workspace.getConfiguration`), once a caller gave them. */
let uiConfiguration: IConfigurationService | undefined;

export function createAgentUiHost(workspace: IWorkspaceContextService): IAgentUiHost {
	const root = agentMediaRoot();
	const getWorkspaceFolder = (uri: URI) => {
		const folder = workspace.getWorkspaceFolder(uri);
		return folder ? { uri: folder.uri, name: folder.name } : undefined;
	};
	return {
		joinPath: (base, ...segments) => agentJoinPath(root, base, segments),
		file: fsPath => URI.file(fsPath),
		getWorkspaceFolder,
		// Same result as vscode.workspace.asRelativePath: the path inside its workspace folder
		// ('/' separators), prefixed by the folder name when asked and there are several folders.
		asRelativePath: (pathOrUri, includeWorkspaceFolder) => {
			const uri = typeof pathOrUri === 'string' ? URI.file(pathOrUri) : pathOrUri;
			const folder = workspace.getWorkspaceFolder(uri);
			if (!folder) {
				return typeof pathOrUri === 'string' ? pathOrUri : uri.fsPath;
			}
			const rel = relativePath(folder.uri, uri) || '';
			const multi = workspace.getWorkspace().folders.length > 1;
			return (includeWorkspaceFolder ?? true) && multi ? `${folder.name}/${rel}` : rel;
		},
		getConfiguration: key => uiConfiguration?.getValue(key),
		platform: OS === OperatingSystem.Windows ? 'win32' : OS === OperatingSystem.Macintosh ? 'darwin' : 'linux',
		path: {
			sep: paths.sep,
			basename: paths.basename,
			extname: paths.extname,
			relative: paths.relative,
			join: paths.join,
			dirname: paths.dirname,
		},
	};
}

let loading: Promise<IAgentUiModule> | undefined;

/** Imports agentUi.js once and configures it; `configuration` gives it the settings (the diff editor reads `editor.*`). */
export function loadAgentUi(workspace: IWorkspaceContextService, configuration?: IConfigurationService): Promise<IAgentUiModule> {
	uiConfiguration ??= configuration;
	if (!loading) {
		const url = FileAccess.asBrowserUri(`${AGENT_MEDIA}/agentUi.js` satisfies AppResourcePath).toString(true);
		loading = (import(/* webpackIgnore: true */ /* @vite-ignore */ url) as Promise<IAgentUiModule>).then(module => {
			module.configure(createAgentUiHost(workspace));
			return module;
		}, err => {
			loading = undefined;
			throw err;
		});
	}
	return loading;
}
