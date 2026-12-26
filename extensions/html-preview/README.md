# HTML Preview

**Notice:** This extension is bundled with the app. It can be disabled but not uninstalled.

Shows `.html` and `.htm` files next to their source, and reloads when they, or the local files they use, change on disk.

## How it works

The preview is a custom editor (`htmlPreview.editor`) whose webview only holds a frame, `preview-src/previewFrame.ts`. The page in that frame comes from a small web server in the extension (`src/previewServer.ts`), one for each tab:

- It listens on the loopback address only, on a random port and under a random host name that acts as the key.
- It only reads the workspace folder of the file, or the folder of the file if that is in no workspace folder. Links on disk that lead out of it are refused.
- A page does not share its origin with the webview, so it reaches neither the extension API nor the frame around it. Messages from the page can only: save a scroll position, press a few harmless shortcuts, and ask to open a link, which asks the user.
- The content policy is a response header. By default it blocks everything that is not in the folder. "Allow External Content" lifts that for one tab, until the tab or the window is closed or reloaded.
- Without workspace trust, scripts do not run.

Every file the page asks for is watched, also one that does not exist yet.

## Limits

- `alert`, `confirm`, `prompt`, popups, downloads and service workers do not work.
- `/file.css` is looked up in the workspace folder, as on a web server, not on the disk.
- `localStorage` starts empty each time the preview is opened.
- WebRTC is only blocked for ordinary pages: a malicious one can still send data that way, since Chromium has no policy for it. Do not trust the block with a page that was made to steal.
- Without workspace trust, a reload goes back to the top of the page.
- Files are read from disk: unsaved changes do not show.

## Tests

`npm run test` in this folder, after `npm run compile`.
