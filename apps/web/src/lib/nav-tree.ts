// How the shell reads the registered `ui.nav` entries: where a section is drawn, and which entry is the current page.
// The current one comes from the paths alone (no field of the entry says so), so a module that registers
// `/admin/users` and `/admin/users/pending` gets the single highlight without asking for it. Every list is flat.

/** The sections drawn outside the menu bar: `account` in the account menu, `footer` in the footer. */
export const OUTSIDE_THE_BAR: ReadonlySet<string> = new Set(['account', 'footer']);

export interface NavLike {
  id: string;
  path: string;
  section: string;
}

/** Whether `path` lies strictly below `parent`, at a segment boundary (`/admin/users/pending` below `/admin/users`). */
export const isBelow = (path: string, parent: string): boolean =>
  parent !== '/' && path.startsWith(`${parent}/`);

/**
 * The id of the one entry that is current on the page registered as `pattern` (`/admin/users/:id`): the entry whose
 * path is the page itself or the longest path above it. `/admin/users` is not current on `/admin/users/pending` when
 * that has an entry of its own; it still is on `/admin/users/:id`.
 */
export function currentId(
  items: readonly NavLike[],
  pattern: string | undefined,
): string | undefined {
  if (pattern === undefined) return undefined;
  let best: NavLike | undefined;
  for (const item of items) {
    const matches = item.path === pattern || isBelow(pattern, item.path);
    if (matches && (best === undefined || item.path.length > best.path.length)) best = item;
  }
  return best?.id;
}
