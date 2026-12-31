# HTML Preview

**Notice:** This extension is bundled with the app. It can be disabled but not uninstalled.

Shows `.html` and `.htm` files, by default when they are opened, and reloads when they, or the local files they use, change on disk.

## How it works

The preview is a custom editor (`htmlPreview.editor`) whose webview only holds a frame, `preview-src/previewFrame.ts`. The page in that frame comes from a small web server in the extension (`src/previewServer.ts`), one for each tab:

- It listens on the loopback address only, on a random port and under a random host name that acts as the key.
- It only reads the workspace folder of the file, or the folder of the file if that is in no workspace folder. Links on disk that lead out of it are refused.
- A page does not share its origin with the webview, so it reaches neither the extension API nor the frame around it. Messages from the page can only: save a scroll position, press a few harmless shortcuts, and ask to open a link, which asks the user.
- Scripts of a page do not run until the user presses "Run Scripts" in its preview, since a page can be shown without having been asked for. The Content Security Policy of the server then only lets `preview-src/pageHelper.ts` run, and only loads files of the folder and styles, fonts, pictures and media from https addresses.
- After "Run Scripts", which counts for that file until the window closes or reloads, the page can use the internet, as in a browser, and its scripts can read the files of the folder.
- Without workspace trust, no scripts run at all.

Every file the page asks for is watched, also one that does not exist yet.

## As the default editor

`priority` in `package.json` makes the preview the default for these files. `src/vs/workbench/contrib/customEditor/browser/previewByDefault.ts` says when they open as text all the same. To always open them as text: `"workbench.editorAssociations": { "*.html": "default", "*.htm": "default" }`.

## Limits

- `alert`, `confirm`, `prompt`, popups, downloads and service workers do not work.
- `/file.css` is looked up in the workspace folder, as on a web server, not on the disk.
- `localStorage` starts empty each time the preview is opened.
- Without workspace trust, a reload goes back to the top of the page.
- Files are read from disk: unsaved changes do not show.

## Tests

`npm run test` in this folder, after `npm run compile`.
