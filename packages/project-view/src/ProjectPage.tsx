import { useEffect, useState } from 'react';
import type { ProjectSource } from './ProjectSource.js';
import type { PersonCommand, PlansFolderAnswer, ProjectSnapshot } from './types.js';
import { formatOf, isProjectSnapshot } from './guard.js';
import { ProjectView } from './ProjectView.js';

type PageState =
  | { kind: 'loading' }
  | { kind: 'ready'; snapshot: ProjectSnapshot }
  | { kind: 'mismatch'; format: number }
  | { kind: 'failed'; reason: string };

function classify(value: unknown): PageState {
  const format = formatOf(value);
  if (format !== null && format !== 2) { return { kind: 'mismatch', format }; }
  if (!isProjectSnapshot(value)) { return { kind: 'failed', reason: 'the answer is not a project snapshot' }; }
  return { kind: 'ready', snapshot: value };
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The project page: holds the snapshot the source gives it. It reads on mount and once more after each change news; news that arrives
 * during a read causes exactly one further read after it. An answer that arrives after unmount is ignored.
 */
export function ProjectPage({ source }: { source: ProjectSource }) {
  const [state, setState] = useState<PageState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  // A command goes to the engine; the page does not change what it draws because of it (only the engine's news does).
  const onCommand = (command: PersonCommand): void => {
    source.command(command).then(
      (result) => { setNotice(result.ok ? null : `Refused: ${result.refused}`); },
      (error: unknown) => { setNotice(`The command could not be sent: ${reasonOf(error)}`); },
    );
  };
  // The answer of a plans-folder move the host made itself (the right click), told through the source; the page holds the last one.
  const [told, setTold] = useState<PlansFolderAnswer | null>(null);
  useEffect(() => source.onPlansFolderAnswer?.(answer => { setTold(answer); }), [source]);

  useEffect(() => {
    let alive = true;
    let reading = false;
    let again = false;
    const read = (): void => {
      if (reading) { again = true; return; }
      reading = true;
      source.snapshot().then(
        (value) => { if (alive) { setState(classify(value)); } },
        (error: unknown) => { if (alive) { setState({ kind: 'failed', reason: reasonOf(error) }); } },
      ).finally(() => {
        reading = false;
        if (alive && again) { again = false; read(); }
      });
    };
    const stop = source.onChanged(() => { read(); });
    read();
    return () => { alive = false; stop(); };
  }, [source, attempt]);

  // `project-note` is a line the page says above the drawn project or instead of it; the host's stylesheet gives it its room and its button's look
  if (state.kind === 'loading') { return <p className="project-note">Reading the project</p>; }
  if (state.kind === 'ready') {
    return (
      <>
        {notice !== null && <p className="project-note" role="status">{notice}</p>}
        <ProjectView
          snapshot={state.snapshot}
          onCommand={onCommand}
          toldPlansFolder={told}
          onOpen={(path) => { source.open(path); }}
          onChoosePlansFolder={source.choosePlansFolder ? () => source.choosePlansFolder!().catch((error: unknown) => {
            setNotice(`The plans folder could not be chosen: ${reasonOf(error)}`);
            return null;
          }) : undefined}
          onChooseFile={source.chooseFile ? (title) => source.chooseFile!(title) : undefined}
        />
      </>
    );
  }
  if (state.kind === 'mismatch') {
    if (state.format === 1) {
      return <p className="project-note" role="alert">This jawata is older than the chat: it sends snapshot format 1 and the chat reads format 2. Update jawata.</p>;
    }
    return <p className="project-note" role="alert">The page and the engine disagree on the snapshot format: the engine sent format {state.format}, the page reads format 2.</p>;
  }
  return (
    <div className="project-note" role="alert">
      <p>The project could not be read: {state.reason}</p>
      <button type="button" title="Reads the project again. It changes nothing." onClick={() => { setState({ kind: 'loading' }); setAttempt(a => a + 1); }}>Read again</button>
    </div>
  );
}
