<script lang="ts">
  // The selection (DivPortal ADR-0009, section 7): a table with selectable rows, "select all" from a "server", and the
  // selection bar. One germplasm has no PUI, one name starts like a formula, and a row has no germplasm at all.
  import {
    createSelection,
    DataTable,
    SelectionBar,
    type Column,
    type SelectedGermplasm,
  } from '@divportal/ui-kit';

  interface Accession {
    key: string;
    germplasmDbId: string | null;
    germplasmPUI: string | null;
    germplasmName: string;
  }
  const everyone: Accession[] = Array.from({ length: 23 }, (_, n) => ({
    key: `u${n}`,
    germplasmDbId: n === 3 ? null : `g${n}`,
    germplasmPUI: n === 1 ? null : `https://doi.org/10.0/acc-${n}`,
    germplasmName: n === 2 ? '=HYPERLINK("x")' : `Accession ${n}`,
  }));
  const params = new URLSearchParams(window.location.search);
  const max = Number(params.get('max') ?? 5000);

  const selection = createSelection({ storage: sessionStorage, key: 'harness.selection', max });
  let picked = $state.raw<readonly SelectedGermplasm[]>([]);
  $effect(() => selection.subscribe((now) => (picked = now)));
  const ids = $derived(new Set(picked.map((item) => item.germplasmDbId)));
  let page = $state(0);
  const rows = $derived(everyone.slice(page * 10, page * 10 + 10));
  let status = $state('');

  const itemOf = (row: Accession): SelectedGermplasm => ({
    germplasmPUI: row.germplasmPUI,
    germplasmDbId: row.germplasmDbId!,
    germplasmName: row.germplasmName,
    source: { label: 'Harness, field trial 2024' },
  });
  function add(list: readonly Accession[]) {
    const { refused } = selection.add(list.filter((row) => row.germplasmDbId).map(itemOf));
    status = refused > 0 ? `${refused} not added` : '';
  }

  const columns: Column<Accession>[] = [
    { key: 'name', header: 'Name', rowHeader: true, value: (row) => row.germplasmName },
    { key: 'pui', header: 'PUI', value: (row) => row.germplasmPUI ?? '' },
  ];
</script>

<h1 class="mb-4 text-2xl font-bold">Selection</h1>

<DataTable
  caption="Accessions"
  {columns}
  {rows}
  rowKey={(row: Accession) => row.key}
  {page}
  pageSize={10}
  total={everyone.length}
  onpage={(next: number) => (page = next)}
  select={{
    selected: (row: Accession) => row.germplasmDbId !== null && ids.has(row.germplasmDbId),
    label: (row: Accession) => `Select ${row.germplasmName}`,
    can: (row: Accession) => row.germplasmDbId !== null,
    ontoggle: (row: Accession) => {
      if (ids.has(row.germplasmDbId!)) selection.remove([itemOf(row)]);
      else add([row]);
    },
    onpage: (list: Accession[], on: boolean) => {
      if (on) add(list);
      else selection.remove(list.map(itemOf));
    },
    all: { total: everyone.length, onselect: () => add(everyone) },
  }}
/>
<p role="status">{status}</p>
<div class="mt-4">
  <SelectionBar {selection} filename="harness-selection.csv" />
</div>
