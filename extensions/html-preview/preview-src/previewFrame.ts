/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Runs in the webview, around the frame with the previewed page.

interface PreviewState {
	readonly entry: string;
	readonly path: string;
	readonly x: number;
	readonly y: number;
}

declare function acquireVsCodeApi(): {
	getState(): PreviewState | undefined;
	setState(state: PreviewState): void;
	postMessage(message: object): void;
};

/** What the page sent, so any of it can be missing or of another type. */
type PageMessage = { readonly [key: string]: unknown } | null | undefined;

(function () {
	const vscode = acquireVsCodeApi();

	const element = (id: string) => document.getElementById(id)!;

	/** `scripts` is whether pageHelper.ts runs in the page, not whether its own scripts do. */
	const { origin, entry, scripts }: { origin: string; entry: string; scripts: boolean } = JSON.parse(element('settings').dataset.settings!);

	/** The page that is shown, which is another one than `entry` after following a link, and its scroll position. */
	const saved = vscode.getState();
	let state: PreviewState = saved?.entry === entry && toPagePath(saved.path) ? saved : { entry, path: entry, x: 0, y: 0 };

	let frame: HTMLIFrameElement | undefined;
	let restoreScroll = true;
	let reloadTimer: ReturnType<typeof setTimeout> | undefined;

	function toPagePath(path: unknown): string | undefined {
		if (typeof path !== 'string' || path.length > 4096 || !path.startsWith('/')) {
			return undefined;
		}
		try {
			const url = new URL(path, origin);
			return url.origin === origin ? url.pathname + url.search : undefined;
		} catch {
			return undefined;
		}
	}

	/** Starts over with a new frame, which works whatever became of the page in the old one. */
	function load(): void {
		clearTimeout(reloadTimer);
		restoreScroll = true;
		frame?.remove();
		frame = document.createElement('iframe');
		frame.title = document.title;
		// No popups, no downloads, and no way to replace the frame around it. The page does not get the origin
		// of this document from allow-same-origin, but may use the one of the preview server.
		frame.setAttribute('sandbox', `allow-same-origin allow-forms allow-pointer-lock${scripts ? ' allow-scripts' : ''}`);
		frame.setAttribute('allow', 'local-network-access');
		frame.src = origin + state.path;
		element('content').append(frame);
	}

	function reload(): void {
		if (!scripts) {
			load();
			return;
		}
		// The page reloads itself smoothly, and keeps its position. If it does not answer, it is replaced.
		clearTimeout(reloadTimer);
		reloadTimer = setTimeout(load, 700);
		frame?.contentWindow?.postMessage({ type: 'reload' }, origin);
	}

	/**
	 * Shortcuts that are passed on to the editor while the page has the focus. A page can ask for them without
	 * a key press, so these are only ones that move around in the editor, or that hurt nobody but the page.
	 */
	function isHarmlessShortcut(e: { readonly [key: string]: unknown }): boolean {
		if (e.altKey) {
			return false;
		}
		if (e.key === 'F1') {
			return true;
		}
		if (!e.ctrlKey && !e.metaKey) {
			return false;
		}
		return e.shiftKey
			? ['KeyP', 'KeyE', 'KeyF', 'Tab'].includes(String(e.code))
			: ['KeyP', 'KeyW', 'KeyB', 'KeyJ', 'Tab', 'PageUp', 'PageDown', 'Backquote', 'Digit1', 'Digit2', 'Digit3'].includes(String(e.code));
	}

	function onPageMessage(message: PageMessage): void {
		switch (message?.type) {
			case 'reloading':
				clearTimeout(reloadTimer);
				break;

			case 'ready': {
				clearTimeout(reloadTimer);
				const path = toPagePath(message.path);
				if (!path) {
					break;
				}
				if (restoreScroll && path === state.path && (state.x || state.y)) {
					frame?.contentWindow?.postMessage({ type: 'restoreScroll', x: state.x, y: state.y }, origin);
				} else if (path !== state.path) {
					state = { entry, path, x: 0, y: 0 };
					vscode.setState(state);
				}
				restoreScroll = false;
				break;
			}
			case 'scroll': {
				const path = toPagePath(message.path);
				const { x, y } = message;
				// A hidden page scrolls to the top
				if (path && typeof x === 'number' && typeof y === 'number' && !element('content').hidden) {
					state = { entry, path, x, y };
					vscode.setState(state);
				}
				break;
			}
			case 'openLink':
				if (typeof message.url === 'string') {
					vscode.postMessage({ type: 'openLink', url: message.url }); // Asks first
				}
				break;

			case 'key':
				if (document.activeElement === frame && document.hasFocus() && isHarmlessShortcut(message)) {
					window.dispatchEvent(new KeyboardEvent('keydown', {
						key: String(message.key),
						code: String(message.code),
						keyCode: Number(message.keyCode),
						ctrlKey: !!message.ctrlKey,
						shiftKey: !!message.shiftKey,
						metaKey: !!message.metaKey,
						bubbles: true,
						cancelable: true,
					}));
				}
				break;
		}
	}

	window.addEventListener('message', event => {
		if (frame && event.source === frame.contentWindow) {
			if (event.origin === origin) {
				onPageMessage(event.data);
			}
			return;
		}
		if (event.origin !== window.origin) {
			return; // From a frame inside of the page
		}
		switch (event.data?.type) {
			case 'reload':
				reload();
				break;
			case 'load':
				load();
				break;
			case 'blockedScripts':
				element('blocked').hidden = !scripts; // Without workspace trust there is a bar already
				break;
			case 'deleted':
				element('deleted').hidden = !event.data.value;
				element('content').hidden = event.data.value;
				break;
		}
	});

	for (const button of document.querySelectorAll('button')) {
		button.addEventListener('click', () => vscode.postMessage({ type: button.dataset.action }));
	}

	load();
	vscode.postMessage({ type: 'ready' });
})();
