/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { asWebviewUri, webviewGenericCspSource } from '../../../webview/common/webview.js';

/** Message key (and style element id) of the `aiCli.claude.chat.*` style sheet sent to a page */
export const APPEARANCE_MESSAGE = 'aiCliAppearance';

/** The page of the chat app (built into `media`), on the page `bootstrap` names */
export function claudeUiHtml(media: URI, bootstrap: object, appearanceCss: string): string {
	const nonce = generateUuid();
	const resource = (name: string) => asWebviewUri(joinPath(media, name)).toString(true);
	// `<` escaped so the JSON cannot end the script element
	const boot = JSON.stringify(bootstrap).replace(/</g, '\\u003c');
	const csp = [
		`default-src 'none'`,
		`script-src 'nonce-${nonce}' ${webviewGenericCspSource}`,
		`style-src 'unsafe-inline' ${webviewGenericCspSource}`,
		`font-src data: ${webviewGenericCspSource}`,
		`img-src data: blob: ${webviewGenericCspSource}`,
	].join('; ');
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${resource('style.css')}">
<style id="${APPEARANCE_MESSAGE}">${appearanceCss}</style>
<script nonce="${nonce}">window.UIC_BOOTSTRAP = ${boot};
window.addEventListener('message', e => { const css = e.data && e.data.${APPEARANCE_MESSAGE}; if (typeof css === 'string') { document.getElementById('${APPEARANCE_MESSAGE}').textContent = css; } });</script>
</head>
<body>
<div id="app"></div>
<script type="module" nonce="${nonce}" src="${resource('main.js')}"></script>
</body>
</html>`;
}
