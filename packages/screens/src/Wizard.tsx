import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Json } from '@jawata/screens-port';
import type { ScreenProps } from './screen.js';
import type { ProbeResult } from './seats-model.js';
import { probeSentence } from './seats-model.js';
import { INSTALL_JAWATA_TITLE, INSTALL_STUDIO_TITLE, UPDATE_IDE_TITLE, agentRows, javaSentence, noEngineLine, prerequisiteSentence, themeName } from './wizard-model.js';
import type { AgentRow, JavaStatus, LanguageVerticals, LicenseStatus } from './wizard-model.js';

const message = (error: unknown): string => error instanceof Error ? error.message : String(error);
/** The port's answers are Json; each part reads the shape it asked for. */
const call = <T,>(answer: Promise<Json>): Promise<T> => answer as unknown as Promise<T>;

/**
 * Reads one answer of the port when the screen starts and whenever `tick` changes, and again when `reload` is called. A failure is kept
 * as its message, so that only this part shows it.
 */
function useLoad<T>(load: () => Promise<T>, tick: number): { value: T | null; error: string; loaded: boolean; reload: () => void } {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [count, setCount] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(
      answer => { if (live) { setValue(answer); setError(''); setLoaded(true); } },
      failure => { if (live) { setError(message(failure)); setLoaded(true); } },
    );
    return () => { live = false; };
    // the loader is read at each start; a new one is not a reason to read again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, count]);
  return { value, error, loaded, reload: () => setCount(c => c + 1) };
}

/** One part of the wizard: its heading, its own failure in a paragraph of its own, and its content. */
/** Shared by the parts: whether the no-engine line is shown (which hides every part's error), and where each part reports its error. */
const ReportContext = createContext<{ hidden: boolean; report: (heading: string, error: string) => void }>({ hidden: false, report: () => undefined });

function Part({ heading, error, empty, children }: { heading: string; error: string; empty?: boolean; children: ReactNode }): ReactElement {
  const { hidden, report } = useContext(ReportContext);
  useEffect(() => { report(heading, error); }, [heading, error, report]);
  return (
    <section className="screen-fold">
      {empty !== true ? <h3>{heading}</h3> : null}
      {error && !hidden ? <p className="screen-error">{`${heading}: ${error}`}</p> : null}
      {children}
    </section>
  );
}

/** jawata: the install or update of jawata and of the IDE, each asked once; Done. after an answer. */
function JawataPart({ port }: { port: ScreenProps['port'] }): ReactElement {
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const run = (ask: () => Promise<Json>): void => {
    setError('');
    ask().then(() => setDone(true), failure => setError(message(failure)));
  };
  return (
    <Part heading="jawata" error={error}>
      <div className="screen-actions">
        <button type="button" title={INSTALL_JAWATA_TITLE} onClick={() => run(() => port.downloadOrUpdateJawata())}>Install or update jawata</button>
        <button type="button" title={INSTALL_STUDIO_TITLE} onClick={() => run(() => port.studioInstall())}>Install or update the studio</button>
        <button type="button" title={UPDATE_IDE_TITLE} onClick={() => run(() => port.ideUpdate())}>Update the IDE</button>
      </div>
      {done ? <p>Done.</p> : null}
    </Part>
  );
}

/** Java: the sentence of the answer of javaStatus, marked as needing attention when Java is missing or below the minimum. */
function JavaPart({ java }: { java: { value: JavaStatus | null; error: string } }): ReactElement {
  const sentence = java.value ? javaSentence(java.value) : null;
  return (
    <Part heading="Java" error={java.error} empty={sentence === null}>
      {sentence ? <p className={sentence.ok ? undefined : 'screen-attention'}>{sentence.text}</p> : null}
    </Part>
  );
}

/** Agent programs: one row per conversation brain, with its adapter button, its login command, and its test. */
function AgentsPart({ port, tick }: { port: ScreenProps['port']; tick: number }): ReactElement {
  const rows = useLoad(async (): Promise<AgentRow[]> => {
    const brains = await call<readonly { id: string; label: string; ready: boolean }[]>(port.conversationBrains());
    const statuses = await call<readonly { id: string; loginCommand?: string | null }[]>(port.brainsStatus(brains.map(brain => brain.id)));
    return agentRows(brains, statuses);
  }, tick);
  const [error, setError] = useState('');
  const [probes, setProbes] = useState<Readonly<Record<string, string>>>({});
  const adapter = (row: AgentRow): void => {
    setError('');
    port.adapterInstall(row.id).then(() => rows.reload(), failure => setError(message(failure)));
  };
  const test = (row: AgentRow): void => {
    setError('');
    call<ProbeResult>(port.brainProbe(row.id, null)).then(
      probe => setProbes(current => ({ ...current, [row.id]: probeSentence(probe, row.label) })),
      failure => setError(message(failure)),
    );
  };
  return (
    <Part heading="Agent programs" error={rows.error || error} empty={!rows.value || rows.value.length === 0}>
      <ul className="screen-list">
        {(rows.value ?? []).map(row => (
          <li key={row.id}>
            <span>{row.label}</span>
            <span>{row.found}</span>
            {row.loginCommand ? <span>{`login: ${row.loginCommand}`}</span> : null}
            <button type="button" onClick={() => adapter(row)}>{row.adapterButton}</button>
            <button type="button" onClick={() => test(row)}>{`Test ${row.label}`}</button>
            {probes[row.id] ? <p>{probes[row.id]}</p> : null}
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** Licensing: the summary of licenseStatus. */
function LicensingPart({ port, tick }: { port: ScreenProps['port']; tick: number }): ReactElement {
  const licence = useLoad(() => call<LicenseStatus>(port.licenseStatus()), tick);
  return <Part heading="Licensing" error={licence.error} empty={licence.value === null}>{licence.value ? <p>{licence.value.summary}</p> : null}</Part>;
}

/**
 * Languages: the verticals with the prerequisite each needs, shown met or unmet with its version and folder (nothing is downloaded), and the other
 * languages. Ticking a box changes the screen's own state only.
 */
function LanguagesPart({ port, tick }: { port: ScreenProps['port']; tick: number }): ReactElement {
  const languages = useLoad(() => call<LanguageVerticals>(port.languageVerticals()), tick);
  const [ticked, setTicked] = useState<Readonly<Record<string, boolean>>>({});
  const toggle = (id: string): void => { setTicked(current => ({ ...current, [id]: !current[id] })); };
  const data = languages.value;
  return (
    <Part heading="Languages" error={languages.error} empty={data === null}>
      {data ? (
        <>
          <p>Language verticals</p>
          {data.verticals.map(vertical => {
            const sentence = vertical.prerequisite ? prerequisiteSentence(vertical.prerequisite) : null;
            return (
              <div key={vertical.id}>
                <label>
                  <input type="checkbox" checked={!!ticked[vertical.id]} onChange={() => toggle(vertical.id)} />
                  {vertical.label}
                </label>
                {sentence ? <span className={sentence.ok ? undefined : 'screen-attention'}>{sentence.text}</span> : null}
              </div>
            );
          })}
          <p>Other languages (the horizontal part only)</p>
          {data.others.map(other => (
            <div key={other.id}>
              <label>
                <input type="checkbox" checked={!!ticked[other.id]} onChange={() => toggle(other.id)} />
                {other.label}
              </label>
            </div>
          ))}
        </>
      ) : null}
    </Part>
  );
}

/** Defaults: the theme, the plans folder of each workspace, and the note on the folder files. */
function DefaultsPart({ port, tick }: { port: ScreenProps['port']; tick: number }): ReactElement {
  const theme = useLoad(() => call<string | { name: string } | null>(port.editorTheme()), tick);
  const dashboard = useLoad(() => call<{ workspaceRuntimeSettings: { workspaceName: string; plansFolder: string | null }[] }>(port.getDashboard()), tick);
  const [folders, setFolders] = useState<Readonly<Record<string, string>>>({});
  const [error, setError] = useState('');
  const set = (name: string): void => {
    setError('');
    const typed = folders[name] ?? '';
    port.setWorkspacePlansFolder(name, typed === '' ? null : typed).then(undefined, failure => setError(message(failure)));
  };
  return (
    <Part heading="Defaults" error={theme.error || dashboard.error || error}>
      {theme.loaded && !theme.error ? <p>{`Theme: ${themeName(theme.value)}`}</p> : null}
      {(dashboard.value?.workspaceRuntimeSettings ?? []).map(workspace => (
        <div key={workspace.workspaceName}>
          <label>
            {workspace.workspaceName}
            <input
              type="text"
              value={folders[workspace.workspaceName] ?? workspace.plansFolder ?? ''}
              onChange={event => setFolders(current => ({ ...current, [workspace.workspaceName]: event.target.value }))}
            />
          </label>
          <button type="button" onClick={() => set(workspace.workspaceName)}>{`Set plans folder ${workspace.workspaceName}`}</button>
        </div>
      ))}
      <p>A folder can name what it needs in a file at its root (editor, extensions); without that file the plain default applies.</p>
    </Part>
  );
}

/**
 * The installation wizard: six parts, in order (jawata, Java, Agent programs, Licensing, Languages, Defaults). Each loads with its own
 * answers and shows its own failure; the host's refresh reads every part again.
 */
export function Wizard({ port, handle }: ScreenProps): ReactElement {
  const [tick, setTick] = useState(0);
  const java = useLoad(() => call<JavaStatus>(port.javaStatus()), tick);
  const [failures, setFailures] = useState<Readonly<Record<string, string>>>({});
  const report = useCallback((heading: string, error: string): void => {
    setFailures(current => (current[heading] === error ? current : { ...current, [heading]: error }));
  }, []);
  useEffect(() => {
    handle.refresh = (): Promise<void> => { setTick(t => t + 1); return Promise.resolve(); };
  }, [handle]);
  const others = Object.entries(failures).filter(([heading, error]) => heading !== 'Java' && error !== '').map(([, error]) => error);
  const noEngine = noEngineLine(java.error, others);
  return (
    <ReportContext.Provider value={{ hidden: noEngine !== null, report }}>
    <div className="screen">
      {noEngine ? <p className="screen-attention" title={noEngine.title}>{noEngine.line}</p> : null}
      <JawataPart port={port} />
      <JavaPart java={java} />
      <AgentsPart port={port} tick={tick} />
      <LicensingPart port={port} tick={tick} />
      <LanguagesPart port={port} tick={tick} />
      <DefaultsPart port={port} tick={tick} />
    </div>
    </ReportContext.Provider>
  );
}
