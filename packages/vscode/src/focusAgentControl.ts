/**
 * Runs the focus chain of the extension's activate: first the agents view, then the active editor group. Theia has no
 * workbench.action.focusActiveEditorGroup, so the second command is expected to reject there; a rejection is reported
 * through report as `<id>: <message>` and the next command still runs, so no rejection is left unhandled.
 * The function never rejects.
 * @param executeCommand runs one command by its id
 * @param report receives one text for each command that rejected
 */
export async function focusAgentControl(
  executeCommand: (id: string) => PromiseLike<unknown>,
  report: (text: string) => void,
): Promise<void> {
  for (const id of ['jawata-agents-view.focus', 'workbench.action.focusActiveEditorGroup']) {
    try {
      await executeCommand(id);
    } catch (error) {
      report(`${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
