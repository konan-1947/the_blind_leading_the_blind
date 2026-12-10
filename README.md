<p align="center">
  <img alt="The Blind Leading the Blind" src="branding/icon.svg" width="160">
</p>

# The Blind Leading the Blind

A code editor built on VS Code (Code - OSS 1.143.1) for working with AI CLI agents.

- **No built-in Microsoft AI or online services:** Copilot, chat, language-model APIs, telemetry, surveys, experiments and Microsoft accounts are removed.
- **Extensions come from [Open VSX](https://open-vsx.org).**
- **AI CLI changes, built in:** a Cursor-like inline diff review for every file your AI CLI agent edits. See [ROADMAP.md](ROADMAP.md).

## AI CLI features

- **Pending changes:** files that Claude Code, OMP or any other CLI writes become *pending*. They open as an inline diff against the content before the AI touched them. Accept or reject each change (Ctrl+Y / Ctrl+N) or the whole file (Ctrl+Shift+Y / Ctrl+Shift+Z); go to the next or previous file with Alt+L / Alt+H. *View All AI Changes* shows every pending file in one multi-diff.
- **AI CLI view** (secondary side bar): *AI Changes* lists pending files with their line counts and the session that wrote them; *Sessions* lists Claude Code and OMP sessions with their state (working, needs you, done).
- **Agent mode:** keeps the agents (terminals, Claude chats, OMP tabs) in a locked editor group and opens files beside them. In the *Review* style changed files open as diffs; in the *Watch* style they open as plain editors.
- **Agent terminals:** the terminal's "+" menu and profiles start Claude Code, OMP and other CLIs.
- **Claude chat and OMP tabs:** graphical editors for Claude Code (through the bundled Agent SDK) and for OMP (off by default: `aiCli.omp.enabled`).
- **Sounds** when a session needs you or finishes (`aiCli.soundNotifications`).
- Settings are under `aiCli.*`. Settings, chat tabs and pending files from the old *AI CLI Diff View* extension are moved over the first time the app starts.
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
