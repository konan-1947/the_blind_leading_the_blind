/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ConfigurationTarget, IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { LEGACY_EXTENSION_ID } from '../../common/legacyTabs.js';
import { IAgentUiModule } from './agentUi.js';

/** The Agent page's terminal look (the extension kept it in its global state) */
const TERMINAL_KEY = 'aiCli.agentTerminal.settings';
/** The Claude chats' look, colours included */
export const CLAUDE_UI_APPEARANCE_KEY = 'aiCli.claudeUi.appearance';
const CLAUDE_UI_KEY = CLAUDE_UI_APPEARANCE_KEY;
/** The Introduce slides were shown */
export const INTRODUCE_SEEN_KEY = 'aiCli.introduce.seen';

/** The extension's keys, read while ours are not set: what the user chose there carries over */
const LEGACY_KEYS: Record<string, string> = {
	[TERMINAL_KEY]: 'ai-cli-diff-view.terminal.settings',
	[CLAUDE_UI_KEY]: 'ai-cli-diff-view.claudeUi.appearance',
	[INTRODUCE_SEEN_KEY]: 'ai-cli-diff-view.introduce.seen',
};

const MAX_FILE_LINES_CEILING = 200000;
const MAX_AUTO_OPEN_DIFFS_CEILING = 1000;

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as Obj : {};
}

function finite(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

/**
 * The Settings popover of the Agent page (the extension's `loadSettingsPayload` and `save*`):
 * the terminal and chat look live in storage as they did in the extension's global state, the
 * rest in the `aiCli.*` settings (and `window.customMenuBarAltFocus` for the Alt key).
 */
export class AgentPageSettings {

	constructor(
		private readonly ui: IAgentUiModule,
		private readonly storageService: IStorageService,
		private readonly configurationService: IConfigurationService,
	) { }

	/** A value in our storage, else the extension's */
	private stored(key: string): unknown {
		const raw = this.storageService.get(key, StorageScope.PROFILE);
		if (raw !== undefined) {
			try {
				return JSON.parse(raw);
			} catch {
				return undefined;
			}
		}
		try {
			const legacy = this.storageService.get(LEGACY_EXTENSION_ID, StorageScope.PROFILE);
			return legacy ? obj(JSON.parse(legacy))[LEGACY_KEYS[key]] : undefined;
		} catch {
			return undefined;
		}
	}

	private store(key: string, value: unknown): void {
		this.storageService.store(key, JSON.stringify(value), StorageScope.PROFILE, StorageTarget.USER);
	}

	introduceSeen(): boolean {
		return this.stored(INTRODUCE_SEEN_KEY) === true;
	}

	setIntroduceSeen(): void {
		this.store(INTRODUCE_SEEN_KEY, true);
	}

	private get<T>(key: string, fallback: T): T {
		const value = this.configurationService.getValue<T>(key);
		return value === undefined || value === null ? fallback : value;
	}

	private async update(key: string, value: unknown): Promise<void> {
		await this.configurationService.updateValue(key, value, ConfigurationTarget.USER);
	}

	// ---- terminal look (storage) ----

	private normalizePreset(v: unknown, fallback: string): string {
		const presets = ['vscode', 'custom', ...this.ui.TERMINAL_THEMES.map(t => t.id)];
		return typeof v === 'string' && presets.includes(v) ? v : fallback;
	}

	private normalizeCursorStyle(v: unknown, fallback: string): string {
		return typeof v === 'string' && ['block', 'underline', 'bar'].includes(v) ? v : fallback;
	}

	private normalizeColor(v: unknown, fallback: string): string {
		return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
	}

	private terminalSettings(incoming?: unknown): Obj {
		const d = this.ui.DEFAULT_SETTINGS as Obj;
		const dColors = obj(d.customColors);
		const base = incoming === undefined ? undefined : this.terminalSettings();
		const s = obj(incoming === undefined ? this.stored(TERMINAL_KEY) : incoming);
		const b = base ?? d;
		const bColors = obj(b.customColors);
		const colors = obj(s.customColors);
		return {
			fontFamily: typeof s.fontFamily === 'string' && s.fontFamily.trim() ? s.fontFamily : b.fontFamily,
			fontSize: finite(s.fontSize) && s.fontSize >= 6 && s.fontSize <= 32 ? s.fontSize : b.fontSize,
			themePreset: this.normalizePreset(s.themePreset, String(d.themePreset)),
			customColors: {
				background: this.normalizeColor(colors.background, String(bColors.background ?? dColors.background)),
				foreground: this.normalizeColor(colors.foreground, String(bColors.foreground ?? dColors.foreground)),
				cursor: this.normalizeColor(colors.cursor, String(bColors.cursor ?? dColors.cursor)),
			},
			cursorStyle: this.normalizeCursorStyle(s.cursorStyle, String(d.cursorStyle)),
			cursorBlink: typeof s.cursorBlink === 'boolean' ? s.cursorBlink : b.cursorBlink,
		};
	}

	// ---- Claude chat look (storage) ----

	private normalizeClaudeUi(v: unknown, base: Obj): Obj {
		const src = obj(v);
		const limits = this.ui.CLAUDE_UI_LIMITS;
		const num = (x: unknown, key: string, fallback: unknown, allowZero = false): unknown => {
			if (!finite(x)) {
				return fallback;
			}
			if (allowZero && x === 0) {
				return 0;
			}
			const { min = 0, max } = limits[key];
			return Math.round(Math.min(max, Math.max(min, x)));
		};
		const str = (x: unknown, fallback: unknown): unknown => (typeof x === 'string' ? x.trim() : fallback);
		// Before codeFontFamily existed, fontFamily set the editor font (code and commands)
		const legacy = !Object.prototype.hasOwnProperty.call(src, 'codeFontFamily') && typeof src.fontFamily === 'string';
		const baseColors = obj(base.customColors);
		const colors = obj(src.customColors);
		return {
			fontSize: num(src.fontSize, 'fontSize', base.fontSize),
			fontFamily: legacy ? base.fontFamily : str(src.fontFamily, base.fontFamily),
			codeFontFamily: legacy ? str(src.fontFamily, base.codeFontFamily) : str(src.codeFontFamily, base.codeFontFamily),
			themePreset: src.themePreset === undefined ? base.themePreset : this.normalizePreset(src.themePreset, String((this.ui.DEFAULT_SETTINGS as Obj).themePreset)),
			customColors: {
				background: this.normalizeColor(colors.background, String(baseColors.background)),
				foreground: this.normalizeColor(colors.foreground, String(baseColors.foreground)),
				accent: this.normalizeColor(colors.accent, String(baseColors.accent)),
			},
			lineHeight: num(src.lineHeight, 'lineHeight', base.lineHeight),
			rowGap: num(src.rowGap, 'rowGap', base.rowGap),
			columnMaxWidth: num(src.columnMaxWidth, 'columnMaxWidth', base.columnMaxWidth, true),
		};
	}

	claudeUiAppearance(): Obj {
		const d = this.ui.DEFAULT_CLAUDE_UI_APPEARANCE;
		return this.normalizeClaudeUi(this.stored(CLAUDE_UI_KEY), { ...d, customColors: { ...obj(d.customColors) } });
	}

	// ---- aiCli.* settings ----

	private list(values: unknown): string[] {
		if (!Array.isArray(values)) {
			return [];
		}
		const seen = new Set<string>();
		const out: string[] = [];
		for (const value of values) {
			if (typeof value !== 'string') {
				continue;
			}
			const entry = value.trim();
			if (entry && !seen.has(entry)) {
				seen.add(entry);
				out.push(entry);
			}
		}
		return out;
	}

	private sameList(a: readonly string[], b: readonly string[]): boolean {
		return a.length === b.length && a.every((entry, i) => entry === b[i]);
	}

	private burst(): Obj {
		const d = this.ui.DEFAULT_BURST_DETECTION_SETTINGS;
		const windowMs = this.get<number>(AiCliSetting.BurstDetectionWindowMs, d.burstDetectionWindowMs as number);
		const threshold = this.get<number>(AiCliSetting.BurstDetectionThreshold, d.burstDetectionThreshold as number);
		const holdMs = this.get<number>(AiCliSetting.BurstDetectionHoldMs, d.burstDetectionHoldMs as number);
		return {
			burstDetectionEnabled: this.get<boolean>(AiCliSetting.BurstDetectionEnabled, d.burstDetectionEnabled as boolean),
			burstDetectionWindowMs: finite(windowMs) ? Math.min(5000, Math.max(50, windowMs)) : d.burstDetectionWindowMs,
			burstDetectionThreshold: finite(threshold) ? Math.min(500, Math.max(2, threshold)) : d.burstDetectionThreshold,
			burstDetectionHoldMs: finite(holdMs) ? Math.min(10000, Math.max(500, holdMs)) : d.burstDetectionHoldMs,
		};
	}

	private fileLimits(): { maxFileLines: number; maxAutoOpenDiffs: number } {
		const d = this.ui.DEFAULT_FILE_LIMIT_SETTINGS;
		const lines = this.get<number>(AiCliSetting.MaxFileLines, d.maxFileLines as number);
		const autoOpen = this.get<number>(AiCliSetting.MaxAutoOpenDiffs, d.maxAutoOpenDiffs as number);
		return {
			maxFileLines: finite(lines) ? Math.min(MAX_FILE_LINES_CEILING, Math.max(0, Math.floor(lines))) : d.maxFileLines as number,
			maxAutoOpenDiffs: finite(autoOpen) ? Math.min(MAX_AUTO_OPEN_DIFFS_CEILING, Math.max(0, Math.floor(autoOpen))) : d.maxAutoOpenDiffs as number,
		};
	}

	agentModeStyle(): 'review' | 'watch' {
		return this.get<string>(AiCliSetting.AgentModeStyle, 'watch') === 'review' ? 'review' : 'watch';
	}

	private focus(): Obj {
		return {
			// The extension's "prevent Alt from focusing the menu bar" is core's setting turned around
			preventAltMenuFocus: this.get<boolean>('window.customMenuBarAltFocus', true) === false,
			revealInExplorer: this.get<boolean>(AiCliSetting.RevealInExplorer, false),
			agentModeStyle: this.agentModeStyle(),
		};
	}

	/** What the popover shows (the extension's `TerminalSettingsPayload`) */
	payload(): Obj {
		return {
			...this.terminalSettings(),
			includedPaths: this.list(this.get<string[]>(AiCliSetting.IncludedPaths, [])),
			...this.burst(),
			soundNotificationsEnabled: this.get<boolean>(AiCliSetting.SoundNotifications, true),
			...this.focus(),
			...this.fileLimits(),
			excludedPaths: this.list(this.get<string[]>(AiCliSetting.ExcludedPaths, [])),
			respectGitignore: this.get<boolean>(AiCliSetting.RespectGitignore, true),
			claudeUi: this.claudeUiAppearance(),
		};
	}

	/** Apply in the popover. Settings already at the value are not written (each write rescans baselines). */
	async save(raw: unknown): Promise<void> {
		const incoming = obj(raw);
		this.store(TERMINAL_KEY, this.terminalSettings(incoming));
		if (incoming.claudeUi) {
			this.store(CLAUDE_UI_KEY, this.normalizeClaudeUi(incoming.claudeUi, this.claudeUiAppearance()));
		}

		const writes: Promise<void>[] = [];
		const setList = (key: string, value: unknown) => {
			const next = this.list(value);
			if (!this.sameList(next, this.list(this.get<string[]>(key, [])))) {
				writes.push(this.update(key, next));
			}
		};
		const setValue = (key: string, value: unknown, current: unknown) => {
			if (value !== current) {
				writes.push(this.update(key, value));
			}
		};
		if (incoming.includedPaths !== undefined) {
			setList(AiCliSetting.IncludedPaths, incoming.includedPaths);
		}
		if (incoming.excludedPaths !== undefined) {
			setList(AiCliSetting.ExcludedPaths, incoming.excludedPaths);
		}
		if (typeof incoming.respectGitignore === 'boolean') {
			setValue(AiCliSetting.RespectGitignore, incoming.respectGitignore, this.get<boolean>(AiCliSetting.RespectGitignore, true));
		}

		const burst = this.burst();
		if (typeof incoming.burstDetectionEnabled === 'boolean') {
			setValue(AiCliSetting.BurstDetectionEnabled, incoming.burstDetectionEnabled, burst.burstDetectionEnabled);
		}
		const clampSet = (key: string, value: unknown, min: number, max: number, current: unknown) => {
			if (finite(value)) {
				setValue(key, Math.min(max, Math.max(min, value)), current);
			}
		};
		clampSet(AiCliSetting.BurstDetectionWindowMs, incoming.burstDetectionWindowMs, 50, 5000, burst.burstDetectionWindowMs);
		clampSet(AiCliSetting.BurstDetectionThreshold, incoming.burstDetectionThreshold, 2, 500, burst.burstDetectionThreshold);
		clampSet(AiCliSetting.BurstDetectionHoldMs, incoming.burstDetectionHoldMs, 500, 10000, burst.burstDetectionHoldMs);

		if (typeof incoming.soundNotificationsEnabled === 'boolean') {
			setValue(AiCliSetting.SoundNotifications, incoming.soundNotificationsEnabled, this.get<boolean>(AiCliSetting.SoundNotifications, true));
		}

		const focus = this.focus();
		if (typeof incoming.preventAltMenuFocus === 'boolean' && incoming.preventAltMenuFocus !== focus.preventAltMenuFocus) {
			writes.push(this.update('window.customMenuBarAltFocus', !incoming.preventAltMenuFocus));
		}
		if (typeof incoming.revealInExplorer === 'boolean') {
			setValue(AiCliSetting.RevealInExplorer, incoming.revealInExplorer, focus.revealInExplorer);
		}
		if (incoming.agentModeStyle === 'review' || incoming.agentModeStyle === 'watch') {
			setValue(AiCliSetting.AgentModeStyle, incoming.agentModeStyle, focus.agentModeStyle);
		}

		const limits = this.fileLimits();
		const floorSet = (key: string, value: unknown, max: number, current: number) => {
			if (finite(value)) {
				setValue(key, Math.min(max, Math.max(0, Math.floor(value))), current);
			}
		};
		floorSet(AiCliSetting.MaxFileLines, incoming.maxFileLines, MAX_FILE_LINES_CEILING, limits.maxFileLines);
		floorSet(AiCliSetting.MaxAutoOpenDiffs, incoming.maxAutoOpenDiffs, MAX_AUTO_OPEN_DIFFS_CEILING, limits.maxAutoOpenDiffs);

		await Promise.all(writes);
	}
}
