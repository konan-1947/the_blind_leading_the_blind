/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { Emitter } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable } from '../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../nls.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IStorageService } from '../../../../../platform/storage/common/storage.js';
import { IHostService } from '../../../../services/host/browser/host.js';
import {
	CLAUDE_CODE_FONT_OPTIONS, CLAUDE_FONT_OPTIONS, CLAUDE_UI_LIMITS, findInstallableFont, FONT_OPTIONS, IClaudeUiAppearance, IFontOption,
	MAX_AUTO_OPEN_DIFFS_CEILING, MAX_FILE_LINES_CEILING, TERMINAL_THEMES, TerminalCursorStyle,
} from '../../common/agentSettingsData.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { IAgentPopupContent } from './agentPopups.js';
import { AgentSettings, IAgentSettingsPayload } from './agentSettings.js';
import { closeButton, svg } from './popupParts.js';

/** Text with `code` spans (backticks), as the extension's help lines */
function richText(parent: HTMLElement, text: string): HTMLElement {
	text.split('`').forEach((part, i) => {
		if (part) {
			parent.append(i % 2 ? dom.$('code', undefined, part) : part);
		}
	});
	return parent;
}

function help(text: string): HTMLElement {
	return richText(dom.$('.setting-help'), text);
}

/** The font's first family is installed: it draws another width than the fallback */
function isFontInstalled(family: string, doc: Document): boolean {
	const primary = (family.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '');
	if (!primary) {
		return true;
	}
	const measure = (stack: string) => {
		const el = dom.$('span', { style: `position:absolute;left:-9999px;top:-9999px;visibility:hidden;white-space:nowrap;font-size:72px;font-family:${stack}` }, 'mmmmmmmmmmlliIWW');
		doc.body.appendChild(el);
		const width = el.offsetWidth;
		el.remove();
		return width;
	};
	return measure(`"${primary}", monospace`) !== measure('monospace');
}

/**
 * A pattern list (Included files, Excluded paths): rows, the last one to type in (Enter adds, commas
 * split), double click edits a row, Delete removes the selected one; New… / Edit… / Delete.
 */
class PatternList extends Disposable {
	readonly element: HTMLElement;
	private readonly rows: HTMLElement;
	private readonly addInput: HTMLInputElement;
	private values: string[] = [];
	private selected = -1;
	private editing = -1;

	constructor(label: string) {
		super();
		this.element = dom.$('.list-wrap');
		const box = dom.append(this.element, dom.$('.list-box', { role: 'listbox', 'aria-label': label, tabindex: 0 }));
		box.append(dom.$('.list-head', undefined, localize('aiCli.settings.pattern', "Pattern")));
		this.rows = dom.append(box, dom.$('.list-rows'));
		this.addInput = dom.$<HTMLInputElement>('input.list-input', { type: 'text', placeholder: localize('aiCli.settings.addPattern', "Add a pattern…"), 'aria-label': localize('aiCli.settings.addPattern', "Add a pattern…") });
		box.append(dom.$('.list-add', undefined, this.addInput));
		const button = (text: string, run: () => void) => {
			const b = dom.$<HTMLButtonElement>('button.btn.btn-secondary', { type: 'button' }, text);
			this._register(dom.addDisposableListener(b, dom.EventType.CLICK, run));
			return b;
		};
		this.element.append(dom.$('.list-actions', undefined,
			button(localize('aiCli.settings.new', "New..."), () => this.addInput.focus()),
			button(localize('aiCli.settings.edit', "Edit..."), () => this.edit(this.selected)),
			button(localize('aiCli.settings.delete', "Delete"), () => this.remove(this.selected))));
		this._register(dom.addDisposableListener(this.addInput, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				this.add(this.addInput.value);
				this.addInput.value = '';
			}
		}));
		this._register(dom.addDisposableListener(box, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
			if ((e.key === 'Delete' || e.key === 'Backspace') && e.target === box && this.selected >= 0) {
				e.preventDefault();
				this.remove(this.selected);
			}
		}));
		this._register(dom.addDisposableListener(this.rows, dom.EventType.CLICK, e => {
			const row = (e.target as Element | null)?.closest?.('.list-row');
			if (row && !row.classList.contains('editing')) {
				this.selected = Number(row.getAttribute('data-index'));
				this.render();
				box.focus();
			}
		}));
		this._register(dom.addDisposableListener(this.rows, dom.EventType.DBLCLICK, e => {
			const row = (e.target as Element | null)?.closest?.('.list-row');
			if (row) {
				this.edit(Number(row.getAttribute('data-index')));
			}
		}));
	}

	get value(): string[] {
		// Text typed in the last row and not added yet counts too
		const pending = this.addInput.value.split(',').map(v => v.trim()).filter(Boolean);
		return [...this.values, ...pending.filter(v => !this.values.includes(v))];
	}

	set value(values: readonly string[]) {
		this.values = [...values];
		this.selected = -1;
		this.editing = -1;
		this.addInput.value = '';
		this.render();
	}

	private add(text: string): void {
		for (const value of text.split(',').map(v => v.trim()).filter(Boolean)) {
			if (!this.values.includes(value)) {
				this.values.push(value);
			}
		}
		this.render();
	}

	private remove(index: number): void {
		if (index < 0 || index >= this.values.length) {
			return;
		}
		this.values.splice(index, 1);
		this.selected = Math.min(index, this.values.length - 1);
		this.render();
	}

	private edit(index: number): void {
		if (index < 0 || index >= this.values.length) {
			return;
		}
		this.editing = index;
		this.render();
	}

	private render(): void {
		dom.reset(this.rows, ...this.values.map((value, index) => {
			if (index !== this.editing) {
				const row = dom.$('.list-row', { 'data-index': index, role: 'option', title: value }, value);
				row.classList.toggle('selected', index === this.selected);
				row.setAttribute('aria-selected', String(index === this.selected));
				return row;
			}
			const input = dom.$<HTMLInputElement>('input.list-input', { type: 'text', value, 'aria-label': value });
			const row = dom.$('.list-row.editing', { 'data-index': index }, input);
			let done = false;
			const finish = (save: boolean) => {
				if (done) {
					return;
				}
				done = true;
				const next = input.value.split(',').map(v => v.trim()).filter(Boolean);
				this.editing = -1;
				if (save) {
					this.values.splice(index, 1, ...next.filter(v => !this.values.includes(v) || v === value));
				}
				this.render();
			};
			input.addEventListener('keydown', e => {
				if (e.key === 'Enter') {
					e.preventDefault();
					finish(true);
				} else if (e.key === 'Escape') {
					e.preventDefault();
					e.stopPropagation();
					finish(false);
				}
			});
			input.addEventListener('blur', () => finish(true));
			setTimeout(() => input.focus());
			return row;
		}));
	}
}

interface IFieldOptions {
	readonly check?: boolean;
	readonly indent?: boolean;
	readonly className?: string;
}

/**
 * Settings (the extension's popover): over the editor area below the tab strip, the same cards
 * (Terminal appearance, Claude UI appearance, Behavior, File tracking, Burst detection, Limits),
 * Reset puts the defaults in the form, Apply saves (agentSettings.ts) and closes.
 */
export class SettingsPopup extends Disposable implements IAgentPopupContent {
	readonly placement = 'area';
	readonly element: HTMLElement;
	private readonly settings: AgentSettings;

	private readonly _onDidRequestClose = this._register(new Emitter<void>());
	readonly onDidRequestClose = this._onDidRequestClose.event;

	// Terminal appearance
	private readonly fontFamily: HTMLSelectElement;
	private readonly installRow: HTMLElement;
	private readonly installButton: HTMLButtonElement;
	private readonly reloadButton: HTMLButtonElement;
	private readonly installStatus: HTMLElement;
	private readonly fontSize: HTMLInputElement;
	private readonly cursorStyle: HTMLSelectElement;
	private readonly cursorBlink: HTMLInputElement;
	private readonly preset: HTMLSelectElement;
	private readonly background: HTMLInputElement;
	private readonly foreground: HTMLInputElement;
	private readonly cursorColor: HTMLInputElement;
	// Claude UI appearance
	private readonly claudeFontSize: HTMLInputElement;
	private readonly claudeLineHeight: HTMLInputElement;
	private readonly claudeRowGap: HTMLInputElement;
	private readonly claudeMaxWidth: HTMLInputElement;
	private readonly claudeFont: HTMLSelectElement;
	private readonly claudeCodeFont: HTMLSelectElement;
	private readonly claudePreset: HTMLSelectElement;
	private readonly claudeBackground: HTMLInputElement;
	private readonly claudeForeground: HTMLInputElement;
	private readonly claudeAccent: HTMLInputElement;
	// Behavior
	private readonly sound: HTMLInputElement;
	private readonly altFocus: HTMLInputElement;
	private readonly reveal: HTMLInputElement;
	private readonly style: HTMLSelectElement;
	// File tracking
	private readonly included: PatternList;
	private readonly excluded: PatternList;
	private readonly gitignore: HTMLInputElement;
	// Burst detection, limits
	private readonly burst: HTMLInputElement;
	private readonly burstWindow: HTMLInputElement;
	private readonly burstThreshold: HTMLInputElement;
	private readonly burstHold: HTMLInputElement;
	private readonly maxAutoOpen: HTMLInputElement;
	private readonly maxFileLines: HTMLInputElement;

	private readonly colorRows: { input: HTMLInputElement; hex: HTMLElement }[] = [];
	private readonly customTerminalRows: HTMLElement[] = [];
	private readonly customClaudeRows: HTMLElement[] = [];
	private readonly installStore = this._register(new DisposableStore());

	constructor(
		@IStorageService storageService: IStorageService,
		@IConfigurationService configurationService: IConfigurationService,
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@IHostService private readonly hostWindowService: IHostService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.settings = new AgentSettings(storageService, configurationService);
		this.element = dom.$('.aicli-settings', { role: 'dialog', 'aria-label': localize('aiCli.settings.title', "Settings") });

		const reset = dom.$<HTMLButtonElement>('button.btn.btn-secondary', { type: 'button' }, localize('aiCli.settings.reset', "Reset"));
		const apply = dom.$<HTMLButtonElement>('button.btn.btn-primary', { type: 'button' }, localize('aiCli.settings.apply', "Apply"));
		this._register(dom.addDisposableListener(reset, dom.EventType.CLICK, () => this.populate(AgentSettings.defaults())));
		this._register(dom.addDisposableListener(apply, dom.EventType.CLICK, () => void this.apply()));
		this.element.append(dom.$('.aicli-popup-head', undefined,
			dom.$('h2', undefined, localize('aiCli.settings.title', "Settings")),
			dom.$('.settings-head-actions', undefined, reset, apply),
			closeButton(() => this._onDidRequestClose.fire())));
		const cards = dom.append(this.element, dom.$('.settings-cards'));

		// ---- Terminal appearance
		const terminal = this.card(cards, localize('aiCli.settings.terminal', "Terminal appearance"), 'span-2');
		this.fontFamily = this.select('f-font-family', FONT_OPTIONS.map(f => ({ ...f, installable: !!findInstallableFont(f.primary) })));
		terminal.append(this.field(localize('aiCli.settings.fontFamily', "Font family"), this.fontFamily));
		this.installButton = dom.$<HTMLButtonElement>('button.btn.btn-secondary', { type: 'button' }, localize('aiCli.settings.installFont', "Install font"));
		this.reloadButton = dom.$<HTMLButtonElement>('button.btn.btn-secondary', { type: 'button' }, localize('aiCli.settings.reloadWindow', "Reload window"));
		this.installStatus = dom.$('span.install-status');
		this.installRow = this.field('', dom.$('.install-controls', undefined, this.installButton, this.reloadButton, this.installStatus));
		terminal.append(this.installRow);
		this._register(dom.addDisposableListener(this.fontFamily, dom.EventType.CHANGE, () => this.updateInstallRow()));
		this._register(dom.addDisposableListener(this.installButton, dom.EventType.CLICK, () => this.installFont()));
		this._register(dom.addDisposableListener(this.reloadButton, dom.EventType.CLICK, () => void this.hostWindowService.reload()));
		this.fontSize = this.number('f-font-size', 6, 32, 1);
		this.cursorStyle = this.select('f-cursor-style', [
			{ label: localize('aiCli.settings.cursorBlock', "Block"), value: 'block' },
			{ label: localize('aiCli.settings.cursorUnderline', "Underline"), value: 'underline' },
			{ label: localize('aiCli.settings.cursorBar', "Bar"), value: 'bar' },
		]);
		this.cursorBlink = this.checkbox('f-cursor-blink');
		terminal.append(dom.$('.field-grid', undefined,
			this.field(localize('aiCli.settings.fontSize', "Font size"), this.fontSize),
			this.field(localize('aiCli.settings.cursorStyle', "Cursor style"), this.cursorStyle),
			this.field(localize('aiCli.settings.cursorBlink', "Cursor blink"), this.cursorBlink, { check: true })));
		this.preset = this.themeSelect('f-preset');
		terminal.append(this.field(localize('aiCli.settings.theme', "Theme"), this.preset));
		this.background = this.color('f-bg');
		this.foreground = this.color('f-fg');
		this.cursorColor = this.color('f-cursor-color');
		for (const [label, input] of [[localize('aiCli.settings.background', "Background"), this.background], [localize('aiCli.settings.foreground', "Foreground"), this.foreground], [localize('aiCli.settings.cursorColor', "Cursor color"), this.cursorColor]] as const) {
			const row = this.field(label, this.colorRow(input), { indent: true });
			this.customTerminalRows.push(row);
			terminal.append(row);
		}
		terminal.append(help(localize('aiCli.settings.terminalHelp', "Font, size and cursor are the terminals' own settings (`terminal.integrated.*`); the theme colours every terminal.")));

		// ---- Claude UI appearance
		const claude = this.card(cards, localize('aiCli.settings.claudeUi', "Claude UI appearance"));
		this.claudeFontSize = this.number('f-claude-font-size', CLAUDE_UI_LIMITS.fontSize.min, CLAUDE_UI_LIMITS.fontSize.max, 1);
		this.claudeLineHeight = this.number('f-claude-line-height', CLAUDE_UI_LIMITS.lineHeight.min, CLAUDE_UI_LIMITS.lineHeight.max, 1);
		this.claudeRowGap = this.number('f-claude-row-gap', CLAUDE_UI_LIMITS.rowGap.min, CLAUDE_UI_LIMITS.rowGap.max, 1);
		this.claudeMaxWidth = this.number('f-claude-column-max', 0, CLAUDE_UI_LIMITS.columnMaxWidth.max, 20);
		claude.append(dom.$('.field-grid', undefined,
			this.field(localize('aiCli.settings.fontSize', "Font size"), this.claudeFontSize),
			this.field(localize('aiCli.settings.lineHeight', "Line height"), this.claudeLineHeight),
			this.field(localize('aiCli.settings.rowGap', "Row spacing"), this.claudeRowGap),
			this.field(localize('aiCli.settings.maxWidth', "Max width"), this.claudeMaxWidth)));
		claude.append(help(localize('aiCli.settings.claudeSizeHelp', "Font size scales the whole chat (14 = 100%). Line height, row spacing and max width are in px at 100%; max width 0 = full width.")));
		this.claudeFont = this.select('f-claude-font-family', CLAUDE_FONT_OPTIONS);
		this.claudeCodeFont = this.select('f-claude-code-font-family', CLAUDE_CODE_FONT_OPTIONS);
		claude.append(
			this.field(localize('aiCli.settings.chatFont', "Chat font"), this.claudeFont),
			this.field(localize('aiCli.settings.commandFont', "Command font"), this.claudeCodeFont),
			help(localize('aiCli.settings.claudeFontHelp', "Chat font is used for all chat text. Command font is only for commands to run and code (Bash commands, code blocks, file contents, tool output).")));
		this.claudePreset = this.themeSelect('f-claude-preset');
		claude.append(this.field(localize('aiCli.settings.theme', "Theme"), this.claudePreset));
		this.claudeBackground = this.color('f-claude-bg');
		this.claudeForeground = this.color('f-claude-fg');
		this.claudeAccent = this.color('f-claude-accent');
		for (const [label, input] of [[localize('aiCli.settings.background', "Background"), this.claudeBackground], [localize('aiCli.settings.foreground', "Foreground"), this.claudeForeground], [localize('aiCli.settings.accent', "Accent"), this.claudeAccent]] as const) {
			const row = this.field(label, this.colorRow(input), { indent: true });
			this.customClaudeRows.push(row);
			claude.append(row);
		}
		for (const select of [this.preset, this.claudePreset]) {
			this._register(dom.addDisposableListener(select, dom.EventType.CHANGE, () => this.toggleCustomRows()));
		}

		// ---- Behavior
		const behavior = this.card(cards, localize('aiCli.settings.behavior', "Behavior"), 'span-1');
		this.sound = this.checkbox('f-sound-notifications');
		this.altFocus = this.checkbox('f-prevent-alt-menu-focus');
		this.reveal = this.checkbox('f-reveal-in-explorer');
		this.style = this.select('f-agent-mode-style', [
			{ label: localize('aiCli.settings.review', "Review (accept each change)"), value: 'review' },
			{ label: localize('aiCli.settings.watch', "Watch (view only)"), value: 'watch' },
		]);
		behavior.append(
			this.field(localize('aiCli.settings.sound', "Sound notifications"), this.sound, { check: true }),
			help(localize('aiCli.settings.soundHelp', "Plays a sound when an agent session (a Claude chat, `claude` in a terminal, an OMP tab) finishes its turn or needs your input.")),
			this.field(localize('aiCli.settings.altFocus', "Keep terminal focus on Alt"), this.altFocus, { check: true }),
			help(localize('aiCli.settings.altFocusHelp', "Stops Alt (e.g. Alt+Tab back to VS Code) from moving focus to the menu bar. Sets VS Code's `window.customMenuBarAltFocus` to off.")),
			this.field(localize('aiCli.settings.reveal', "Reveal file in Explorer"), this.reveal, { check: true }),
			help(localize('aiCli.settings.revealHelp', "Clicking a pending file also selects it in Explorer (the side bar switches to Explorer).")),
			this.field(localize('aiCli.settings.style', "Agent mode style"), this.style),
			help(localize('aiCli.settings.styleHelp', "Review: each change the AI makes gets Accept / Reject buttons in the file. Watch: changes are only shown; each one is tied to its session and counts as seen once you send that session a new message, commit the file or mark it seen.")));

		// ---- File tracking
		const tracking = this.card(cards, localize('aiCli.settings.tracking', "File tracking"));
		this.included = this._register(new PatternList(localize('aiCli.settings.included', "Included files")));
		this.excluded = this._register(new PatternList(localize('aiCli.settings.excluded', "Excluded paths")));
		tracking.append(dom.$('.track-grid', undefined,
			this.listField(localize('aiCli.settings.included', "Included files"), this.included, [
				localize('aiCli.settings.includedInfo', "Extra files to track for AI edits, on top of the built-in list (`.ts`, `.py`, `.md`, `Dockerfile`, …). Uses `.gitignore` syntax, the reverse of Excluded paths, matched relative to each workspace folder's root. Applies to every repo you open."),
				localize('aiCli.settings.includedExamples', "Examples: `*.prisma` (every .prisma file), `Jenkinsfile` (every file named so), `templates/**/*.tpl` (only inside templates), `/scripts/*` (scripts at the repo root), `!*.lock` (stop tracking .lock files)."),
				localize('aiCli.settings.includedNote', "Excluded paths and `.gitignore` always win. Binary files are skipped even if a pattern matches them. Type in the last row and press Enter; separate several with commas. Double-click a row to edit it, select it and press Delete to remove it."),
			]),
			this.listField(localize('aiCli.settings.excluded', "Excluded paths"), this.excluded, [
				localize('aiCli.settings.excludedInfo', "Paths that are never tracked: no baseline, no diff. Uses `.gitignore` syntax, matched relative to each workspace folder's root. Applies to every repo you open."),
				localize('aiCli.settings.excludedExamples', "Examples: `*.html` (every .html file), `.omx` (anything named .omx), `generated/` (every generated folder), `/docs` (docs at the repo root only), `*.log` + `!keep.log`."),
				localize('aiCli.settings.excludedNote', "Adds to the built-in list (`node_modules`, `.git`, `build`, `dist`, `out`, …), which cannot be re-included. Type in the last row and press Enter; separate several with commas. Double-click a row to edit it, select it and press Delete to remove it."),
			])));
		this.gitignore = this.checkbox('f-respect-gitignore');
		tracking.append(
			this.field(localize('aiCli.settings.gitignore', "Respect .gitignore"), this.gitignore, { check: true }),
			help(localize('aiCli.settings.gitignoreHelp', "Files ignored by the repo's `.gitignore` (any folder level, nested repos included) or `.git/info/exclude` are never tracked. Turn off to review AI edits to ignored files such as `.env.local`.")));

		// ---- Burst detection
		const burst = this.card(cards, localize('aiCli.settings.burst', "Advanced · Burst detection"), 'danger span-1');
		this.burst = this.checkbox('f-burst-enabled');
		this.burstWindow = this.number('f-burst-window', 50, 5000, 10);
		this.burstThreshold = this.number('f-burst-threshold', 2, 500, 1);
		this.burstHold = this.number('f-burst-hold', 500, 10000, 100);
		burst.append(
			this.field(localize('aiCli.settings.burstEnabled', "Burst-write detection"), this.burst, { check: true }),
			dom.$('.field-grid', undefined,
				this.field(localize('aiCli.settings.burstWindow', "Window (ms)"), this.burstWindow),
				this.field(localize('aiCli.settings.burstThreshold', "Threshold (files)"), this.burstThreshold),
				this.field(localize('aiCli.settings.burstHold', "Hold (ms)"), this.burstHold)),
			help(localize('aiCli.settings.burstHelp', "When this many files change within the window, files beyond the threshold are held for \"Hold\" ms, shown only if no git branch change is confirmed in time, so a real git checkout never flashes changes.")));

		// ---- Limits
		const limits = this.card(cards, localize('aiCli.settings.limits', "Advanced · Limits"), 'danger span-2');
		this.maxAutoOpen = this.number('f-max-auto-open', 0, MAX_AUTO_OPEN_DIFFS_CEILING, 10);
		this.maxFileLines = this.number('f-max-file-lines', 0, MAX_FILE_LINES_CEILING, 500);
		limits.append(
			this.field(localize('aiCli.settings.maxAutoOpen', "Max auto-opened diffs"), this.maxAutoOpen, { check: true }),
			help(localize('aiCli.settings.maxAutoOpenHelp', "Once this many diffs are open, further files the AI changes only appear in Pending files. 0 turns the limit off.")),
			this.field(localize('aiCli.settings.maxFileLines', "Max file lines"), this.maxFileLines, { check: true }),
			help(localize('aiCli.settings.maxFileLinesHelp', "Files longer than this are ignored completely: no baseline is kept and no change is shown for them. 0 turns the limit off. Diff cost grows with the square of the lines that differ, and files that big are almost always generated code, bundles or lock files.")));

		this.populate(this.settings.payload());
	}

	focus(): void {
		this.fontFamily.focus();
	}

	// ---- building blocks

	private card(parent: HTMLElement, title: string, classes = ''): HTMLElement {
		const card = dom.append(parent, dom.$('section.settings-card'));
		if (classes) {
			card.classList.add(...classes.split(' '));
		}
		card.append(dom.$('h3.settings-card-title', undefined, title));
		return card;
	}

	private field(label: string, control: HTMLElement, options: IFieldOptions = {}): HTMLElement {
		const field = dom.$('.field');
		field.classList.toggle('check', !!options.check && dom.isHTMLInputElement(control) && control.type === 'checkbox');
		field.classList.toggle('indent', !!options.indent);
		const labelEl = dom.$('label', undefined, label);
		// eslint-disable-next-line no-restricted-syntax
		const id = control.id || control.querySelector('[id]')?.id;
		if (id) {
			labelEl.setAttribute('for', id);
		}
		field.append(labelEl, control);
		return field;
	}

	private listField(label: string, list: PatternList, info: readonly string[]): HTMLElement {
		const infoId = `aicli-info-${label.replace(/\W+/g, '-').toLowerCase()}`;
		const infoBox = dom.$('.setting-info', { id: infoId, hidden: '' }, ...info.map(text => richText(dom.$('p'), text)));
		const about = localize('aiCli.settings.about', "About {0}", label);
		const infoButton = dom.$<HTMLButtonElement>('button.info-btn', { type: 'button', title: about, 'aria-label': about, 'aria-expanded': 'false', 'aria-controls': infoId });
		infoButton.append(svg('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'currentColor', 'aria-hidden': 'true' },
			svg('path', { d: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 1.2a5.8 5.8 0 1 1 0 11.6A5.8 5.8 0 0 1 8 2.2zM7.4 7h1.2v4.5H7.4zm.6-2.4a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6z' })));
		this._register(dom.addDisposableListener(infoButton, dom.EventType.CLICK, () => {
			infoBox.hidden = !infoBox.hidden;
			infoButton.setAttribute('aria-expanded', String(!infoBox.hidden));
		}));
		return dom.$('.field.list-field', undefined, dom.$('.label-row', undefined, dom.$('label', undefined, label), infoButton), infoBox, list.element);
	}

	private select(id: string, options: readonly (IFontOption & { readonly installable?: boolean; readonly primary?: string })[]): HTMLSelectElement {
		const select = dom.$<HTMLSelectElement>('select', { id: `aicli-${id}` });
		for (const option of options) {
			const el = dom.$<HTMLOptionElement>('option', { value: option.value }, option.label);
			if (option.primary) {
				el.setAttribute('data-primary', option.primary);
			}
			if (option.installable) {
				el.setAttribute('data-installable', '1');
			}
			select.append(el);
		}
		return select;
	}

	private themeSelect(id: string): HTMLSelectElement {
		return this.select(id, [
			{ label: localize('aiCli.settings.followVsCode', "Follow VS Code"), value: 'vscode' },
			...TERMINAL_THEMES.map(theme => ({ label: theme.label, value: theme.id })),
			{ label: localize('aiCli.settings.custom', "Custom"), value: 'custom' },
		]);
	}

	private number(id: string, min: number, max: number, step: number): HTMLInputElement {
		return dom.$<HTMLInputElement>('input', { id: `aicli-${id}`, type: 'number', min, max, step });
	}

	private checkbox(id: string): HTMLInputElement {
		return dom.$<HTMLInputElement>('input', { id: `aicli-${id}`, type: 'checkbox' });
	}

	private color(id: string): HTMLInputElement {
		return dom.$<HTMLInputElement>('input', { id: `aicli-${id}`, type: 'color' });
	}

	private colorRow(input: HTMLInputElement): HTMLElement {
		const hex = dom.$('span');
		this.colorRows.push({ input, hex });
		this._register(dom.addDisposableListener(input, dom.EventType.INPUT, () => hex.textContent = input.value));
		return dom.$('.color-row', undefined, input, hex);
	}

	// ---- the form

	/** A select's value, adding it as an option when it is not one (a font set elsewhere) */
	private setSelect(select: HTMLSelectElement, value: string): void {
		if (![...select.options].some(option => option.value === value)) {
			select.append(dom.$<HTMLOptionElement>('option', { value, 'data-extra': '1' }, value));
		}
		select.value = value;
	}

	populate(s: IAgentSettingsPayload): void {
		this.setSelect(this.fontFamily, s.fontFamily);
		this.fontSize.value = String(s.fontSize);
		this.cursorStyle.value = s.cursorStyle;
		this.cursorBlink.checked = s.cursorBlink;
		this.preset.value = s.themePreset;
		this.background.value = s.customColors.background;
		this.foreground.value = s.customColors.foreground;
		this.cursorColor.value = s.customColors.cursor;
		const c = s.claudeUi;
		this.claudeFontSize.value = String(c.fontSize);
		this.claudeLineHeight.value = String(c.lineHeight);
		this.claudeRowGap.value = String(c.rowGap);
		this.claudeMaxWidth.value = String(c.columnMaxWidth);
		this.setSelect(this.claudeFont, c.fontFamily);
		this.setSelect(this.claudeCodeFont, c.codeFontFamily);
		this.claudePreset.value = c.themePreset;
		this.claudeBackground.value = c.customColors.background;
		this.claudeForeground.value = c.customColors.foreground;
		this.claudeAccent.value = c.customColors.accent;
		this.sound.checked = s.soundNotificationsEnabled;
		this.altFocus.checked = s.preventAltMenuFocus;
		this.reveal.checked = s.revealInExplorer;
		this.style.value = s.agentModeStyle;
		this.included.value = s.includedPaths;
		this.excluded.value = s.excludedPaths;
		this.gitignore.checked = s.respectGitignore;
		this.burst.checked = s.burstDetectionEnabled;
		this.burstWindow.value = String(s.burstDetectionWindowMs);
		this.burstThreshold.value = String(s.burstDetectionThreshold);
		this.burstHold.value = String(s.burstDetectionHoldMs);
		this.maxAutoOpen.value = String(s.maxAutoOpenDiffs);
		this.maxFileLines.value = String(s.maxFileLines);
		for (const { input, hex } of this.colorRows) {
			hex.textContent = input.value;
		}
		this.toggleCustomRows();
		this.updateInstallRow();
	}

	/** What the form says (the extension's `readForm`); agentSettings.ts checks it on save */
	read(): IAgentSettingsPayload {
		const num = (input: HTMLInputElement) => input.value.trim() === '' ? NaN : Number(input.value);
		const claudeUi: IClaudeUiAppearance = {
			fontSize: num(this.claudeFontSize),
			lineHeight: num(this.claudeLineHeight),
			rowGap: num(this.claudeRowGap),
			columnMaxWidth: num(this.claudeMaxWidth),
			fontFamily: this.claudeFont.value,
			codeFontFamily: this.claudeCodeFont.value,
			themePreset: this.claudePreset.value,
			customColors: { background: this.claudeBackground.value, foreground: this.claudeForeground.value, accent: this.claudeAccent.value },
		};
		return {
			fontFamily: this.fontFamily.value,
			fontSize: num(this.fontSize),
			cursorStyle: this.cursorStyle.value as TerminalCursorStyle,
			cursorBlink: this.cursorBlink.checked,
			themePreset: this.preset.value,
			customColors: { background: this.background.value, foreground: this.foreground.value, cursor: this.cursorColor.value },
			claudeUi,
			soundNotificationsEnabled: this.sound.checked,
			preventAltMenuFocus: this.altFocus.checked,
			revealInExplorer: this.reveal.checked,
			agentModeStyle: this.style.value === 'review' ? 'review' : 'watch',
			includedPaths: this.included.value,
			excludedPaths: this.excluded.value,
			respectGitignore: this.gitignore.checked,
			burstDetectionEnabled: this.burst.checked,
			burstDetectionWindowMs: num(this.burstWindow),
			burstDetectionThreshold: num(this.burstThreshold),
			burstDetectionHoldMs: num(this.burstHold),
			maxAutoOpenDiffs: num(this.maxAutoOpen),
			maxFileLines: num(this.maxFileLines),
		};
	}

	async apply(): Promise<void> {
		const settings = this.read();
		this._onDidRequestClose.fire();
		try {
			await this.settings.save(settings);
		} catch (error) {
			this.logService.error('[aiCli] Settings not saved', error);
		}
	}

	private toggleCustomRows(): void {
		this.customTerminalRows.forEach(row => row.hidden = this.preset.value !== 'custom');
		this.customClaudeRows.forEach(row => row.hidden = this.claudePreset.value !== 'custom');
	}

	/** "Install font" for a font of the list that can be downloaded and is not installed */
	private updateInstallRow(): void {
		const option = this.fontFamily.selectedOptions[0];
		const installable = option?.getAttribute('data-installable') === '1' && !isFontInstalled(option.value, this.element.ownerDocument);
		this.installRow.hidden = !installable;
		if (installable) {
			this.installButton.disabled = false;
			this.installButton.textContent = localize('aiCli.settings.installFont', "Install font");
			this.reloadButton.hidden = true;
			this.setInstallStatus('', '');
		}
	}

	private setInstallStatus(text: string, kind: '' | 'ok' | 'err'): void {
		this.installStatus.textContent = text;
		this.installStatus.className = kind ? `install-status ${kind}` : 'install-status';
	}

	private installFont(): void {
		const font = findInstallableFont(this.fontFamily.selectedOptions[0]?.getAttribute('data-primary') ?? '');
		if (!font) {
			return;
		}
		this.installButton.disabled = true;
		this.installButton.textContent = localize('aiCli.settings.installing', "Installing…");
		this.setInstallStatus(localize('aiCli.settings.preparing', "Preparing…"), '');
		this.installStore.clear();
		void (async () => {
			const host = await this.hostService.host();
			const progress: IDisposable = host.onFontInstallProgress(message => this.setInstallStatus(message, ''));
			this.installStore.add(progress);
			try {
				const result = await host.installFont({ displayName: font.displayName, files: font.files });
				if (this._store.isDisposed) {
					return;
				}
				this.installButton.textContent = localize('aiCli.settings.installed', "Installed");
				if (result.restartRecommended) {
					this.reloadButton.hidden = false;
					this.setInstallStatus(localize('aiCli.settings.installedReload', "Installed. Reload window to start using it."), 'ok');
				} else {
					this.setInstallStatus(localize('aiCli.settings.installedOk', "Installed."), 'ok');
				}
			} finally {
				progress.dispose();
			}
		})().catch(error => {
			if (!this._store.isDisposed) {
				this.installButton.disabled = false;
				this.installButton.textContent = localize('aiCli.settings.retryInstall', "Retry install");
				this.setInstallStatus(error instanceof Error ? error.message : String(error), 'err');
			}
		});
	}
}
