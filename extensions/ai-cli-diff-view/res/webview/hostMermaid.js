/*
 * Mermaid for the chat tabs (iframes of the terminal webview, see claudeFrame.js and
 * webview-ui/claude/src/utils/mermaid.ts): they call window.parent.aiCliPreviewMermaid.renderSvg.
 */
(function () {
  'use strict';

  let appliedTheme;
  let counter = 0;

  function mermaidTheme() {
    const classes = document.body.classList;
    return classes.contains('vscode-light') || classes.contains('vscode-high-contrast-light') ? 'default' : 'dark';
  }

  // Renders `source` to an SVG string. Rejects with the mermaid syntax error.
  // `theme` overrides the VS Code one: a Claude UI tab (an iframe of this
  // webview, see claudeFrame.js) can have its own colour preset.
  function renderSvg(source, theme) {
    return window.aiCliPreviewLibs.mermaid().then((mermaid) => {
      // Re-initialise when the theme changed since the last diagram.
      const wanted = theme || mermaidTheme();
      if (wanted !== appliedTheme) {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: wanted,
        });
        appliedTheme = wanted;
      }
      const id = 'ai-cli-mermaid-' + (counter += 1);
      // Without a host element mermaid draws its temp node in <body>, visible
      // below the content; give it an off-screen one instead.
      const scratch = document.createElement('div');
      scratch.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;';
      document.body.appendChild(scratch);
      return mermaid.render(id, source, scratch).then((result) => result.svg).finally(() => {
        // A failed render leaves its temp element behind.
        const leftover = document.getElementById('d' + id);
        if (leftover) leftover.remove();
        scratch.remove();
      });
    });
  }

  window.aiCliPreviewMermaid = { renderSvg };
}());
