// The parameter names of each call the engine or the studio door answers, in the order the ScreensPort interface writes them.
// The wire carries named arguments, so a positional call from the screens is turned into an object with these keys.
import type { Json } from '@jawata/screens-port';

/**
 * The parameter names of every call whose owner is the engine or the manager, keyed by the call's name. A call added to the port
 * with one of these owners needs its entry here; the plain test holds this table to the port's method lines.
 * @public read by the plain tests
 */
export const SCREENS_ARG_KEYS: Readonly<Record<string, readonly string[]>> = {
  knowledgeStatus: [],
  experienceVerb: ['verb', 'args'],
  resolutionStatus: [],
  fieldStatus: [],
  fieldSetSilence: ['silenced'],
  seatsView: [],
  seatChange: ['seat', 'change'],
  brainsStatus: ['ids'],
  brainProbe: ['brain', 'model'],
  conversationBrains: [],
  conversationModels: ['brain'],
  engineVersions: [],
  brainConnect: ['brain'],
  seatConfigSave: ['name'],
  seatConfigApply: ['name'],
  updateSettings: ['input'],
  workflowView: [],
  getDashboard: [],
  addProject: ['input'],
  setProjectWorkspace: ['input'],
  renameWorkspace: ['input'],
  setWorkspaceMaxHeap: ['workspaceName', 'maxHeapMb'],
  setWorkspacePlansFolder: ['workspaceName', 'folder'],
  setWorkspaceDebuggable: ['workspaceName', 'debuggable'],
  deleteWorkspace: ['workspaceName'],
  renameProject: ['input'],
  deleteProject: ['projectId'],
  startAllRuntimes: [],
  stopAllRuntimes: [],
  reloadAllRuntimes: [],
  startWorkspaces: ['workspaceNames'],
  fleetStartRunning: [],
  deleteAllProjects: [],
  discoverWorkspaceProjects: ['workspaceFile'],
  scanFolderForProjects: ['folder'],
  importWorkspaceProjects: ['input'],
  permissionsView: [],
  savePermissions: ['allow', 'deny', 'environment', 'shellWithoutHooks'],
  redetectMcpClientPaths: [],
  downloadOrUpdateJawata: [],
  startRuntime: ['projectId'],
  stopRuntime: ['projectId'],
  getRuntimeStatus: ['projectId'],
  getServicesInventory: [],
  cleanLogs: [],
  cleanWorkspaces: [],
  cleanGeneratedData: [],
  probeServices: [],
  deployToAgents: ['input'],
  deploySeats: [],
  workspaceReadability: [],
  eclipseWorkspaces: [],
  forgetEclipseWorkspace: ['path'],
  editorUpdatePrompts: [],
  answerEditorUpdate: ['id', 'update'],
  javaStatus: [],
  licenseStatus: [],
  languageVerticals: [],
  clangdCheck: [],
};

/**
 * Turns the positional arguments of a call into the named object the wire carries, keys in the order of the call's parameters.
 * @param name the call's name, a key of SCREENS_ARG_KEYS
 * @param args the positional arguments the screens gave
 * @throws Error naming the call when it has no entry, or when more arguments are given than it has parameters
 */
export function namedArgs(name: string, args: readonly Json[]): Record<string, Json> {
  const keys = SCREENS_ARG_KEYS[name];
  if (keys === undefined) {
    throw new Error(`${name}: the call has no parameter names in SCREENS_ARG_KEYS`);
  }
  if (args.length > keys.length) {
    throw new Error(`${name}: ${args.length} arguments given, the call takes ${keys.length}`);
  }
  const out: Record<string, Json> = {};
  keys.forEach((key, i) => {
    if (i < args.length) {out[key] = args[i];}
  });
  return out;
}
