<p align="center">
  <img alt="The Blind Leading the Blind" src="branding/icon.svg" width="160">
</p>

# The Blind Leading the Blind

A code editor built on VS Code (Code - OSS 1.143.1) for working with AI CLI agents.

- **No built-in Microsoft AI or online services:** Copilot, chat, language-model APIs, telemetry, surveys, experiments and Microsoft accounts are removed.
- **Extensions come from [Open VSX](https://open-vsx.org).**
- **Planned:** a Cursor-like inline diff review for every file your AI CLI agent edits, built in (from the *AI CLI Diff View* extension). See [ROADMAP.md](ROADMAP.md).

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
