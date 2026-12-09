import * as vscode from 'vscode';
import { DiffManager } from './diff/diffManager';
import { UNKNOWN_SESSION, claudeSessionKey } from './diff/sessionKey';
import { getAgentModeStyle } from './util/agentModeStyle';
import { SessionMonitor } from './sessions/sessionMonitor';
import { SubSessionBroker } from './sessions/subSessions';
import { renameTabInteractive } from './sessions/tabActions';
import { TabLinks } from './sessions/tabLinks';
import { SessionRecaps } from './sessions/sessionRecap';
import { SessionTitles } from './sessions/sessionTitle';
import { ClaudeProcessSource } from './sessions/claudeProcessSource';
import { groupPendingBySession } from './sessions/sessionGroups';
import { buildSessionRows } from './sessions/sessionRows';
import { IAiRunner } from './runner/aiRunner';
import { registerGitCommitted } from './git/gitCommitted';
import { registerAllCommands } from './commands/commandsRegistry';
import { applyAltMenuFocus } from './commands/altMenuFocus';
import { AgentChangesPanel } from './views/agentChangesPanel';
import { TerminalPanelProvider } from './terminal/terminalPanel';
import { TerminalSessionStore } from './terminal/terminalSessions';
import { createClaudeUiBackend } from './claude/claudeUi';
import { coalesce } from './util/coalesce';
import { affectsAiCli, aiCliConfig, AiCliKey } from './util/aiCliConfig';

const LOG_PREFIX = '[ai-cli-diff-view]';
// Left by builds that ran Agent mode here: the showTabs setting they overwrote, and whether Agent
// mode was on. Core owns Agent mode now (contrib/aiCli/browser/agentMode); both are migrated once.
const AGENT_MODE_TABS_STATE_KEY = 'ai-cli-diff-view.agentMode.editorTabsState';
const AGENT_MODE_WAS_ACTIVE_KEY = 'ai-cli-diff-view.agentMode.wasActive';
const TABS_HEALED_KEY = 'ai-cli-diff-view.agentMode.tabsHealed';
type ShowTabsSetting = 'multiple' | 'single' | 'none';

interface AgentModeTabsState {
  target: vscode.ConfigurationTarget;
  value: ShowTabsSetting | undefined;
}

let diagnosticChannel: vscode.OutputChannel | undefined;

function debugLog(message: string): void {
  const line = `${LOG_PREFIX} ${new Date().toISOString()} ${message}`;
  console.log(line);
  diagnosticChannel?.appendLine(line);
}

function debugError(message: string, error?: unknown): void {
  const detail = error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : String(error ?? '');
  const line = `${LOG_PREFIX} ${new Date().toISOString()} ${message} ${detail}`;
  console.error(line, error ?? '');
  diagnosticChannel?.appendLine(line);
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  diagnosticChannel = vscode.window.createOutputChannel('AI CLI Diff View');
  context.subscriptions.push(diagnosticChannel);

  try {
    await activateExtension(context);
  } catch (error: unknown) {
    debugError('activate:failed', error);
    void vscode.window.showErrorMessage(
      `AI CLI Diff View failed to activate: ${error instanceof Error ? error.message : String(error)}`
    );
    throw error;
  }
}

async function activateExtension(context: vscode.ExtensionContext): Promise<void> {
  debugLog(`activate:start mode=${context.extensionMode} workspace=${vscode.workspace.workspaceFile?.fsPath ?? 'none'}`);

  void applyAltMenuFocus(context).catch((err: unknown) => debugError('activate:altMenuFocus failed', err));
  debugLog('activate:configuration initialized');

  // The pending state, the workspace and git watchers live in core (contrib/aiCli);
  // DiffManager mirrors the state for this extension's views.
  const diffManager       = new DiffManager(context);
  context.subscriptions.push(diffManager, registerGitCommitted(diffManager));
  await diffManager.start();
  let agentModeActive = false;
  /** Agent mode kiểu Watch (docs/superpowers/specs/2026-12-03-agent-mode-watch-design.md). */
  const watchActive = (): boolean => agentModeActive && getAgentModeStyle() === 'watch';
  debugLog('activate:core services constructed');



  let activeRunner: IAiRunner | undefined;
  let agentModePanel: vscode.WebviewPanel | undefined;
  let agentModeTerminal: TerminalPanelProvider | undefined;
  // Links between tabs (Sessions list: send a result, wait for a tab); made once the monitor exists
  let tabLinks: TabLinks | undefined;
  // Explorer only follows the active text editor, and agent mode hides those,
  // so select the file there explicitly and then hand focus back to the agent.
  const revealInExplorerKeepingFocus = async (filePath: string): Promise<void> => {
    try {
      await vscode.commands.executeCommand('revealInExplorer', vscode.Uri.file(filePath));
      agentModePanel?.reveal(undefined, false);
    } catch {
      // Explorer unavailable (e.g. file outside workspace); highlight sync is best-effort.
    }
  };
  const agentChangesPanel = new AgentChangesPanel(
    context.extensionUri,
    diffManager,
    (filePath) => {
      if (agentModeActive) {
        const opened = !!agentModeTerminal?.openPendingFileInAgent(filePath);
        if (opened && aiCliConfig().get<boolean>(AiCliKey.revealInExplorer, false)) {
          void revealInExplorerKeepingFocus(filePath);
        }
        return opened;
      }
      void diffManager.openDiff(filePath);
      return true;
    },
    {
      toggleDiff: () => agentModeTerminal?.toggleDiffPreview(),
      showIntroduce: () => { void vscode.commands.executeCommand('workbench.action.openWalkthrough', 'aiCli', false); },
      showSettings: () => agentModeTerminal?.showSettings(),
      toggleAgentMode: () => { void vscode.commands.executeCommand('aiCli.toggleAgentMode'); },
    },
    (metadata) => (watchActive() ? groupPendingBySession(metadata, diffManager, sessionMonitor) : undefined),
    (key) => { void diffManager.markSeen(diffManager.pendingFilesOf(key)); },
    {
      rows: (metadata) => buildSessionRows(sessionMonitor, diffManager, metadata, terminalSessions.layout, tabLinks && ((id) => tabLinks!.waitsFor(id))),
      isWatch: () => watchActive(),
      currentTabId: () => terminalSessions.activeId,
      focusTab: (tabId) => {
        terminalSessions.activate(tabId);
        agentModePanel?.reveal(undefined, false);
      },
      openFiles: (key) => { void agentModeTerminal?.openSessionFiles(key); },
      renameTab: (tabId) => { void renameTabInteractive(terminalSessions, tabId); },
      closeTab: (tabId) => terminalSessions.close(tabId),
      sendResult: (from, to) => { tabLinks?.sendResult(from, to); },
      wait: (source, target) => { tabLinks?.wait(source, target); },
      unwait: (source, target) => { tabLinks?.unwait(source, target); },
    },
  );
  context.subscriptions.push(
    agentChangesPanel,
    vscode.window.registerWebviewViewProvider(AgentChangesPanel.viewType, agentChangesPanel),
  );

  context.subscriptions.push(
    { dispose: () => activeRunner?.cancel?.() }
  );

  const restoreStaleAgentModeTabs = async (): Promise<void> => {
    const staleState = context.workspaceState.get<AgentModeTabsState>(AGENT_MODE_TABS_STATE_KEY);
    if (staleState) {
      await vscode.workspace.getConfiguration('workbench.editor').update(
        'showTabs',
        staleState.value,
        staleState.target
      );
      await context.workspaceState.update(AGENT_MODE_TABS_STATE_KEY, undefined);
      debugLog('agent-mode:stale editor tabs restored after reload');
      return;
    }

    // Older Agent Mode builds could leave showTabs set to none without a
    // recoverable snapshot: put the tabs back, once (none may be the user's own choice later).
    if (context.globalState.get<boolean>(TABS_HEALED_KEY)) {
      return;
    }
    await context.globalState.update(TABS_HEALED_KEY, true);
    const editorConfig = vscode.workspace.getConfiguration('workbench.editor');
    if (editorConfig.get<ShowTabsSetting>('showTabs') === 'none') {
      const hasWorkspace = Boolean(
        vscode.workspace.workspaceFile || vscode.workspace.workspaceFolders?.length
      );
      const target = hasWorkspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
      await editorConfig.update('showTabs', 'multiple', target);
      debugLog('agent-mode:recovered hidden editor tabs outside Agent Mode');
    }
  };

  await restoreStaleAgentModeTabs();

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (affectsAiCli(e, 'agentModeStyle')) {
        agentModeTerminal?.refreshAgentStyle();
        agentChangesPanel.resetPageForStyle();
        agentChangesPanel.scheduleRefresh();
      }
      if (e.affectsConfiguration('ai-cli-diff-view.preventAltMenuFocus')) {
        void applyAltMenuFocus(context).catch((err: unknown) => debugError('altMenuFocus failed', err));
      }
    })
  );

  // Shells outlive the webviews showing them: the side bar view is disposed when
  // hidden by its `when` clause, and Agent mode swaps in a panel of its own.
  const terminalSessions = new TerminalSessionStore();
  // OMP tabs: omp does not wait for this before writing, so take the watcher's
  // baseline (synchronous) rather than reading the disk, which may already hold
  // the new content. Once the file is written, only a known baseline is a
  // before-image; otherwise the watcher's own detection handles the write.
  terminalSessions.ompBeforeWrite = (filePath, alreadyWritten, tabId) => {
    void diffManager.snapshotBefore(filePath, tabId, alreadyWritten);
  };
  // Chat tabs (Claude UI, OMP) of the previous window come back with their conversations
  terminalSessions.restoreChats(context.workspaceState);
  // Claude UI tabs (uic chat app): one backend shared by the side bar view and the
  // Agent mode panel. Give every file Claude is about to write a baseline, so the
  // diff that opens afterwards compares against the state before the edit.
  const claudeUi = createClaudeUiBackend(
    context,
    (filePath, { sessionId }) => {
      // Attribution: the tab owning this conversation; a tab whose session id is not
      // known yet gets a temporary key, renamed by onTabSession below.
      const tabId = sessionId ? terminalSessions.claudeTabForSession(sessionId)?.tabId : undefined;
      return diffManager.snapshotBefore(filePath, tabId ?? (sessionId ? claudeSessionKey(sessionId) : UNKNOWN_SESSION));
    },
    (filePath) => diffManager.notifyPendingContentChanged(filePath),
    // The tabs tools: session_spawn (a sub session in its own Claude UI tab) and the sub sessions'
    // mailbox (send_to_parent / call_parent / read_sub_sessions), src/sessions/subSessions.ts
    (webViews) => {
      const broker = new SubSessionBroker(terminalSessions, webViews, context.workspaceState);
      context.subscriptions.push(broker);
      return broker;
    },
  );
  context.subscriptions.push(
    claudeUi,
    claudeUi.webViews.onTabRequest((request) => {
      if (request.kind === 'rename' && request.title !== undefined) {
        // A sub session keeps the title Claude gave it (session_spawn), not its first prompt
        // nor does a tab the user renamed
        if (!terminalSessions.parentOf(request.tabId) && !terminalSessions.userTitleOf(request.tabId)) {
          terminalSessions.setClaudeTitle(request.tabId, request.title);
        }
      } else if (request.kind === 'new') {
        terminalSessions.createClaude(80, 24, undefined, {
          forkOf: request.forkOf,
          initialPrompt: request.initialPrompt,
        });
        // `/fork <prompt>` runs the copy in the background, as the CLI does:
        // the user keeps working in the tab that forked
        if (request.forkOf && request.initialPrompt && request.tabId) {
          terminalSessions.activate(request.tabId);
        }
      } else if (request.kind === 'focus') {
        terminalSessions.activate(request.tabId);
      }
    }),
    claudeUi.webViews.onTabSession(({ tabId, sessionId }) => {
      terminalSessions.setClaudeSession(tabId, sessionId);
      diffManager.renameSessionKey(claudeSessionKey(sessionId), tabId);
    }),
    terminalSessions.onClosed((id) => claudeUi.webViews.releaseTab(id)),
  );
  // "Already open in another tab" goes by the store: it keeps a tab's
  // conversation while the tab's iframe is gone.
  claudeUi.webViews.setSessionOwnerLookup((sessionId, exceptTabId) =>
    terminalSessions.claudeTabForSession(sessionId, exceptTabId));
  // Sessions menu + Agent mode kiểu Watch: what each agent tab is doing, who wrote which file,
  // and when a session's changes count as seen (a message sent while it was idle).
  const sessionMonitor = new SessionMonitor(terminalSessions);
  tabLinks = new TabLinks(terminalSessions, claudeUi.webViews, sessionMonitor, diffManager);
  context.subscriptions.push(tabLinks, tabLinks.onDidChange(() => agentChangesPanel.scheduleRefresh()));
  context.subscriptions.push(
    sessionMonitor,
    claudeUi.webViews.onTabActivity(({ tabId, dir, message }) => sessionMonitor.onClaudeUi(tabId, dir, message)),
    new ClaudeProcessSource(sessionMonitor, terminalSessions, (filePath, key, at) => diffManager.reattributeWrite(filePath, key, at)),
    // Idle line of a session card: the CLI's /recap of the turn that just ended
    new SessionRecaps(sessionMonitor, context.extensionPath, debugLog),
    // Claude UI tab name: Haiku's title for the first prompt, as the TUI names its sessions
    new SessionTitles(sessionMonitor, terminalSessions, context.extensionPath, debugLog),
    diffManager.onDidChangeAttribution(() => agentChangesPanel.scheduleRefresh()),
    sessionMonitor.onDidChange(() => {
      // Core attributes writes of an unknown writer to the only busy session.
      diffManager.setSessions(sessionMonitor.sessionStates());
      agentChangesPanel.scheduleRefresh();
    }),
    terminalSessions.onActiveChanged(() => agentChangesPanel.scheduleRefresh()),
    sessionMonitor.onSeen(({ key, at }) => {
      if (!watchActive()) { return; }
      void diffManager.markSeen(diffManager.pendingFilesWrittenBefore(key, at));
    }),
  );
  const terminalPanel = new TerminalPanelProvider(context, diffManager, terminalSessions, claudeUi, sessionMonitor, tabLinks);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      TerminalPanelProvider.viewType,
      terminalPanel,
      { webviewOptions: { retainContextWhenHidden: true } }
    ),
    { dispose: () => terminalPanel.dispose() },
    terminalSessions
  );
  debugLog('activate:terminal webview provider registered');

  const openAgentTerminal = (): void => {
    if (agentModePanel) {
      agentModePanel.reveal(vscode.ViewColumn.Active);
      return;
    }

    const terminal = new TerminalPanelProvider(context, diffManager, terminalSessions, claudeUi, sessionMonitor, tabLinks);
    const panel = terminal.openWebviewPanel();
    agentModeTerminal = terminal;
    agentModePanel = panel;
    terminal.setAgentMode(true);
    terminal.focusTerminal();
    context.subscriptions.push(
      terminal.onDidChangePreviewActiveFile((filePath) => {
        if (agentModeActive && agentModeTerminal === terminal) {
          agentChangesPanel.setActiveFile(filePath);
        }
      }),
      terminal.onDidChangePreviewVisibility((open) => {
        if (agentModeActive && agentModeTerminal === terminal) {
          agentChangesPanel.setPreviewOpen(open);
        }
      }),
    );
    debugLog('agent-mode:central terminal panel created');

    panel.onDidDispose(() => {
      if (agentModePanel !== panel) {
        return;
      }
      agentModePanel = undefined;
      agentModeTerminal = undefined;
      // Core ends Agent mode when the user closes this panel (not when the window closes).
      debugLog('agent-mode:central terminal panel disposed');
    }, null, context.subscriptions);
  };

  // Core owns Agent mode (state, layout, restore on launch); this follows it with the agent panel.
  function applyAgentMode(active: boolean): void {
    if (active === agentModeActive) {
      if (active && !agentModePanel) { openAgentTerminal(); }
      return;
    }
    agentModeActive = active;
    agentChangesPanel.setAgentMode(active);
    if (active) {
      openAgentTerminal();
      debugLog('agent-mode:enabled');
      return;
    }
    const panel = agentModePanel;
    const centralTerminal = agentModeTerminal;
    agentModePanel = undefined;
    agentModeTerminal = undefined;
    if (panel) {
      panel.dispose();
    } else {
      centralTerminal?.dispose();
    }
    terminalPanel.setAgentMode(false);
    terminalPanel.focusTerminal();
    debugLog('agent-mode:disabled');
  }

  const MOVED_RIGHT_KEY = 'ai-cli-diff-view.terminal.movedToRight';
  if (!context.globalState.get<boolean>(MOVED_RIGHT_KEY)) {
    void context.globalState.update(MOVED_RIGHT_KEY, true);
    setTimeout(() => {
      void (async () => {
        try {
          await vscode.commands.executeCommand('ai-cli-diff-view.terminal.focus');
          await vscode.commands.executeCommand('workbench.action.moveView', {
            viewId: TerminalPanelProvider.viewType,
            destinationId: 'workbench.view.auxiliarybar',
          });
        } catch {
          // Best-effort; if API changes, user can drag panel manually.
        }
      })();
    }, 1500);
  }

  registerAllCommands({
    diffManager,
    context,
    getRunner: () => activeRunner,
    setRunner: (r) => { activeRunner = r; },
    openPendingFileInAgent: (filePath) => (
      agentModeActive && !!agentModeTerminal?.openPendingFileInAgent(filePath)
    ),
  });
  debugLog('activate:standard commands registered');

  context.subscriptions.push(
    vscode.commands.registerCommand('ai-cli-diff-view.nextFile', () => vscode.commands.executeCommand('aiCli.nextFile')),
    vscode.commands.registerCommand('ai-cli-diff-view.prevFile', () => vscode.commands.executeCommand('aiCli.previousFile')),
    vscode.commands.registerCommand('ai-cli-diff-view.focusAgentTerminal', () => {
      if (!agentModeActive || !agentModeTerminal) {
        return;
      }
      agentModeTerminal.focusTerminal();
    }),
    vscode.commands.registerCommand('ai-cli-diff-view._onDidChangeAgentMode', (active: unknown) => applyAgentMode(active === true)),
  );
  debugLog('activate:agent-mode command registered');

  context.subscriptions.push(
    vscode.window.onDidChangeWindowState((state) => {
      terminalPanel.noteWindowFocus(state.focused);
      agentModeTerminal?.noteWindowFocus(state.focused);
      if (!state.focused) {
        return;
      }
      if (agentModeActive) {
        if (agentModeTerminal?.wasTerminalFocused()) {
          agentModeTerminal.restoreTerminalFocus();
        }
      } else if (terminalPanel.wasTerminalFocused()) {
        terminalPanel.focusTerminal();
      }
    })
  );

  function updatePendingContext(): void {
    const hasPending = diffManager.getPendingFiles().length > 0;
    void vscode.commands.executeCommand('setContext', 'ai-cli-diff-view.hasPendingDiff', hasPending);
  }

  // Diff changes come in bursts (an agent writing many files):
  // update the context key once per burst instead of once per event.
  const pendingContextSoon = coalesce(updatePendingContext);
  context.subscriptions.push(
    { dispose: () => pendingContextSoon.dispose() },
    diffManager.onDidChangeDiffs(() => pendingContextSoon.schedule())
  );

  if (context.workspaceState.get<boolean>(AGENT_MODE_WAS_ACTIVE_KEY) !== undefined) {
    const wasActive = context.workspaceState.get<boolean>(AGENT_MODE_WAS_ACTIVE_KEY);
    await context.workspaceState.update(AGENT_MODE_WAS_ACTIVE_KEY, undefined);
    if (wasActive) {
      debugLog('agent-mode:restoring the state of an older build');
      await vscode.commands.executeCommand('aiCli.enterAgentMode');
    }
  }
  // Core may have restored Agent mode before this extension activated.
  applyAgentMode((await vscode.commands.executeCommand<boolean>('_aiCli.agentModeActive')) === true);
  debugLog('activate:complete');
}

export function deactivate(): void {
  // Nothing to restore: Agent mode no longer writes settings.
}
