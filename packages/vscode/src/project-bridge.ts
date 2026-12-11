// The project bridge: answers the project page's messages over the host's ProjectSource. Host-free: no vscode import; only type imports.
import type { ProjectSource, CommandResult, PersonCommand, ProjectSnapshot } from '@jawata/project-view';

/** What the page asks of the bridge. */
export type PageToBridge =
  | { type: 'snapshot'; id: number }
  | { type: 'command'; id: number; command: PersonCommand }
  | { type: 'prompt'; text: string }
  | { type: 'open'; path: string };

/** What the bridge tells the page. */
export type BridgeToPage =
  | { type: 'snapshot'; id: number; snapshot: ProjectSnapshot }
  | { type: 'snapshot'; id: number; error: string }
  | { type: 'command'; id: number; result: CommandResult }
  | { type: 'changed' };

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Answers the page's messages over the source; a change of the source is posted as 'changed'. Nothing is posted or called after dispose. */
export function createProjectBridge(source: ProjectSource, post: (message: BridgeToPage) => void): { handle(message: PageToBridge): void; dispose(): void } {
  let live = true;
  const stopListening = source.onChanged(() => { if (live) { post({ type: 'changed' }); } });

  return {
    handle(message: PageToBridge): void {
      if (!live) { return; }
      switch (message.type) {
        case 'snapshot':
          source.snapshot().then(
            snapshot => { if (live) { post({ type: 'snapshot', id: message.id, snapshot }); } },
            e => { if (live) { post({ type: 'snapshot', id: message.id, error: messageOf(e) }); } },
          );
          return;
        case 'command':
          source.command(message.command).then(
            result => { if (live) { post({ type: 'command', id: message.id, result }); } },
            e => { if (live) { post({ type: 'command', id: message.id, result: { ok: false, refused: messageOf(e) } }); } },
          );
          return;
        case 'prompt':
          source.prompt(message.text);
          return;
        case 'open':
          source.open(message.path);
          return;
      }
    },

    dispose(): void {
      if (!live) { return; }
      live = false;
      stopListening();
    },
  };
}
