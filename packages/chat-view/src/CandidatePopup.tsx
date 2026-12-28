/** One row of the popup: a key, what it shows, and where it sits in its group when it opens one. */
export type PopupRow = {
  key: string;
  name: string;
  description: string;
  kind?: string;
  heading?: { label: string; what: string };
};

/**
 * The popup over the input area: one list of candidate rows, with an optional notice line above it. The slash list is one mode of it.
 * It draws what it is given and nothing else; the keys and the state stay with the caller.
 */
export function CandidatePopup({ open, notice, rows, active, onPick, onHover }: {
  open: boolean;
  notice: string | null;
  rows: PopupRow[];
  active: number;
  onPick: (key: string) => void;
  onHover: (index: number) => void;
}) {
  return (
    <div className={'slash-popup' + (open ? ' open' : '')}>
      {notice !== null ? <div className="slash-popup-group">{notice}</div> : null}
      {rows.map((row, i) => (
        <div key={row.key}>
          {row.heading ? <div className="slash-popup-group" title={row.heading.what}>{row.heading.label}</div> : null}
          <div className={'slash-popup-item' + (i === active ? ' active' : '')} title={row.description} onClick={() => onPick(row.key)} onMouseEnter={() => onHover(i)}>
            <span className="cmd-name">{row.name}</span>
            <span className="cmd-desc">{row.description}</span>
            {row.kind !== undefined ? <span className="cmd-kind">{row.kind}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}
