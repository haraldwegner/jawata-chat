interface PomDependency { groupId: string; artifactId: string; version?: string; scope?: string }

export interface PomSummary { groupId?: string; artifactId?: string; version?: string; packaging?: string; modules: string[]; dependencies: PomDependency[] }

interface XmlNode { name: string; children: XmlNode[]; text: string }

// A small element tree: comments are dropped, and each element's text is what lies between its tags, trimmed.
function treeOf(xml: string): XmlNode[] {
  const clean = xml.replace(/<!--[\s\S]*?-->/g, '');
  const top: XmlNode[] = [];
  const open: { node: XmlNode; start: number }[] = [];
  const tag = /<(\/?)([A-Za-z_][\w.:-]*)[^>]*?(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = tag.exec(clean))) {
    const [whole, closing, name, selfClosing] = match;
    if (closing) {
      const done = open.pop();
      if (done) {done.node.text = clean.slice(done.start, match.index).trim();}
    } else {
      const node: XmlNode = { name, children: [], text: '' };
      const parent = open[open.length - 1];
      (parent ? parent.node.children : top).push(node);
      if (!selfClosing) {open.push({ node, start: match.index + whole.length });}
    }
  }
  return top;
}

function childNamed(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node?.children.find(child => child.name === name);
}

function textOf(node: XmlNode | undefined, name: string): string | undefined {
  return childNamed(node, name)?.text;
}

export function pomOf(text: string): PomSummary {
  const project = treeOf(text).find(node => node.name === 'project');
  if (!project) {throw new Error('pom.xml: there is no <project> element');}
  const parent = childNamed(project, 'parent');
  const summary: PomSummary = { modules: [], dependencies: [] };
  const groupId = textOf(project, 'groupId') ?? textOf(parent, 'groupId');
  const artifactId = textOf(project, 'artifactId');
  const version = textOf(project, 'version') ?? textOf(parent, 'version');
  const packaging = textOf(project, 'packaging');
  if (groupId !== undefined) {summary.groupId = groupId;}
  if (artifactId !== undefined) {summary.artifactId = artifactId;}
  if (version !== undefined) {summary.version = version;}
  if (packaging !== undefined) {summary.packaging = packaging;}
  summary.modules = (childNamed(project, 'modules')?.children ?? [])
    .filter(node => node.name === 'module')
    .map(node => node.text);
  summary.dependencies = (childNamed(project, 'dependencies')?.children ?? [])
    .filter(node => node.name === 'dependency')
    .map(node => {
      const dependency: PomDependency = { groupId: textOf(node, 'groupId') ?? '', artifactId: textOf(node, 'artifactId') ?? '' };
      const depVersion = textOf(node, 'version');
      const scope = textOf(node, 'scope');
      if (depVersion !== undefined) {dependency.version = depVersion;}
      if (scope !== undefined) {dependency.scope = scope;}
      return dependency;
    });
  return summary;
}

export interface MavenNode { label: string; description?: string; children?: MavenNode[] }

export function mavenNodesOf(summary: PomSummary): MavenNode[] {
  const dependencies: MavenNode[] = summary.dependencies.map(dependency => {
    const node: MavenNode = { label: `${dependency.groupId}:${dependency.artifactId}` };
    const detail = [dependency.version, dependency.scope].filter(part => part !== undefined).join(' ');
    if (detail !== '') {node.description = detail;}
    return node;
  });
  const modules: MavenNode[] = summary.modules.map(module => ({ label: module }));
  const group = (label: string, children: MavenNode[]): MavenNode =>
    children.length > 0 ? { label, children } : { label };
  return [
    group(`Dependencies (${dependencies.length})`, dependencies),
    group(`Modules (${modules.length})`, modules),
  ];
}
