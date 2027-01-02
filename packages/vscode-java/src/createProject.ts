import { dirname, join } from 'node:path';

export interface ProjectSpec { groupId: string; artifactId: string; version: string; javaVersion: string }

interface ProjectFile { path: string; content: string }

export interface FolderPort {
  list(folder: string): Promise<string[] | undefined>;
  makeDir(folder: string): Promise<void>;
  writeFile(file: string, content: string): Promise<void>;
}

const GROUP_ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;
const ARTIFACT_ID = /^[a-zA-Z][a-zA-Z0-9._-]*$/;
const JAVA_VERSION = /^[0-9]{1,2}$/;

export function problemWithSpec(spec: ProjectSpec): string | undefined {
  if (!GROUP_ID.test(spec.groupId)) {return 'The group id must be lower-case words separated by dots, for example com.example.';}
  if (!ARTIFACT_ID.test(spec.artifactId)) {return 'The artifact id must start with a letter and hold only letters, digits, dots, dashes and underscores.';}
  if (spec.version === '' || /\s/.test(spec.version)) {return 'The version must not be empty or hold spaces.';}
  if (!JAVA_VERSION.test(spec.javaVersion) || Number(spec.javaVersion) < 8) {return 'The Java version must be a number from 8 up.';}
  return undefined;
}

export function projectFilesOf(spec: ProjectSpec): ProjectFile[] {
  const packageFolder = spec.groupId.split('.').join('/');
  const pom = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<project xmlns="http://maven.apache.org/POM/4.0.0">',
    '  <modelVersion>4.0.0</modelVersion>',
    `  <groupId>${spec.groupId}</groupId>`,
    `  <artifactId>${spec.artifactId}</artifactId>`,
    `  <version>${spec.version}</version>`,
    '  <packaging>jar</packaging>',
    '  <properties>',
    `    <maven.compiler.release>${spec.javaVersion}</maven.compiler.release>`,
    '    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>',
    '  </properties>',
    '</project>',
    '',
  ].join('\n');
  const app = [
    `package ${spec.groupId};`,
    '',
    'public class App {',
    '    public static void main(String[] args) {',
    `        System.out.println("Hello from ${spec.artifactId}");`,
    '    }',
    '}',
    '',
  ].join('\n');
  return [
    { path: 'pom.xml', content: pom },
    { path: `src/main/java/${packageFolder}/App.java`, content: app },
    { path: '.gitignore', content: 'target/\n' },
  ];
}

export async function writeProject(folder: string, spec: ProjectSpec, port: FolderPort): Promise<string[]> {
  const problem = problemWithSpec(spec);
  if (problem !== undefined) {throw new Error(problem);}
  const existing = await port.list(folder);
  if (existing !== undefined && existing.length > 0) {throw new Error(`createProject: the folder ${folder} is not empty`);}
  await port.makeDir(folder);
  const written: string[] = [];
  for (const file of projectFilesOf(spec)) {
    const target = join(folder, file.path);
    await port.makeDir(dirname(target));
    await port.writeFile(target, file.content);
    written.push(target);
  }
  return written;
}
