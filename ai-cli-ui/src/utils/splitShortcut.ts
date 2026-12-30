/** "Split into sub sessions": Cmd+Enter on macOS, Ctrl+Enter elsewhere */
const isMac = /mac/i.test(navigator.platform)

export const SPLIT_SHORTCUT = isMac ? 'Cmd+Enter' : 'Ctrl+Enter'
export const SPLIT_LABEL = 'Split into sub sessions'

export function isSplitShortcut(e: KeyboardEvent): boolean {
  const [main, other] = isMac ? [e.metaKey, e.ctrlKey] : [e.ctrlKey, e.metaKey]
  return e.key === 'Enter' && main && !other && !e.altKey && !e.shiftKey
}
