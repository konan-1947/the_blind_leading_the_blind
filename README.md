<p align="center">
  <img alt="The Blind Leading the Blind" src="branding/icon.svg" width="160">
</p>

# The Blind Leading the Blind

A code editor built on VS Code (Code - OSS 1.143.1) for working with AI CLI agents.

- **No built-in Microsoft AI or online services:** Copilot, chat, language-model APIs, telemetry, surveys, experiments and Microsoft accounts are removed.
- **Extensions come from [Open VSX](https://open-vsx.org).**
- **AI CLI changes, built in:** a Cursor-like inline diff review for every file your AI CLI agent edits. See [ROADMAP.md](ROADMAP.md).

## AI CLI features

The *AI CLI Diff View* extension, rebuilt natively in the editor (CP14).

- **The editor area is the Agent panel.** One tab row holds terminals, Claude UI and OMP chats and files, styled like the extension's tab strip; tabs can be dragged and split into panes like any editor. A window that opens with no editor gets a terminal tab.
- **The "+" after the last tab:** a new terminal, a Claude UI chat, an OMP tab (experimental, `aiCli.omp.enabled`), or *Start an agent* with the CLIs found on `PATH` (Claude Code, Copilot, Codex, ...).
- **Native terminals:** terminal tabs are VS Code's own terminal editors and come back after a reload. A `claude` running in one becomes that tab's session.
- **Claude UI and OMP tabs:** Claude Code through the bundled Agent SDK, restored with the window. Each tab shows its session's state as a dot (working, needs you, done, error).
- **Files are native text editors** (Go to Definition, IntelliSense, errors, Ctrl+S) in both styles (`aiCli.agentMode.style`):
  - **Watch** (default): the lines an AI added are highlighted, the removed ones shown in red above them; a header names who changed the file, steps through the changes (↑ / ↓) and has *Mark Seen* and *Revert File*; while a session is writing the file it shows "X is changing this file".
  - **Review:** the same editor with *Accept* / *Reject* on each hunk. Keys: Ctrl+Y / Ctrl+N accept / reject the hunk, F7 / Shift+F7 next / previous hunk, Ctrl+Shift+Y / Ctrl+Shift+Z accept / revert the whole file, Alt+L / Alt+H next / previous pending file. See [docs/ai-cli/keybindings.md](docs/ai-cli/keybindings.md).
- **Pending changes:** files that Claude Code, OMP or any other CLI writes become *pending*, tied to the session that wrote them.
- **Right of the tabs:** *Split Right*, *Pending Files* (by session in Watch; *Accept All Changes* in Review), the button of the right side bar (files, search, source control) and *⋯*. The *⋯* menu has *Sessions* (focus, rename, close, send or wait for a result, mark seen), *Agent Settings* (terminal font, size, cursor and colours, Claude UI appearance, behaviour, file tracking), *Introduce* (shown once on first run) and *Split Down*. While the left side bar is hidden, *⋯* has a badge when sessions need you or finished unseen.
- **Sounds** when a session needs you or finishes (`aiCli.soundNotifications`).
- Settings are under `aiCli.*`. Settings, chat tabs and pending files from the old extension, and the chat tabs of the CP13 Agent page, are moved over the first time the app starts.
- **Alt in terminals and chats:** the AI CLIs use Alt shortcuts. To keep a lone Alt press from focusing the menu bar, set `"window.customMenuBarAltFocus": false` (also in *Agent Settings*).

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

See [LICENSE.txt](LICENSE.txt). There are two parts:

- **The project's own material** (the AI CLI features, branding, docs and changes to Code - OSS) is **view only**: you may read it, but not use, copy, modify, distribute or sell it, or use it commercially, without written permission. This is not an open-source license.
- **[Code - OSS](https://github.com/microsoft/vscode)**, which the editor is based on, stays under the MIT license. Copyright (c) Microsoft Corporation.

Third-party components keep their own licenses: [ThirdPartyNotices.txt](ThirdPartyNotices.txt).
