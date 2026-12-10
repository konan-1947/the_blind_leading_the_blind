<p align="center">
  <img alt="The Blind Leading the Blind" src="branding/icon.svg" width="160">
</p>

# The Blind Leading the Blind

A code editor built on VS Code (Code - OSS 1.143.1) for working with AI CLI agents.

- **No built-in Microsoft AI or online services:** Copilot, chat, language-model APIs, telemetry, surveys, experiments and Microsoft accounts are removed.
- **Extensions come from [Open VSX](https://open-vsx.org).**
- **AI CLI changes, built in:** a Cursor-like inline diff review for every file your AI CLI agent edits. See [ROADMAP.md](ROADMAP.md).

## AI CLI features

The UI of the old *AI CLI Diff View* extension, built into the app.

- **Agent mode, always on:** every window opens in Agent mode. The *Agent Terminal* panel fills the editor area with tabs for terminals, Claude Code chats and OMP; panes can be split. Files open beside it. Toggle it with *AI CLI: Toggle Agent Mode*.
- **Watch or Review** (`aiCli.agentMode.style`, default *Watch (view only)*): in Watch, changed files open as file tabs inside the panel; in Review, they open as diffs.
- **Pending changes:** files that Claude Code, OMP or any other CLI writes become *pending*. They show in *PENDING FILES* and in the panel's Pending overlay. The diff page (Monaco) lets you accept or reject each hunk (Ctrl+Y / Ctrl+N, F7 / Shift+F7) or the whole file (Ctrl+Shift+Y / Ctrl+Shift+Z); Alt+L / Alt+H go to the next or previous file.
- **Sessions menu:** Claude Code and OMP sessions with their state (working, needs you, done).
- **Claude chat and OMP tabs:** Claude Code through the bundled Agent SDK; OMP is off by default (`aiCli.omp.enabled`).
- **Sounds** when a session needs you or finishes (`aiCli.soundNotifications`).
- Settings are under `aiCli.*` and in the panel's Settings. Settings, chat tabs and pending files from the old extension are moved over the first time the app starts.
- **Alt in terminals and chats:** the AI CLIs use Alt shortcuts. To keep a lone Alt press from focusing the menu bar, set `"window.customMenuBarAltFocus": false`.

## Build and run from source

```bash
npm install
npm run electron   # downloads Electron and names the binary .build/electron/tbltb
npm run compile    # or: npm run watch
./scripts/code.sh
```

The command-line name is `tbltb`, user data lives in `~/.tbltb` and the URL scheme is `tbltb://`.

## Branding

App icons are generated from [branding/logo.svg](branding/logo.svg) (vectorised from [branding/original-logo.png](branding/original-logo.png)):

```bash
python3 branding/build_icons.py   # needs rsvg-convert and ImageMagick
```

## License

Based on [Code - OSS](https://github.com/microsoft/vscode), licensed under the [MIT](LICENSE.txt) license. Copyright (c) Microsoft Corporation.
