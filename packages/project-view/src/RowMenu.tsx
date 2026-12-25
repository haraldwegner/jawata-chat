import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';

/** The width of the ⋯ button in em: wide enough for the glyph and a click (r6-T2, 28i R1.2-3 round 6). */
export const MORE_WIDTH_EM = 1.8;
/** The height of the ⋯ button in em: no taller than one text line of its row (r6-T2, 28i R1.2-3 round 6). */
export const MORE_HEIGHT_EM = 1.2;
/** The room a row line reserves on its right for the ⋯: the button's width plus 0.3 em (r6-T2, 28i R1.2-3 round 6). */
export const MORE_RESERVE_EM = Math.round((MORE_WIDTH_EM + 0.3) * 10) / 10;

/**
 * The layout of a row: one line that never wraps; the name takes the room it needs and may be cut with an ellipsis; the
 * state word and the count sit in fixed right-aligned cells, and the ⋯ is last, at the row's right edge (T1, 28i R1.2-3 round 2).
 * The line reserves MORE_RESERVE_EM on its right, so the text ends before the ⋯ and wraps there (r6-T2, round 6).
 */
export const ROW_LINE = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', whiteSpace: 'normal', minWidth: 0, position: 'relative', paddingRight: `${MORE_RESERVE_EM}em` } as const;
export const NAME_CELL = { flex: '1 1 6em', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;
export const HEAD_NAME = { flex: '1 1 auto', minWidth: 0, margin: 0, overflow: 'hidden' } as const;
export const FOLD_CELL = { flex: 'none', marginRight: '0.4em' } as const;
export const WHOLE_CELL = { flex: '0 1 auto', minWidth: '2em', marginLeft: '0.5em' } as const;
export const STATE_CELL = { flex: '0 1 auto', minWidth: 0, textAlign: 'right', marginLeft: '0.5em', marginRight: '0.5em', whiteSpace: 'normal' } as const;
export const COUNT_CELL = { flex: 'none', textAlign: 'right', marginLeft: '0.5em', whiteSpace: 'nowrap' } as const;

/**
 * Whether a menu's children hold at least one entry: a React element counts, text such as the spaces between buttons does
 * not, and a nested MenuGroup counts only when its own children hold an element. One helper, used by MenuGroup and RowMenu.
 */
export function holdsEntry(children: ReactNode): boolean {
  return Children.toArray(children).some((child) => {
    if (!isValidElement(child)) { return false; }
    const element = child as ReactElement<{ children?: ReactNode }>;
    return element.type !== MenuGroup || holdsEntry(element.props.children);
  });
}

/**
 * A group of entries in a row menu, with its label above them. The label shows only when the group has entries.
 */
export function MenuGroup(props: { label: string; children: ReactNode }) {
  if (!holdsEntry(props.children)) { return null; }
  return (
    <div data-role="menu-group" style={{ display: 'flex', flexDirection: 'column' }}>
      <div data-role="menu-group-label" className="menu-group-label" style={{ opacity: 0.7, padding: '0.2em 0.8em', fontSize: '0.9em' }}>
        {props.label}
      </div>
      {props.children}
    </div>
  );
}

const SEPARATOR = { borderTop: '1px solid var(--jc-edge, #454545)', margin: '0.25em 0' } as const;

function isGroup(child: ReactNode): boolean {
  return isValidElement(child) && child.type === MenuGroup;
}

/**
 * The entries of a menu as drawn: its groups that hold an entry, and its Open entries after them. A separator goes before
 * every group but the first drawn element, and before the first Open entry when a group stands before it.
 */
function menuItems(children: ReactNode): ReactNode[] {
  const drawn = Children.toArray(children).filter(child =>
    isValidElement(child) && (!isGroup(child) || holdsEntry((child as ReactElement<{ children?: ReactNode }>).props.children)));
  const items: ReactNode[] = [];
  drawn.forEach((child, i) => {
    if (i > 0 && (isGroup(child) || isGroup(drawn[i - 1]))) {
      items.push(<div key={`sep-${i}`} data-role="menu-separator" style={SEPARATOR} />);
    }
    items.push(child);
  });
  return items;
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
  if (!holdsEntry(props.children)) { return null; }
  const open = props.openMenu === props.menuKey;
  return (
    <span data-role="row-menu-wrap" style={{ display: 'inline-block', position: 'absolute', top: 0, right: 0 }}>
      <button
        type="button"
        data-role={props.moreRole}
        title={props.moreTitle}
        onClick={() => props.setOpenMenu(open ? null : props.menuKey)}
        style={{
          width: `${MORE_WIDTH_EM}em`, height: `${MORE_HEIGHT_EM}em`, padding: 0, margin: 0, lineHeight: 1,
          boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        ⋯
      </button>
      {open && (
        <div
          data-role={props.menuRole}
          style={{
            position: 'absolute', top: '100%', right: 0, zIndex: 10, display: 'flex', flexDirection: 'column',
            minWidth: '16em', whiteSpace: 'nowrap', padding: '0.25em 0',
            background: 'var(--jc-raised, #252526)', border: '1px solid var(--jc-edge, #454545)',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.4)',
          }}
        >
          {menuItems(props.children)}
        </div>
      )}
    </span>
  );
}
