import { BaseTransport } from './BaseTransport';
import { EventEmitter } from '../utils/events';
import type { FromExtensionWrapper, WebViewToExtensionMessage } from '@shared/messages';
import { vscodeApi } from '../vscodeApi';

/**
 * Transport of a Claude chat: the page runs in the webview of core's Claude chat editor.
 * - up:   `acquireVsCodeApi().postMessage(message)`; the editor sends it to the chat backend
 *         (AI CLI host) tagged with its chat id;
 * - down: the editor posts the `{ type: 'from-extension' }` wrapper into the page.
 */
export class VSCodeTransport extends BaseTransport {
    private readonly closedPromise: Promise<void>;

    override get closed(): Promise<void> {
        return this.closedPromise;
    }

    private handleMessage = (event: MessageEvent<FromExtensionWrapper>) => {
        // Only the editor posts into the page (core's webview relays it; its source is not a window here)
        const data = event.data;
        if (!data || data.type !== 'from-extension') {
            return;
        }
        this.fromHost.enqueue(data.message);
    };

    constructor(atMentionEvents: EventEmitter<string>, selectionChangedEvents: EventEmitter<any>) {
        super(atMentionEvents, selectionChangedEvents);

        window.addEventListener('message', this.handleMessage);

        this.closedPromise = new Promise(() => {
            /* resolved when extension disposes webview */
        });
    }

    protected send(message: WebViewToExtensionMessage): void {
        vscodeApi().postMessage(message);
    }

    override close(): void {
        window.removeEventListener('message', this.handleMessage);
        super.close();
    }
}
