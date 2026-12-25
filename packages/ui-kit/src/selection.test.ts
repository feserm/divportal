import { describe, expect, it } from 'vitest';
import {
  createSelection,
  csvCell,
  selectionCsv,
  type SelectedGermplasm,
  type SelectionStorage,
} from './selection.ts';

const germplasm = (
  id: string,
  pui: string | null = `https://doi.org/x/${id}`,
): SelectedGermplasm => ({
  germplasmPUI: pui,
  germplasmDbId: id,
  germplasmName: `Name ${id}`,
  source: { label: 'Trial 1, top 10', rank: 1 },
});

function memoryStorage(): SelectionStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('the selection', () => {
  it('keys germplasm by PUI, finds them by DbId too, and keeps those without a PUI by DbId', () => {
    const selection = createSelection();
    expect(selection.add([germplasm('g1'), germplasm('g2', null), germplasm('g1')])).toEqual({
      added: 2,
      refused: 0,
    });
    expect(selection.has({ germplasmPUI: null, germplasmDbId: 'g1' })).toBe(true);
    expect(selection.has({ germplasmPUI: null, germplasmDbId: 'g2' })).toBe(true);
    // Another server's germplasm with the same DbId but another PUI is not this one.
    expect(selection.has({ germplasmPUI: 'https://doi.org/other', germplasmDbId: 'g3' })).toBe(
      false,
    );
    selection.remove([{ germplasmPUI: null, germplasmDbId: 'g1' }]);
    expect(selection.items().map((item) => item.germplasmDbId)).toEqual(['g2']);
  });

  it.each([
    { max: 3, adding: 5, added: 3, refused: 2 },
    { max: 3, adding: 3, added: 3, refused: 0 },
    { max: 5000, adding: 5001, added: 5000, refused: 1 },
  ])('refuses beyond max $max: adding $adding', ({ max, adding, added, refused }) => {
    const selection = createSelection({ max });
    const items = Array.from({ length: adding }, (_, index) => germplasm(`g${index}`));
    expect(selection.add(items)).toEqual({ added, refused });
    expect(selection.size()).toBe(added);
    expect(selection.toggle(germplasm('one more'))).toBe(false);
  });

  it('toggles, clears, and tells its subscribers', () => {
    const selection = createSelection();
    const seen: number[] = [];
    const stop = selection.subscribe((items) => seen.push(items.length));
    selection.toggle(germplasm('g1'));
    selection.toggle(germplasm('g2'));
    selection.toggle(germplasm('g1'));
    selection.clear();
    selection.clear();
    stop();
    selection.toggle(germplasm('g3'));
    expect(seen).toEqual([0, 1, 2, 1, 0]);
  });

  it('survives a reload through its storage, and drops a stored value that does not parse', () => {
    const storage = memoryStorage();
    createSelection({ storage, key: 'k' }).add([germplasm('g1'), germplasm('g2', null)]);
    expect(createSelection({ storage, key: 'k' }).items()).toHaveLength(2);
    expect(createSelection({ storage, key: 'other' }).items()).toHaveLength(0);
    createSelection({ storage, key: 'k' }).clear();
    expect(storage.data.has('k')).toBe(false);
    for (const broken of ['{', '[{"germplasmDbId": 1}]', '"text"']) {
      const storage = { ...memoryStorage(), getItem: () => broken };
      expect(createSelection({ storage, key: 'k' }).items()).toHaveLength(0);
    }
  });
});

describe('the CSV', () => {
  it.each([
    ['plain', 'plain'],
    ['=HYPERLINK("x")', `"'=HYPERLINK(""x"")"`],
    ['+1', "'+1"],
    ['-1', "'-1"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['a,b', '"a,b"'],
    ['two\nlines', '"two\nlines"'],
    [null, ''],
  ])('writes %j as %j', (value, cell) => {
    expect(csvCell(value)).toBe(cell);
  });

  it('has PUI, DbId, name and source, one germplasm per line', () => {
    const csv = selectionCsv([germplasm('g1'), germplasm('g2', null)], {
      pui: 'PUI',
      dbId: 'DbId',
      name: 'Name',
      source: 'Source',
    });
    expect(csv.split('\r\n')).toEqual([
      'PUI,DbId,Name,Source',
      'https://doi.org/x/g1,g1,Name g1,"Trial 1, top 10"',
      ',g2,Name g2,"Trial 1, top 10"',
      '',
    ]);
  });
});
