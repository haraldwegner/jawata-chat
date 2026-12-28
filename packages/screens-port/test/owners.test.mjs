// Every row of PORT_CALLS carries a kind and the owner that answers it (the owner table of 28l S3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as port from '../dist/index.js';

const OWNERS = ['engine', 'manager', 'host'];
const rows = Object.entries(port.PORT_CALLS);

// The owner of every row of PORT_CALLS: the 57 calls of tauri.ts plus conversationBrains, openDialog, saveDialog, version and theme.
const OWNER_TABLE = {
  // manager (46)
  getDashboard: 'manager', addProject: 'manager', setProjectWorkspace: 'manager', renameWorkspace: 'manager',
  setWorkspaceMaxHeap: 'manager', setWorkspacePlansFolder: 'manager', setWorkspaceDebuggable: 'manager',
  deleteWorkspace: 'manager', renameProject: 'manager', deleteProject: 'manager', startAllRuntimes: 'manager',
  stopAllRuntimes: 'manager', reloadAllRuntimes: 'manager', deleteAllProjects: 'manager',
  discoverWorkspaceProjects: 'manager', scanFolderForProjects: 'manager', importWorkspaceProjects: 'manager',
  updateSettings: 'manager', permissionsView: 'manager', savePermissions: 'manager',
  redetectMcpClientPaths: 'manager', downloadOrUpdateJawata: 'manager', startRuntime: 'manager', stopRuntime: 'manager',
  getRuntimeStatus: 'manager', getServicesInventory: 'manager', cleanLogs: 'manager', cleanWorkspaces: 'manager',
  cleanGeneratedData: 'manager', probeServices: 'manager', deployToAgents: 'manager', deploySeats: 'manager',
  workspaceReadability: 'manager', eclipseWorkspaces: 'manager', forgetEclipseWorkspace: 'manager',
  workflowView: 'manager', editorUpdatePrompts: 'manager', answerEditorUpdate: 'manager',
  resolutionStatus: 'manager', engineVersions: 'manager',
  javaStatus: 'manager', licenseStatus: 'manager', languageVerticals: 'manager', clangdCheck: 'manager',
  startWorkspaces: 'manager', fleetStartRunning: 'manager',
  // engine (13)
  knowledgeStatus: 'engine', experienceVerb: 'engine', fieldStatus: 'engine',
  fieldSetSilence: 'engine', brainProbe: 'engine', conversationModels: 'engine', seatsView: 'engine',
  brainsStatus: 'engine', brainConnect: 'engine', seatChange: 'engine',
  seatConfigSave: 'engine', seatConfigApply: 'engine', conversationBrains: 'engine',
  // host (14)
  startupProblem: 'host', setAutostartOnBoot: 'host', getQuitPromptContext: 'host', performQuitAction: 'host',
  editorTheme: 'host', openDialog: 'host', saveDialog: 'host', version: 'host', theme: 'host',
  adapterInstall: 'host', ideUpdate: 'host', studioInstall: 'host',
  readDocument: 'host', writeDocument: 'host',
};

// The 57 calls of tauri.ts, plus the five named on the port that are not among them.
const NAMES_57 = [
  'startupProblem', 'getDashboard', 'addProject', 'setProjectWorkspace', 'renameWorkspace', 'setWorkspaceMaxHeap',
  'setWorkspacePlansFolder', 'setWorkspaceDebuggable', 'deleteWorkspace', 'renameProject', 'deleteProject',
  'startAllRuntimes', 'stopAllRuntimes', 'reloadAllRuntimes', 'deleteAllProjects', 'discoverWorkspaceProjects',
  'scanFolderForProjects', 'importWorkspaceProjects', 'updateSettings', 'permissionsView', 'savePermissions',
  'knowledgeStatus', 'experienceVerb', 'setAutostartOnBoot', 'redetectMcpClientPaths', 'downloadOrUpdateJawata',
  'startRuntime', 'stopRuntime', 'getRuntimeStatus', 'getServicesInventory', 'cleanLogs', 'cleanWorkspaces',
  'cleanGeneratedData', 'probeServices', 'deployToAgents', 'deploySeats', 'getQuitPromptContext', 'performQuitAction',
  'workspaceReadability', 'eclipseWorkspaces', 'forgetEclipseWorkspace', 'resolutionStatus', 'fieldStatus',
  'fieldSetSilence', 'brainProbe', 'conversationModels', 'editorTheme', 'seatsView', 'brainsStatus', 'engineVersions',
  'brainConnect', 'seatChange', 'seatConfigSave', 'seatConfigApply', 'workflowView', 'editorUpdatePrompts',
  'answerEditorUpdate',
];

test('every PORT_CALLS row has a kind that is at-once or promise', () => {
  for (const [name, row] of rows) {
    assert.ok(row.kind === 'at-once' || row.kind === 'promise', `${name} has kind ${row.kind}`);
  }
});

test('every PORT_CALLS row has an owner that is engine, manager or host', () => {
  for (const [name, row] of rows) {
    assert.ok(OWNERS.includes(row.owner), `${name} has owner ${row.owner}`);
  }
});

test('the 17 existing rows carry exactly the owners of the table', () => {
  const existing = ['knowledgeStatus', 'experienceVerb', 'updateSettings', 'resolutionStatus', 'fieldStatus', 'fieldSetSilence',
    'seatsView', 'seatChange', 'workflowView', 'brainsStatus', 'brainProbe', 'conversationBrains', 'conversationModels',
    'openDialog', 'saveDialog', 'version', 'theme'];
  const owners = Object.fromEntries(rows.filter(([name]) => existing.includes(name)).map(([name, row]) => [name, row.owner]));
  assert.deepEqual(owners, Object.fromEntries(existing.map((name) => [name, OWNER_TABLE[name]])));
});

test('theme is the only PORT_CALLS row of kind at-once', () => {
  const atOnce = rows.filter(([, row]) => row.kind === 'at-once').map(([name]) => name);
  assert.deepEqual(atOnce, ['theme']);
});

test('PORT_CALLS has exactly 73 rows', () => {
  assert.equal(rows.length, 73);
});

test('the rows per owner are manager 46, engine 13, host 14', () => {
  const count = (owner) => rows.filter(([, row]) => row.owner === owner).length;
  assert.deepEqual({ manager: count('manager'), engine: count('engine'), host: count('host') }, { manager: 46, engine: 13, host: 14 });
});

test('the whole map of name to owner equals the table', () => {
  assert.deepEqual(Object.fromEntries(rows.map(([name, row]) => [name, row.owner])), OWNER_TABLE);
});

test('every one of the 57 names is a row of PORT_CALLS', () => {
  const missing = NAMES_57.filter((name) => !(name in port.PORT_CALLS));
  assert.deepEqual(missing, []);
});

test('studioInstall is a PORT_CALLS row of kind promise owned by host', () => {
  assert.deepEqual(port.PORT_CALLS.studioInstall, { kind: 'promise', owner: 'host' });
});

test('every row except theme has kind promise', () => {
  const notPromise = rows.filter(([name, row]) => name !== 'theme' && row.kind !== 'promise').map(([name]) => name);
  assert.deepEqual(notPromise, []);
});
