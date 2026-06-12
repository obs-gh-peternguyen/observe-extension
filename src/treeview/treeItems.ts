import * as vscode from 'vscode';
import { isLoggedIn, getClient } from '../auth/authManager';

export type ResourceKind =
  | 'account'
  | 'datasets'
  | 'dataset'
  | 'monitors'
  | 'monitor'
  | 'alerts'
  | 'alert'
  | 'referenceTables'
  | 'referenceTable'
  | 'serviceAccounts'
  | 'serviceAccount'
  | 'queryFilters'
  | 'queryFilter'
  | 'opal'
  | 'section';

export class ObserveTreeItem extends vscode.TreeItem {
  constructor(
    public readonly label: string,
    public readonly kind: ResourceKind,
    public readonly resourceId: string | undefined,
    public readonly collapsibleState: vscode.TreeItemCollapsibleState,
    public readonly data?: unknown
  ) {
    super(label, collapsibleState);
    this.contextValue = kind;
    this.tooltip = label;

    switch (kind) {
      case 'account':
        this.iconPath = new vscode.ThemeIcon('account');
        this.command = { command: 'observe.openResource', title: 'Open', arguments: [this] };
        break;
      case 'datasets':
        this.iconPath = new vscode.ThemeIcon('database');
        break;
      case 'dataset':
        this.iconPath = new vscode.ThemeIcon('symbol-class');
        this.command = { command: 'observe.openResource', title: 'Open', arguments: [this] };
        break;
      case 'monitors':
        this.iconPath = new vscode.ThemeIcon('pulse');
        break;
      case 'monitor':
        this.iconPath = new vscode.ThemeIcon('bell');
        this.command = { command: 'observe.openResource', title: 'Open', arguments: [this] };
        break;
      case 'alerts':
        this.iconPath = new vscode.ThemeIcon('warning');
        break;
      case 'alert':
        this.iconPath = new vscode.ThemeIcon('error');
        this.command = { command: 'observe.openResource', title: 'Open', arguments: [this] };
        break;
      case 'referenceTables':
        this.iconPath = new vscode.ThemeIcon('table');
        break;
      case 'referenceTable':
        this.iconPath = new vscode.ThemeIcon('list-tree');
        this.command = { command: 'observe.openResource', title: 'Open', arguments: [this] };
        break;
      case 'serviceAccounts':
        this.iconPath = new vscode.ThemeIcon('person');
        break;
      case 'serviceAccount':
        this.iconPath = new vscode.ThemeIcon('person-add');
        this.command = { command: 'observe.openResource', title: 'Open', arguments: [this] };
        break;
      case 'queryFilters':
        this.iconPath = new vscode.ThemeIcon('filter');
        break;
      case 'queryFilter':
        this.iconPath = new vscode.ThemeIcon('search');
        this.command = { command: 'observe.openResource', title: 'Open', arguments: [this] };
        break;
      case 'opal':
        this.iconPath = new vscode.ThemeIcon('terminal');
        this.command = { command: 'observe.openOpal', title: 'Open OPAL Editor', arguments: [] };
        break;
      case 'section':
        this.iconPath = new vscode.ThemeIcon('folder');
        break;
    }
  }
}
