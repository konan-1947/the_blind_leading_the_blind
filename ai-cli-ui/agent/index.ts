/**
 * The old AI CLI Diff View extension's webview HTML code, bundled for core's renderer.
 * Files under src/ are copied verbatim from the extension (commit ec7d421); see README.md.
 */
export { configure, type AgentUiHost, type AgentUiUri } from './shims/host';
export { buildTerminalHtml } from './src/terminal/terminalHtml';
export { TERMINAL_THEMES } from './src/terminal/terminalThemes';
export {
  CLAUDE_UI_LIMITS, DEFAULT_CLAUDE_UI_APPEARANCE, DEFAULT_BURST_DETECTION_SETTINGS, DEFAULT_EXCLUSION_SETTINGS,
  DEFAULT_FILE_LIMIT_SETTINGS, DEFAULT_FOCUS_SETTINGS, DEFAULT_SETTINGS, DEFAULT_SOUND_NOTIFICATION_SETTINGS,
  MAX_FILE_LINES_CEILING, MAX_AUTO_OPEN_DIFFS_CEILING,
} from './src/terminal/terminalTypes';
export { findInstallableForPrimary, INSTALLABLE_FONTS } from './src/terminal/fontInstaller';
export { ICON_CLAWD_SVG, ICON_OMP_SVG, ICON_TERMINAL_SVG } from './src/terminal/brandIcons';
export { SCROLLBAR_CSS } from './src/util/scrollbarCss';
export { PENDING_TREE_CSS, renderPendingTree, renderPendingTreeGrouped, fileIconName, isSameFile } from './src/views/pendingTree';
export { SESSION_LIST_CSS, SESSION_LIST_CLIENT, renderSessionList, ago } from './src/sessions/sessionRowsHtml';
export { calculateHunks } from './src/diff/hunkCalculator';
export { detectLanguageId } from './src/diff/language';
export { buildDiffEditorHtml } from './diffEditorHtml';
