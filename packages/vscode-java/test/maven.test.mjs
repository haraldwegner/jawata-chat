import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { pomOf, mavenNodesOf } = createRequire(import.meta.url)('../out/maven.js');

const pomWithDependencies = `<?xml version="1.0"?>
<project>
  <parent><groupId>org.parent</groupId><artifactId>parent</artifactId><version>1.0</version></parent>
  <modelVersion>4.0.0</modelVersion>
  <artifactId>app</artifactId>
  <packaging>jar</packaging>
  <dependencyManagement>
    <dependencies>
      <dependency><groupId>managed.g</groupId><artifactId>managed</artifactId><version>9</version></dependency>
    </dependencies>
  </dependencyManagement>
  <dependencies>
    <dependency><groupId>a.b</groupId><artifactId>one</artifactId><version>1.2</version></dependency>
    <dependency><groupId>c.d</groupId><artifactId>two</artifactId><scope>test</scope></dependency>
  </dependencies>
  <profiles>
    <profile>
      <dependencies>
        <dependency><groupId>p.q</groupId><artifactId>inprofile</artifactId></dependency>
      </dependencies>
    </profile>
  </profiles>
  <build>
    <plugins>
      <plugin>
        <dependencies>
          <dependency><groupId>b.x</groupId><artifactId>inplugin</artifactId></dependency>
        </dependencies>
      </plugin>
    </plugins>
  </build>
</project>`;

test('only the direct dependencies are listed, in order, with their versions and scopes', () => {
  const summary = pomOf(pomWithDependencies);
  assert.deepEqual(summary.dependencies, [
    { groupId: 'a.b', artifactId: 'one', version: '1.2' },
    { groupId: 'c.d', artifactId: 'two', scope: 'test' },
  ]);
});

test('the modules are listed in order and trimmed', () => {
  const pom = `<project><artifactId>agg</artifactId><packaging>pom</packaging>
    <modules>
      <module> core </module>
      <module>api</module>
    </modules></project>`;
  assert.deepEqual(pomOf(pom).modules, ['core', 'api']);
});

test('a commented-out dependency is not listed', () => {
  const pom = `<project><artifactId>app</artifactId>
    <dependencies>
      <!-- <dependency><groupId>x.y</groupId><artifactId>gone</artifactId></dependency> -->
      <dependency><groupId>a.b</groupId><artifactId>one</artifactId></dependency>
    </dependencies></project>`;
  assert.deepEqual(pomOf(pom).dependencies, [{ groupId: 'a.b', artifactId: 'one' }]);
});

test('groupId and version fall back to the parent when the project has none, and the project own win when present', () => {
  const withoutOwn = `<project><parent><groupId>org.parent</groupId><artifactId>parent</artifactId><version>1.0</version></parent><artifactId>app</artifactId></project>`;
  const summaryWithout = pomOf(withoutOwn);
  assert.equal(summaryWithout.groupId, 'org.parent');
  assert.equal(summaryWithout.version, '1.0');

  const withOwn = `<project><parent><groupId>org.parent</groupId><artifactId>parent</artifactId><version>1.0</version></parent><groupId>own.group</groupId><artifactId>app</artifactId><version>2.5</version></project>`;
  const summaryWith = pomOf(withOwn);
  assert.equal(summaryWith.groupId, 'own.group');
  assert.equal(summaryWith.version, '2.5');
});

test('packaging is read when written and absent when not', () => {
  assert.equal(pomOf(pomWithDependencies).packaging, 'jar');
  assert.equal(pomOf('<project><artifactId>app</artifactId></project>').packaging, undefined);
});

test('a property placeholder version stays as written', () => {
  const pom = `<project><artifactId>app</artifactId><version>\${revision}</version></project>`;
  assert.equal(pomOf(pom).version, '${revision}');
});

test('a text with no project element throws the exact message', () => {
  assert.throws(() => pomOf('<settings><mirrors/></settings>'), { name: 'Error', message: 'pom.xml: there is no <project> element' });
});

test('mavenNodesOf answers the dependency and module groups with their counts, labels and descriptions', () => {
  const summary = {
    modules: ['core'],
    dependencies: [
      { groupId: 'a.b', artifactId: 'one', version: '1.2', scope: 'test' },
      { groupId: 'c.d', artifactId: 'two' },
    ],
  };
  assert.deepEqual(mavenNodesOf(summary), [
    {
      label: 'Dependencies (2)',
      children: [
        { label: 'a.b:one', description: '1.2 test' },
        { label: 'c.d:two' },
      ],
    },
    { label: 'Modules (1)', children: [{ label: 'core' }] },
  ]);
});

test('mavenNodesOf of an empty summary answers both groups with zero and no children key', () => {
  assert.deepEqual(mavenNodesOf({ modules: [], dependencies: [] }), [
    { label: 'Dependencies (0)' },
    { label: 'Modules (0)' },
  ]);
});
