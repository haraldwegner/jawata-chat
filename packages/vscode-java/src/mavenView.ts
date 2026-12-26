import * as vscode from 'vscode';

import { mavenNodesOf, pomOf, type MavenNode } from './maven';

/** A line of the Maven view: a node of a pom.xml, or a pom.xml itself (a root, expanded when it has nodes). */
interface Element {
  node: MavenNode;
  root: boolean;
}

/** The Explorer's Maven view: each pom.xml of the window's folders, with the modules and dependencies it declares. */
export class MavenView implements vscode.TreeDataProvider<Element> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private roots: Promise<Element[]> | undefined;

  constructor(
    private readonly findPoms: () => Thenable<vscode.Uri[]>,
    private readonly read: (uri: vscode.Uri) => Thenable<string>,
  ) {}

  /** Forgets what was read and tells the tree to ask again. */
  refresh(): void {
    this.roots = undefined;
    this.changed.fire();
  }

  getChildren(element?: Element): Element[] | Thenable<Element[]> {
    if (!element) { return this.roots ??= this.load(); }
    return (element.node.children ?? []).map(node => ({ node, root: false }));
  }

  getTreeItem(element: Element): vscode.TreeItem {
    const hasNodes = (element.node.children?.length ?? 0) > 0;
    const state = !hasNodes
      ? vscode.TreeItemCollapsibleState.None
      : element.root ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed;
    const item = new vscode.TreeItem(element.node.label, state);
    item.description = element.node.description;
    return item;
  }

  private async load(): Promise<Element[]> {
    const uris = [...await this.findPoms()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return Promise.all(uris.map(uri => this.rootOf(uri)));
  }

  /** The root of one pom.xml: its artifact and version, with the nodes its text declares; a pom that cannot be read is a leaf saying so. */
  private async rootOf(uri: vscode.Uri): Promise<Element> {
    try {
      const summary = pomOf(await this.read(uri));
      const folder = uri.path.split('/').slice(-2)[0] ?? uri.path;
      return {
        root: true,
        node: { label: summary.artifactId || folder, description: summary.version, children: mavenNodesOf(summary) },
      };
    } catch (e) {
      return {
        root: true,
        node: { label: 'pom.xml could not be read', description: e instanceof Error ? e.message : String(e) },
      };
    }
  }
}
