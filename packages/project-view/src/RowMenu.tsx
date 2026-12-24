import type { ReactNode } from 'react';

/**
 * The ⋯ button and its pop-up menu. The open key lives in the page (`openMenu`), so one menu of the page is open at a time,
 * and a new snapshot closes it: the page sets the key back to null when it draws a new snapshot.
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
    <span data-role="row-menu-wrap" style={{ display: 'inline-block' }}>
      <button
        type="button"
        data-role={props.moreRole}
        title={props.moreTitle}
        onClick={() => props.setOpenMenu(open ? null : props.menuKey)}
      >
        ⋯
      </button>
      {open && (
        <div data-role={props.menuRole} style={{ display: 'block' }}>
          {props.children}
        </div>
      )}
    </span>
  );
}
