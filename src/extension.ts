import * as vscode from 'vscode';
import { SidebarProvider } from './sidebar/SidebarProvider';

export function activate(context: vscode.ExtensionContext): void {
  // ── Sidebar (WebviewView) ────────────────────────────────────────────────
  const sidebar = new SidebarProvider(context);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(SidebarProvider.viewId, sidebar, {
      webviewOptions: { retainContextWhenHidden: true }
    })
  );

  // ── Commands ─────────────────────────────────────────────────────────────
  // These are kept so keyboard shortcuts / command palette still work,
  // but users don't need to discover them — the sidebar handles everything.

  context.subscriptions.push(
    vscode.commands.registerCommand('observe.login', () => {
      // Reveal the sidebar so the user can see the login form
      vscode.commands.executeCommand('observeExplorer.focus');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('observe.logout', async () => {
      // Delegate to sidebar which owns auth state
      vscode.commands.executeCommand('observeExplorer.focus');
      vscode.window.showInformationMessage('Use the sign-out button in the Observe sidebar.');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('observe.refresh', () => {
      // No-op: sidebar is stateless — re-clicking a nav item refreshes the panel
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('observe.openOpal', () => {
      if (!sidebar.isLoggedIn()) {
        vscode.window.showWarningMessage('Please login via the Observe sidebar first.');
        vscode.commands.executeCommand('observeExplorer.focus');
        return;
      }
      const { openOpalPanel } = require('./panels/OpalPanel');
      openOpalPanel(context);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('observe.openResource', () => {
      vscode.commands.executeCommand('observeExplorer.focus');
    })
  );
}

export function deactivate(): void {
  // Nothing to clean up
}
