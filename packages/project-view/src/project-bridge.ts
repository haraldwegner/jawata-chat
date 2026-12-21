// The project bridge: answers the project page's messages over the host's ProjectSource. Host-free: no vscode import; only type imports.
import type { ProjectSource } from './ProjectSource.js';
import type { CommandResult, PersonCommand, PlansFolderAnswer, ProjectSnapshot } from './types.js';

/** What the page asks of the bridge. */
export type PageToBridge =
  | { type: 'snapshot'; id: number }
  | { type: 'command'; id: number; command: PersonCommand }
  | { type: 'open'; path: string }
  | { type: 'choosePlansFolder'; id: number }
  | { type: 'chooseFile'; id: number; title: string };

/** What the bridge tells the page. */
export type BridgeToPage =
  | { type: 'snapshot'; id: number; snapshot: ProjectSnapshot }
  | { type: 'snapshot'; id: number; error: string }
  | { type: 'command'; id: number; result: CommandResult }
  | { type: 'chosen'; id: number; path: string | PlansFolderAnswer | null }
  | { type: 'plansFolderAnswer'; answer: PlansFolderAnswer }
  | { type: 'changed' };

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Answers the page's messages over the source; a change of the source is posted as 'changed'. Nothing is posted or called after dispose. */
export function createProjectBridge(source: ProjectSource, post: (message: BridgeToPage) => void): { handle(message: PageToBridge): void; dispose(): void } {
  let live = true;
  const stopListening = source.onChanged(() => { if (live) { post({ type: 'changed' }); } });
  const stopAnswers = source.onPlansFolderAnswer?.(answer => { if (live) { post({ type: 'plansFolderAnswer', answer }); } });

  /** Asks the source once and posts its answer as chosen with the id; a missing member or a rejected or thrown ask posts null. */
  function answerChosen<T extends string | PlansFolderAnswer>(id: number, ask: (() => Promise<T | null>) | undefined): void {
    const asked = new Promise<T | null>(resolve => resolve(ask ? ask() : null));
    asked.then(
      path => { if (live) { post({ type: 'chosen', id, path }); } },
      () => { if (live) { post({ type: 'chosen', id, path: null }); } },
    );
  }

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
        case 'open':
          source.open(message.path);
          return;
        case 'choosePlansFolder':
          answerChosen(message.id, source.choosePlansFolder?.bind(source));
          return;
        case 'chooseFile': {
          const chooseTitled = source.chooseFile?.bind(source);
          answerChosen(message.id, chooseTitled && (() => chooseTitled(message.title)));
          return;
        }
      }
    },

    dispose(): void {
      if (!live) { return; }
      live = false;
      stopListening();
      stopAnswers?.();
    },
  };
}
