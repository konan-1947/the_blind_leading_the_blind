/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ConfigurationTarget, IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import {
	CLAUDE_UI_LIMITS, ClaudeUiLimitKey, DEFAULT_BURST_DETECTION_SETTINGS, DEFAULT_CLAUDE_UI_APPEARANCE, DEFAULT_FILE_LIMIT_SETTINGS, DEFAULT_SETTINGS,
	IClaudeUiAppearance, ITerminalLookSettings, MAX_AUTO_OPEN_DIFFS_CEILING, MAX_FILE_LINES_CEILING, TERMINAL_THEMES, TerminalCursorStyle,
} from '../../common/agentSettingsData.js';
import { LEGACY_EXTENSION_ID } from '../../common/legacyTabs.js';

/** The terminal look (the extension kept it in its global state) */
export const TERMINAL_SETTINGS_KEY = 'aiCli.agentTerminal.settings';
/** The Claude chats' look, colours included */
export const CLAUDE_UI_APPEARANCE_KEY = 'aiCli.claudeUi.appearance';
/** The Introduce slides were shown */
export const INTRODUCE_SEEN_KEY = 'aiCli.introduce.seen';

/** The extension's keys, read while ours are not set: what the user chose there carries over */
const LEGACY_KEYS: Record<string, string> = {
	[TERMINAL_SETTINGS_KEY]: 'ai-cli-diff-view.terminal.settings',
	[CLAUDE_UI_APPEARANCE_KEY]: 'ai-cli-diff-view.claudeUi.appearance',
	[INTRODUCE_SEEN_KEY]: 'ai-cli-diff-view.introduce.seen',
};

/** The native terminals' settings the terminal look writes */
export const enum TerminalLookSetting {
	FontFamily = 'terminal.integrated.fontFamily',
	FontSize = 'terminal.integrated.fontSize',
	CursorStyle = 'terminal.integrated.cursorStyle',
	CursorBlinking = 'terminal.integrated.cursorBlinking',
}

const ALT_FOCUS_SETTING = 'window.customMenuBarAltFocus';

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as Obj : {};
}

function finite(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

/** What the Settings popup shows and sends back (the extension's `TerminalSettingsPayload`) */
export interface IAgentSettingsPayload extends ITerminalLookSettings {
	readonly includedPaths: readonly string[];
	readonly excludedPaths: readonly string[];
	readonly respectGitignore: boolean;
	readonly burstDetectionEnabled: boolean;
	readonly burstDetectionWindowMs: number;
	readonly burstDetectionThreshold: number;
	readonly burstDetectionHoldMs: number;
	readonly soundNotificationsEnabled: boolean;
	/** The extension's "prevent Alt from focusing the menu bar": core's `window.customMenuBarAltFocus` turned around */
	readonly preventAltMenuFocus: boolean;
	readonly revealInExplorer: boolean;
	readonly agentModeStyle: 'review' | 'watch';
	readonly maxFileLines: number;
	readonly maxAutoOpenDiffs: number;
	readonly claudeUi: IClaudeUiAppearance;
}

/**
 * The agent area's settings (the extension's `loadSettingsPayload` and `save*`): the terminal and
 * chat look live in profile storage as they did in the extension's global state, the rest in the
 * `aiCli.*` settings (and `window.customMenuBarAltFocus` for the Alt key). The terminal font, size
 * and cursor are the native terminals' `terminal.integrated.*` settings once set there; Apply
 * writes those it changed.
 */
export class AgentSettings {

	constructor(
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

	/** A setting's value when it is set somewhere (not its default) */
	private configured<T>(key: string): T | undefined {
		const inspected = this.configurationService.inspect<T>(key);
		return inspected.value !== undefined && inspected.value !== null && inspected.value !== inspected.defaultValue ? inspected.value : undefined;
	}

	private async update(key: string, value: unknown): Promise<void> {
		await this.configurationService.updateValue(key, value, ConfigurationTarget.USER);
	}

	// ---- terminal look ----

	private normalizePreset(v: unknown, fallback: string): string {
		return typeof v === 'string' && (v === 'vscode' || v === 'custom' || TERMINAL_THEMES.some(t => t.id === v)) ? v : fallback;
	}

	private normalizeCursorStyle(v: unknown, fallback: TerminalCursorStyle): TerminalCursorStyle {
		return v === 'block' || v === 'underline' || v === 'bar' ? v : fallback;
	}

	private normalizeColor(v: unknown, fallback: string): string {
		return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
	}

	/** The look in storage; with `incoming`, that look checked, what is invalid in it kept from storage */
	storedTerminalSettings(incoming?: unknown): ITerminalLookSettings {
		const d = DEFAULT_SETTINGS;
		const b = incoming === undefined ? d : this.storedTerminalSettings();
		const s = obj(incoming === undefined ? this.stored(TERMINAL_SETTINGS_KEY) : incoming);
		const colors = obj(s.customColors);
		return {
			fontFamily: typeof s.fontFamily === 'string' && s.fontFamily.trim() ? s.fontFamily : b.fontFamily,
			fontSize: finite(s.fontSize) && s.fontSize >= 6 && s.fontSize <= 32 ? s.fontSize : b.fontSize,
			themePreset: this.normalizePreset(s.themePreset, d.themePreset),
			customColors: {
				background: this.normalizeColor(colors.background, b.customColors.background),
				foreground: this.normalizeColor(colors.foreground, b.customColors.foreground),
				cursor: this.normalizeColor(colors.cursor, b.customColors.cursor),
			},
			cursorStyle: this.normalizeCursorStyle(s.cursorStyle, d.cursorStyle),
			cursorBlink: typeof s.cursorBlink === 'boolean' ? s.cursorBlink : b.cursorBlink,
		};
	}

	/** The look shown: storage, the native terminals' settings over it where they are set */
	terminalSettings(): ITerminalLookSettings {
		const stored = this.storedTerminalSettings();
		const fontFamily = this.configured<string>(TerminalLookSetting.FontFamily);
		const fontSize = this.configured<number>(TerminalLookSetting.FontSize);
		const cursorStyle = this.configured<string>(TerminalLookSetting.CursorStyle);
		const cursorBlink = this.configured<boolean>(TerminalLookSetting.CursorBlinking);
		return {
			...stored,
			fontFamily: typeof fontFamily === 'string' && fontFamily.trim() ? fontFamily : stored.fontFamily,
			fontSize: finite(fontSize) && fontSize >= 6 && fontSize <= 32 ? fontSize : stored.fontSize,
			cursorStyle: cursorStyle === 'line' ? 'bar' : this.normalizeCursorStyle(cursorStyle, stored.cursorStyle),
			cursorBlink: typeof cursorBlink === 'boolean' ? cursorBlink : stored.cursorBlink,
		};
	}

	// ---- Claude chat look ----

	private normalizeClaudeUi(v: unknown, base: IClaudeUiAppearance): IClaudeUiAppearance {
		const src = obj(v);
		const num = (x: unknown, key: ClaudeUiLimitKey, fallback: number, allowZero = false): number => {
			if (!finite(x)) {
				return fallback;
			}
			if (allowZero && x === 0) {
				return 0;
			}
			const { min, max } = CLAUDE_UI_LIMITS[key];
			return Math.round(Math.min(max, Math.max(min, x)));
		};
		const str = (x: unknown, fallback: string): string => (typeof x === 'string' ? x.trim() : fallback);
		// Before codeFontFamily existed, fontFamily set the editor font (code and commands)
		const legacy = !Object.prototype.hasOwnProperty.call(src, 'codeFontFamily') && typeof src.fontFamily === 'string';
		const colors = obj(src.customColors);
		return {
			fontSize: num(src.fontSize, 'fontSize', base.fontSize),
			fontFamily: legacy ? base.fontFamily : str(src.fontFamily, base.fontFamily),
			codeFontFamily: legacy ? str(src.fontFamily, base.codeFontFamily) : str(src.codeFontFamily, base.codeFontFamily),
			themePreset: src.themePreset === undefined ? base.themePreset : this.normalizePreset(src.themePreset, DEFAULT_SETTINGS.themePreset),
			customColors: {
				background: this.normalizeColor(colors.background, base.customColors.background),
				foreground: this.normalizeColor(colors.foreground, base.customColors.foreground),
				accent: this.normalizeColor(colors.accent, base.customColors.accent),
			},
			lineHeight: num(src.lineHeight, 'lineHeight', base.lineHeight),
			rowGap: num(src.rowGap, 'rowGap', base.rowGap),
			columnMaxWidth: num(src.columnMaxWidth, 'columnMaxWidth', base.columnMaxWidth, true),
		};
	}

	claudeUiAppearance(): IClaudeUiAppearance {
		return this.normalizeClaudeUi(this.stored(CLAUDE_UI_APPEARANCE_KEY), DEFAULT_CLAUDE_UI_APPEARANCE);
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

	private burst() {
		const d = DEFAULT_BURST_DETECTION_SETTINGS;
		const windowMs = this.get<number>(AiCliSetting.BurstDetectionWindowMs, d.burstDetectionWindowMs);
		const threshold = this.get<number>(AiCliSetting.BurstDetectionThreshold, d.burstDetectionThreshold);
		const holdMs = this.get<number>(AiCliSetting.BurstDetectionHoldMs, d.burstDetectionHoldMs);
		return {
			burstDetectionEnabled: this.get<boolean>(AiCliSetting.BurstDetectionEnabled, d.burstDetectionEnabled),
			burstDetectionWindowMs: finite(windowMs) ? Math.min(5000, Math.max(50, windowMs)) : d.burstDetectionWindowMs,
			burstDetectionThreshold: finite(threshold) ? Math.min(500, Math.max(2, threshold)) : d.burstDetectionThreshold,
			burstDetectionHoldMs: finite(holdMs) ? Math.min(10000, Math.max(500, holdMs)) : d.burstDetectionHoldMs,
		};
	}

	private fileLimits(): { maxFileLines: number; maxAutoOpenDiffs: number } {
		const d = DEFAULT_FILE_LIMIT_SETTINGS;
		const lines = this.get<number>(AiCliSetting.MaxFileLines, d.maxFileLines);
		const autoOpen = this.get<number>(AiCliSetting.MaxAutoOpenDiffs, d.maxAutoOpenDiffs);
		return {
			maxFileLines: finite(lines) ? Math.min(MAX_FILE_LINES_CEILING, Math.max(0, Math.floor(lines))) : d.maxFileLines,
			maxAutoOpenDiffs: finite(autoOpen) ? Math.min(MAX_AUTO_OPEN_DIFFS_CEILING, Math.max(0, Math.floor(autoOpen))) : d.maxAutoOpenDiffs,
		};
	}

	agentModeStyle(): 'review' | 'watch' {
		return this.get<string>(AiCliSetting.AgentModeStyle, 'watch') === 'review' ? 'review' : 'watch';
	}

	private focus() {
		return {
			preventAltMenuFocus: this.get<boolean>(ALT_FOCUS_SETTING, true) === false,
			revealInExplorer: this.get<boolean>(AiCliSetting.RevealInExplorer, false),
			agentModeStyle: this.agentModeStyle(),
		};
	}

	/** What the Settings popup shows */
	payload(): IAgentSettingsPayload {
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

	/** Apply. Settings already at the value are not written (each write rescans baselines). */
	async save(raw: unknown): Promise<void> {
		const incoming = obj(raw);
		const writes: Promise<void>[] = [];

		// The terminal look: storage, and the native terminals' settings it changed
		const shown = this.terminalSettings();
		const terminal = this.storedTerminalSettings({ ...shown, ...incoming });
		this.store(TERMINAL_SETTINGS_KEY, terminal);
		if (terminal.fontFamily !== shown.fontFamily) {
			writes.push(this.update(TerminalLookSetting.FontFamily, terminal.fontFamily));
		}
		if (terminal.fontSize !== shown.fontSize) {
			writes.push(this.update(TerminalLookSetting.FontSize, terminal.fontSize));
		}
		if (terminal.cursorStyle !== shown.cursorStyle) {
			writes.push(this.update(TerminalLookSetting.CursorStyle, terminal.cursorStyle === 'bar' ? 'line' : terminal.cursorStyle));
		}
		if (terminal.cursorBlink !== shown.cursorBlink) {
			writes.push(this.update(TerminalLookSetting.CursorBlinking, terminal.cursorBlink));
		}

		if (incoming.claudeUi) {
			this.store(CLAUDE_UI_APPEARANCE_KEY, this.normalizeClaudeUi(incoming.claudeUi, this.claudeUiAppearance()));
		}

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
			writes.push(this.update(ALT_FOCUS_SETTING, !incoming.preventAltMenuFocus));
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

	/** What Reset puts in the form: the defaults (Apply writes them) */
	static defaults(): IAgentSettingsPayload {
		return {
			...DEFAULT_SETTINGS,
			includedPaths: [],
			excludedPaths: [],
			respectGitignore: true,
			...DEFAULT_BURST_DETECTION_SETTINGS,
			soundNotificationsEnabled: false,
			preventAltMenuFocus: true,
			revealInExplorer: false,
			agentModeStyle: 'watch',
			...DEFAULT_FILE_LIMIT_SETTINGS,
			claudeUi: DEFAULT_CLAUDE_UI_APPEARANCE,
		};
	}
}
