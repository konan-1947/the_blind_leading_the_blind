/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IStorageService, StorageScope } from '../../../../../platform/storage/common/storage.js';
import { asWebviewUri, webviewGenericCspSource } from '../../../webview/common/webview.js';
import { WebviewIconPath, WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { IClaudeUiAppearance, ITerminalThemeDefinition, TERMINAL_THEMES } from '../../common/agentSettingsData.js';
import { AgentSettings, CLAUDE_UI_APPEARANCE_KEY } from '../agentArea/agentSettings.js';

/**
 * The page of a Claude UI or OMP editor: the chat app (media/claude-ui, built from ai-cli-ui/) in an
 * iframe, hosted by `frame/claudeFrame.js` (the CP13 Agent page's), so the editor looks like the
 * page's tab did. The page relays the app's messages to the window and back:
 * - up: `{ type: 'frame', message }` (the app's message), `{ type: 'focus', focused }` (the app
 *   took or lost the keyboard), `{ type: 'resize', cols, rows }` (OMP: its size in omp's cells);
 * - down: `{ type: 'post', payload }` (into the app), `{ type: 'appearance', appearance }`.
 */

/** Which app page an editor shows */
export type ChatEditorPage = 'chat' | 'omp';

export interface IChatEditorBootstrap {
	readonly id: string;
	readonly page: ChatEditorPage;
	/** Claude: the conversation to open (a copy of it with `fork`) */
	readonly resume?: string;
	/** Claude: its title, so that the page need not look for it in the history */
	readonly resumeTitle?: string;
	readonly fork?: boolean;
	/** Claude: first message to send */
	readonly prompt?: string;
}

/** What `ClaudeFrame.setAppearance` applies (frame/claudeFrame.js); colours null: the VS Code theme */
export interface IChatAppearance {
	readonly zoom: number;
	readonly fontFamily: string;
	readonly codeFontFamily: string;
	readonly lineHeight: number;
	readonly rowGap: number;
	readonly columnMaxWidth: number;
	readonly colors: {
		readonly kind: 'dark' | 'light';
		readonly background: string;
		readonly foreground: string;
		readonly accent: string;
		readonly green?: string;
		readonly red?: string;
		readonly yellow?: string;
		readonly blue?: string;
		readonly purple?: string;
		readonly orange?: string;
	} | null;
}

/** Messages the page sends */
export type ChatEditorUp =
	| { readonly type: 'frame'; readonly message: unknown }
	| { readonly type: 'focus'; readonly focused: boolean }
	| { readonly type: 'resize'; readonly cols: number; readonly rows: number };

const CLAUDE_UI_MEDIA = 'vs/workbench/contrib/aiCli/browser/media/claude-ui';
const ICONS = 'vs/workbench/contrib/aiCli/browser/claudeUi/media';

export function chatEditorMediaRoots(): URI[] {
	return [FileAccess.asFileUri(CLAUDE_UI_MEDIA)];
}

/** The tab icon of a Claude UI (`chat`) or OMP editor */
export function chatEditorIcon(page: ChatEditorPage): WebviewIconPath {
	const icon = FileAccess.asFileUri(`${ICONS}/${page === 'omp' ? 'omp' : 'claude'}.svg`);
	return { light: icon, dark: icon };
}

/** The editor's state as it saved it (JSON in `webview.state`); undefined when it has none or it is damaged */
export function readWebviewState(input: WebviewInput): Record<string, unknown> | undefined {
	try {
		const raw = input.webview.state ? JSON.parse(input.webview.state) : undefined;
		return raw && typeof raw === 'object' && !Array.isArray(raw) && typeof raw.id === 'string' && raw.id ? raw : undefined;
	} catch {
		return undefined;
	}
}

export function chatEditorUp(message: unknown): ChatEditorUp | undefined {
	if (!message || typeof message !== 'object') {
		return undefined;
	}
	const msg = message as { type?: unknown; message?: unknown; focused?: unknown; cols?: unknown; rows?: unknown };
	switch (msg.type) {
		case 'frame': return { type: 'frame', message: msg.message };
		case 'focus': return { type: 'focus', focused: !!msg.focused };
		case 'resize':
			return typeof msg.cols === 'number' && typeof msg.rows === 'number' ? { type: 'resize', cols: msg.cols, rows: msg.rows } : undefined;
	}
	return undefined;
}

/** `</script` in inlined JSON would end the element */
function json(value: unknown): string {
	return JSON.stringify(value ?? null).replace(/</g, '\\u003c');
}

export function chatEditorHtml(bootstrap: IChatEditorBootstrap, appearance: IChatAppearance | undefined): string {
	const nonce = generateUuid();
	const resource = (uri: URI) => asWebviewUri(uri).toString(true);
	const claudeUi = FileAccess.asFileUri(CLAUDE_UI_MEDIA);
	const config = { js: resource(joinPath(claudeUi, 'main.js')), css: resource(joinPath(claudeUi, 'style.css')), nonce };
	const libs = { mermaid: resource(joinPath(claudeUi, 'vendor', 'mermaid', 'dist', 'mermaid.min.js')) };
	const script = (name: string) => `<script nonce="${nonce}" src="${resource(joinPath(claudeUi, 'frame', name))}"></script>`;
	const csp = [
		`default-src 'none'`,
		`style-src ${webviewGenericCspSource} 'unsafe-inline'`,
		`script-src 'nonce-${nonce}' ${webviewGenericCspSource} 'unsafe-eval'`,
		`font-src ${webviewGenericCspSource} data:`,
		`img-src ${webviewGenericCspSource} data: blob:`,
		// claudeFrame.js fetches the bundle once and inlines it into the iframe
		`connect-src ${webviewGenericCspSource}`,
		`worker-src blob:`,
		`child-src blob:`,
	].join('; ');
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
	html, body { height: 100%; margin: 0; padding: 0; overflow: hidden; background: var(--vscode-sideBar-background); }
	.claude-frame-host { position: absolute; inset: 0; }
	.claude-frame { display: block; width: 100%; height: 100%; border: 0; background: transparent; }
	.claude-frame-notice {
		position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
		padding: 16px; text-align: center; color: var(--vscode-descriptionForeground);
		background: var(--vscode-sideBar-background); font-family: var(--vscode-font-family);
	}
</style>
<script nonce="${nonce}">
	window.__AI_CLI_CLAUDE_UI__ = ${json(config)};
	window.__AI_CLI_PREVIEW_LIBS__ = ${json(libs)};
	window.__AI_CLI_CHAT_EDITOR__ = ${json({ ...bootstrap, appearance: appearance ?? null })};
</script>
${script('claudeFrame.js')}
${script('libs.js')}
${script('mermaid.js')}
</head>
<body>
<script nonce="${nonce}">
(function () {
	const vscode = acquireVsCodeApi();
	const boot = window.__AI_CLI_CHAT_EDITOR__;
	const omp = boot.page === 'omp';
	if (boot.appearance) {
		window.ClaudeFrame.setAppearance(boot.appearance);
	}
	const frame = window.ClaudeFrame.create({
		id: boot.id,
		page: boot.page,
		title: omp ? 'OMP (experimental)' : 'Claude UI',
		resume: boot.resume,
		resumeTitle: boot.resumeTitle,
		fork: boot.fork,
		prompt: boot.prompt,
		onMessage: message => vscode.postMessage({ type: 'frame', message }),
		onFocusChange: focused => vscode.postMessage({ type: 'focus', focused }),
	});
	document.body.appendChild(frame.el);
	// OMP has no cell grid; omp still wants a size (wrapping of its ANSI output)
	let size = '';
	function reportSize() {
		if (!omp || !window.innerWidth) {
			return;
		}
		const cols = Math.max(20, Math.floor(window.innerWidth / 8));
		const rows = Math.max(5, Math.floor(window.innerHeight / 17));
		if (cols + 'x' + rows === size) {
			return;
		}
		size = cols + 'x' + rows;
		vscode.postMessage({ type: 'resize', cols, rows });
	}
	window.addEventListener('resize', reportSize);
	// The editor got the focus: the app takes it
	window.addEventListener('focus', () => frame.focus());
	window.addEventListener('message', e => {
		const data = e.data;
		if (!data || typeof data !== 'object') {
			return;
		}
		if (data.__claudeUi !== undefined) {
			if (frame.owns(e.source)) {
				frame.receive(data.message);
				if (omp && data.message && data.message.type === 'hello') {
					size = '';
					reportSize();
				}
			}
			return;
		}
		if (data.type === 'post') {
			frame.post(data.payload);
		} else if (data.type === 'appearance') {
			window.ClaudeFrame.setAppearance(data.appearance);
		} else if (data.type === 'visible') {
			frame.setVisible(data.visible);
		}
	});
})();
</script>
</body>
</html>`;
}

type Obj = Record<string, unknown>;

/** A colour preset, as much of it as the chats use */
type IChatTheme = Pick<ITerminalThemeDefinition, 'id' | 'group'> & { readonly colors?: Partial<ITerminalThemeDefinition['colors']> };

/** The stored Claude UI look; any of it may be missing or wrong */
type IStoredChatAppearance = { readonly [K in keyof IClaudeUiAppearance]?: unknown };

function isLightColor(hex: unknown): boolean {
	const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(typeof hex === 'string' ? hex : '');
	if (!m) {
		return false;
	}
	const [r, g, b] = [m[1], m[2], m[3]].map(h => parseInt(h, 16));
	return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

const text = (value: unknown): string => typeof value === 'string' ? value : '';
const number = (value: unknown, fallback: number): number => typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** The page's `resolveClaudeAppearance`: the stored Claude UI look as `ClaudeFrame.setAppearance` takes it */
export function resolveChatAppearance(appearance: IStoredChatAppearance, themes: readonly IChatTheme[] = TERMINAL_THEMES): IChatAppearance {
	let colors: IChatAppearance['colors'] = null;
	const preset = themes.find(theme => theme.id === appearance.themePreset);
	if (preset?.colors) {
		const c = preset.colors;
		colors = {
			kind: preset.group === 'light' ? 'light' : 'dark',
			background: text(c.background),
			foreground: text(c.foreground),
			accent: text(c.brightBlue || c.blue),
			green: text(c.green), red: text(c.red), yellow: text(c.yellow),
			blue: text(c.blue), purple: text(c.magenta), orange: text(c.brightYellow),
		};
	} else if (appearance.themePreset === 'custom') {
		const c = (appearance.customColors ?? {}) as Obj;
		colors = { kind: isLightColor(c.background) ? 'light' : 'dark', background: text(c.background), foreground: text(c.foreground), accent: text(c.accent) };
	}
	return {
		zoom: number(appearance.fontSize, 14) / 14,
		fontFamily: text(appearance.fontFamily),
		codeFontFamily: text(appearance.codeFontFamily),
		lineHeight: number(appearance.lineHeight, 22),
		rowGap: number(appearance.rowGap, 14),
		columnMaxWidth: number(appearance.columnMaxWidth, 840),
		colors,
	};
}

/**
 * The Claude UI look (Settings → Claude UI appearance, kept in profile storage), for the Claude UI
 * and OMP editors; it changes live.
 */
export class AiCliChatAppearance extends Disposable {

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
		super();
		const store = this._register(new DisposableStore());
		this._register(this.storageService.onDidChangeValue(StorageScope.PROFILE, CLAUDE_UI_APPEARANCE_KEY, store)(() => this._onDidChange.fire()));
	}

	async current(): Promise<IChatAppearance | undefined> {
		return resolveChatAppearance(new AgentSettings(this.storageService, this.configurationService).claudeUiAppearance());
	}
}
