/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Runs inside the previewed page, before the scripts of the page. The page can change or fake anything that
// is sent from here, so previewFrame.ts takes it for what it is: a message from the page.
(function () {
	const ownerOrigin = location.ancestorOrigins?.[0];
	if (window.parent === window || !ownerOrigin?.startsWith('vscode-webview:')) {
		return; // A frame inside of the page
	}

	const owner = window.parent;
	const post = (message: object) => owner.postMessage(message, ownerOrigin);

	// #region Scroll position

	let scrollScheduled = false;
	window.addEventListener('scroll', () => {
		if (!scrollScheduled) {
			scrollScheduled = true;
			setTimeout(() => {
				scrollScheduled = false;
				post({ type: 'scroll', path: location.pathname + location.search, x: window.scrollX, y: window.scrollY });
			}, 100);
		}
	}, { passive: true });

	/**
	 * Holds the position until the page has settled: scripts often add content after it loaded, which makes the
	 * page tall enough in the first place, or moves what is in view.
	 */
	function restoreScroll(x: number, y: number): void {
		const end = Date.now() + 3000;
		let loadedAt: number | undefined;
		let stopped = false;
		for (const type of ['wheel', 'keydown', 'pointerdown', 'touchstart']) {
			window.addEventListener(type, () => { stopped = true; }, { once: true, passive: true, capture: true });
		}
		const attempt = () => {
			if (stopped || Date.now() > end) {
				return;
			}
			const isThere = Math.abs(window.scrollY - y) <= 1 && Math.abs(window.scrollX - x) <= 1;
			if (!isThere) {
				window.scrollTo({ left: x, top: y, behavior: 'instant' });
			}
			if (document.readyState === 'complete') {
				loadedAt ??= Date.now();
			}
			if (!isThere || !loadedAt || Date.now() - loadedAt < 400) {
				setTimeout(attempt, 30);
			}
		};
		attempt();
	}

	// #endregion

	window.addEventListener('message', event => {
		if (event.source !== owner || event.origin !== ownerOrigin) {
			return;
		}
		event.stopImmediatePropagation();
		switch (event.data?.type) {
			case 'reload':
				post({ type: 'reloading' });
				location.reload(); // Keeps the scroll position
				break;
			case 'restoreScroll':
				restoreScroll(event.data.x, event.data.y);
				break;
		}
	});

	// The frame can only show files of the preview, so links to elsewhere are handed over
	window.addEventListener('click', event => {
		if (event.defaultPrevented || event.button !== 0) {
			return;
		}
		const link = event.composedPath().find((node): node is HTMLAnchorElement | SVGAElement =>
			/^a(rea)?$/i.test((node as Partial<Element>).tagName ?? '') && !!(node as HTMLAnchorElement).href);
		if (!link) {
			return;
		}
		const target = typeof link.target === 'string' ? link.target : link.target.baseVal;
		let url: URL;
		try {
			url = new URL(typeof link.href === 'string' ? link.href : link.href.baseVal, document.baseURI);
		} catch {
			return;
		}
		if (url.origin === location.origin) {
			if ((target && target !== '_self') || event.ctrlKey || event.metaKey || event.shiftKey) {
				event.preventDefault(); // There are no other windows here
				location.href = url.href;
			}
		} else if (/^(https?|mailto):$/.test(url.protocol)) {
			event.preventDefault();
			post({ type: 'openLink', url: url.href });
		}
	});

	window.addEventListener('keydown', event => {
		if (event.defaultPrevented || !event.isTrusted || !(event.ctrlKey || event.metaKey || event.key === 'F1')) {
			return;
		}
		post({
			type: 'key',
			key: event.key,
			code: event.code,
			keyCode: event.keyCode,
			ctrlKey: event.ctrlKey,
			shiftKey: event.shiftKey,
			altKey: event.altKey,
			metaKey: event.metaKey,
		});
	});

	document.addEventListener('securitypolicyviolation', event => {
		if (/^(https?|wss?)/.test(event.blockedURI) && !event.blockedURI.startsWith(location.origin)) {
			post({ type: 'blocked' });
		}
	});

	post({ type: 'ready', path: location.pathname + location.search });
})();
