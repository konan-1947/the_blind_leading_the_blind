# Icon fonts

The app's icons are glyphs of Microsoft's codicon font. The ones that have a drawing in `svg/` are replaced in the
font itself, so every screen that uses them changes at once.

| File | What it is |
| --- | --- |
| `svg/<codicon-name>.svg` | our drawings, one per code point |
| `build_font.py` | puts the drawings into the fonts |
| `codicon.ttf` | generated: the workbench font. The build copies it to `src/vs/base/browser/ui/codicons/codicon/` |
| `original/codicon-chat.ttf` | the untouched font of the chat page, an older codicon version with extra glyphs |
| `../../ai-cli-ui/assets/codicons/codicon.ttf` | generated: the chat page font |

The generated fonts are committed, so building the app needs none of the tools below.

## Rebuild

After a change in `svg/`, or a new version of `@vscode/codicons`. The original workbench font is read from
`node_modules`; `--codicons <file>` takes it from elsewhere.

    python3 -m venv /tmp/icon-font
    /tmp/icon-font/bin/pip install fonttools==4.69.1 skia-pathops==0.9.2
    /tmp/icon-font/bin/python branding/icons/build_font.py

Commit both generated fonts. The script stops if a code point or a width changed, or a glyph without a drawing.

## Drawings

- The file name is the codicon id (`codiconsLibrary.ts`, or `codicon.css` of the chat page) without `codicon-`.
- `viewBox="0 0 24 24"`, `stroke="#000" stroke-width="1.6"`, round caps and joins, `fill="none"`. A filled part has
  `fill="#000" stroke="none"`. Only `path`, `circle`, `rect`, `line`, `polyline` and `g`; no transforms, masks or
  gradients.
- Names that are aliases of one code point need one file. Code points that share a glyph in the original, such as
  `source-control` and `git-branch`, change together unless each has its own file.
- The 24 grid is 18px on a 16px icon, so keep the ink between 2 and 22. Names that start with `chevron-` are 15px.

## License

The codicon font is by Microsoft, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), from
https://github.com/microsoft/vscode-codicons. **Changed here:** the glyphs named in `svg/` were redrawn; all others are
as in the original. `ThirdPartyNotices.txt` says so too.
