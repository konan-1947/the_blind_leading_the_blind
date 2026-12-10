/**
 * The page's link to the Claude chat editor around it (core's webview): `acquireVsCodeApi()` may
 * only be called once per page, so every sender shares this one.
 */
type VsCodeApi = ReturnType<NonNullable<Window['acquireVsCodeApi']>>;

let api: VsCodeApi | undefined;

export function vscodeApi(): VsCodeApi {
  if (!api) {
    if (!window.acquireVsCodeApi) {
      throw new Error('Claude chat must run in its editor webview');
    }
    api = window.acquireVsCodeApi();
  }
  return api;
}

/** Messages posted to the page by its editor (the webview's own window). */
export function isFromEditor(event: MessageEvent): boolean {
  return event.source === null || event.source === window || event.source === window.parent;
}
