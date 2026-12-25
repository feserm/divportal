// The selection of germplasm (DivPortal ADR-0009, section 7), without any framework: tables and charts add to it, the
// selection bar shows it, and M7's collections will take `items()`. The unit is the germplasm, keyed by its PUI
// (CLAUDE.md, BrAPI rule 7) with the DbId beside it; a germplasm without a PUI is kept by its DbId and marked.
//
// It lives in `sessionStorage` under a key with the instance's base path: it survives navigation and a reload, belongs
// to one tab, and is gone when the tab closes. It is never in the address (too large, and it would leak into bookmarks
// and referers) and never on the server. At most `max` germplasm; adding beyond that is refused.

/** Where a germplasm was selected: the provenance M7's collection page shows. */
export interface SelectionSource {
  trialDbId?: string;
  studyDbIds?: string[];
  observationVariableDbId?: string;
  aggregation?: string;
  /** The rank, when it came from the extremes. */
  rank?: number;
  /** A short description for people, in the language of the page that selected it. */
  label: string;
}

export interface SelectedGermplasm {
  /** `null` when the germplasm has none (or it could not be asked): then the DbId is the key. */
  germplasmPUI: string | null;
  germplasmDbId: string;
  germplasmName: string | null;
  source: SelectionSource;
}

export const SELECTION_MAX = 5000;

/** The key of a germplasm: its PUI when it has one, else its DbId (marked, so that the two never collide). */
export const selectionKey = (item: Pick<SelectedGermplasm, 'germplasmPUI' | 'germplasmDbId'>) =>
  item.germplasmPUI ? `pui:${item.germplasmPUI}` : `dbid:${item.germplasmDbId}`;

export interface SelectionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Selection {
  items(): readonly SelectedGermplasm[];
  size(): number;
  /** Whether the germplasm is selected, by its PUI or, failing that, its DbId. */
  has(item: Pick<SelectedGermplasm, 'germplasmPUI' | 'germplasmDbId'>): boolean;
  /** Adds the new ones in order; those that would pass `max` are refused, and counted. */
  add(items: readonly SelectedGermplasm[]): { added: number; refused: number };
  remove(items: readonly Pick<SelectedGermplasm, 'germplasmPUI' | 'germplasmDbId'>[]): void;
  /** Adds the germplasm, or removes it when it is there; `false` when it was refused. */
  toggle(item: SelectedGermplasm): boolean;
  clear(): void;
  readonly max: number;
  /** Calls `listener` now and after every change; returns the function that stops it (a Svelte store). */
  subscribe(listener: (items: readonly SelectedGermplasm[]) => void): () => void;
}

const isItem = (value: unknown): value is SelectedGermplasm => {
  const item = value as Partial<SelectedGermplasm> | null;
  return (
    typeof item === 'object' &&
    item !== null &&
    typeof item.germplasmDbId === 'string' &&
    (item.germplasmPUI === null || typeof item.germplasmPUI === 'string') &&
    (item.germplasmName === null || typeof item.germplasmName === 'string') &&
    typeof item.source?.label === 'string'
  );
};

export function createSelection(
  options: { storage?: SelectionStorage | null; key?: string; max?: number } = {},
): Selection {
  const max = options.max ?? SELECTION_MAX;
  const storage = options.storage ?? null;
  const key = options.key ?? 'divportal.selection';
  const byKey = new Map<string, SelectedGermplasm>();
  // Kept beside the PUI key, so that a row that knows only the DbId still finds its germplasm.
  const byDbId = new Map<string, string>();
  const listeners = new Set<(items: readonly SelectedGermplasm[]) => void>();

  const put = (item: SelectedGermplasm) => {
    byKey.set(selectionKey(item), item);
    byDbId.set(item.germplasmDbId, selectionKey(item));
  };
  const keyOf = (item: Pick<SelectedGermplasm, 'germplasmPUI' | 'germplasmDbId'>) => {
    const own = selectionKey(item);
    return byKey.has(own) ? own : byDbId.get(item.germplasmDbId);
  };

  // A stored selection that does not parse is dropped, never half read.
  try {
    const stored: unknown = JSON.parse(storage?.getItem(key) ?? '[]');
    if (Array.isArray(stored) && stored.every(isItem)) stored.slice(0, max).forEach(put);
  } catch {
    // nothing to restore
  }

  const items = () => [...byKey.values()];
  const changed = () => {
    try {
      if (byKey.size === 0) storage?.removeItem(key);
      else storage?.setItem(key, JSON.stringify(items()));
    } catch {
      // A full or refused storage keeps the selection for this page only.
    }
    const now = items();
    for (const listener of listeners) listener(now);
  };

  const selection: Selection = {
    max,
    items,
    size: () => byKey.size,
    has: (item) => keyOf(item) !== undefined,
    add(list) {
      let added = 0;
      let refused = 0;
      for (const item of list) {
        if (keyOf(item) !== undefined) continue;
        if (byKey.size >= max) {
          refused += 1;
          continue;
        }
        put(item);
        added += 1;
      }
      if (added > 0) changed();
      return { added, refused };
    },
    remove(list) {
      let removed = false;
      for (const item of list) {
        const found = keyOf(item);
        if (found === undefined) continue;
        byDbId.delete(byKey.get(found)!.germplasmDbId);
        byKey.delete(found);
        removed = true;
      }
      if (removed) changed();
    },
    toggle(item) {
      if (selection.has(item)) {
        selection.remove([item]);
        return true;
      }
      return selection.add([item]).added === 1;
    },
    clear() {
      if (byKey.size === 0) return;
      byKey.clear();
      byDbId.clear();
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(items());
      return () => listeners.delete(listener);
    },
  };
  return selection;
}

/** A spreadsheet cell: quoted, and a text that a spreadsheet would run as a formula starts with `'`. */
export function csvCell(value: string | null | undefined): string {
  let text = value ?? '';
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) || text !== text.trim() ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The selection as CSV: PUI, DbId, name and source, one germplasm per line (RFC 4180 line ends). */
export function selectionCsv(
  items: readonly SelectedGermplasm[],
  headers: { pui: string; dbId: string; name: string; source: string },
): string {
  const lines = [
    [headers.pui, headers.dbId, headers.name, headers.source],
    ...items.map((item) => [
      item.germplasmPUI,
      item.germplasmDbId,
      item.germplasmName,
      item.source.label,
    ]),
  ];
  return lines.map((line) => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const shared = new Map<string, Selection>();

/**
 * The selection of this tab for the instance at `basePath`: one per page load, kept in `sessionStorage` (none on the
 * server, where it is always empty and never stored).
 */
export function sharedSelection(basePath: string): Selection {
  let selection = shared.get(basePath);
  if (!selection) {
    const storage = typeof sessionStorage === 'undefined' ? null : sessionStorage;
    selection = createSelection({ storage, key: `divportal.selection:${basePath || '/'}` });
    if (storage) shared.set(basePath, selection);
  }
  return selection;
}
