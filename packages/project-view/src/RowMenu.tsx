import { Children, type ReactNode } from 'react';

/**
 * The layout of a row: one line that never wraps; the name takes the room it needs and may be cut with an ellipsis; the
 * state word and the count sit in fixed right-aligned cells, and the ⋯ is last, at the row's right edge (T1, 28i R1.2-3 round 2).
 */
export const ROW_LINE = { display: 'flex', alignItems: 'center', flexWrap: 'nowrap', whiteSpace: 'nowrap', minWidth: 0 } as const;
export const NAME_CELL = { flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;
export const HEAD_NAME = { flex: '1 1 auto', minWidth: 0, margin: 0, overflow: 'hidden' } as const;
export const FOLD_CELL = { flex: 'none', marginRight: '0.4em' } as const;
export const WHOLE_CELL = { flex: 'none', marginLeft: '0.5em' } as const;
export const STATE_CELL = { flex: '0 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'right', marginLeft: '0.5em', whiteSpace: 'nowrap' } as const;
export const COUNT_CELL = { flex: 'none', textAlign: 'right', marginLeft: '0.5em', whiteSpace: 'nowrap' } as const;

/**
 * A group of entries in a row menu, with its label above them. The label shows only when the group has entries.
 */
export function MenuGroup(props: { label: string; children: ReactNode }) {
  if (Children.toArray(props.children).length === 0) { return null; }
  return (
    <div data-role="menu-group" style={{ display: 'flex', flexDirection: 'column' }}>
      <div data-role="menu-group-label" className="menu-group-label" style={{ opacity: 0.7, padding: '0.2em 0.8em', fontSize: '0.9em' }}>
        {props.label}
      </div>
      {props.children}
    </div>
  );
}

/**
 * The ⋯ button and its pop-up menu. The open key lives in the page (`openMenu`), so one menu of the page is open at a time,
 * and a new snapshot closes it: the page sets the key back to null when it draws a new snapshot. The menu is laid over the
 * rows below it (absolute), so opening it does not move them.
 */
export function RowMenu(props: {
  menuKey: string;
  openMenu: string | null;
  setOpenMenu: (key: string | null) => void;
  moreRole: string;
  moreTitle: string;
  menuRole: string;
  children: ReactNode;
}) {
  const open = props.openMenu === props.menuKey;
  return (
    <span data-role="row-menu-wrap" style={{ display: 'inline-block', position: 'relative', flex: 'none', marginLeft: '0.5em' }}>
      <button
        type="button"
        data-role={props.moreRole}
        title={props.moreTitle}
        onClick={() => props.setOpenMenu(open ? null : props.menuKey)}
      >
        ⋯
      </button>
      {open && (
        <div
          data-role={props.menuRole}
          style={{
            position: 'absolute', top: '100%', right: 0, zIndex: 10, display: 'flex', flexDirection: 'column',
            minWidth: '16em', whiteSpace: 'nowrap', padding: '0.25em 0',
            background: 'var(--vscode-menu-background, #252526)', border: '1px solid var(--vscode-menu-border, #454545)',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.4)',
          }}
        >
          {props.children}
        </div>
      )}
    </span>
  );
}
