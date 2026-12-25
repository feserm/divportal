<script lang="ts">
  // Explore › Trial results › one trial (DivPortal ADR-0009, section 3): the units (or germplasm) of its chosen studies
  // × its variables, one value per unit and variable from the time series. Every filter is in the address, so a view
  // can be shared; sorting and paging are done by the route, so the browser never holds the whole set. A view over the
  // bounds lists each study's size and offers to read fewer, never a part of the results.
  import { unwrap } from '@divportal/contracts/client';
  import {
    Breadcrumb,
    DataTable,
    getShell,
    SelectionBar,
    sharedSelection,
    type Column,
    type SelectedGermplasm,
    type Sort,
  } from '@divportal/ui-kit';
  import Failure from './Failure.svelte';
  import { formatNumber } from './format.ts';
  import { resultsQuery, type ResultsAnswer, type ResultsData } from './loaders.ts';
  import { isSelected, itemOf, selectedSets } from './selection.ts';
  import { distributionPath, germplasmPath, resultsPath, sharedSearch, unitPath } from './paths.ts';

  let { data }: { data: ResultsData } = $props();
  const { t, href, goto, locale, navigating, api } = getShell();

  type Row = ResultsAnswer['result'][number];
  const answer = $derived(data.answer);
  const params = $derived(new URLSearchParams(data.search));
  const path = $derived(resultsPath(data.trialDbId) ?? '/trials/results');
  const title = $derived(answer?.trial.trialName ?? data.trialDbId);
  const germplasmRows = $derived(params.get('rows') === 'germplasm');

  // The tab's selection of germplasm (ADR-0009, section 7): a row selects its germplasm.
  const selection = sharedSelection(href('/'));
  let picked = $state.raw<readonly SelectedGermplasm[]>([]);
  $effect(() => selection.subscribe((now) => (picked = now)));
  const sets = $derived(selectedSets(picked));
  let selectStatus = $state('');
  const source = $derived({
    label: t('phenotyping.selection.fromResults', { trial: title }),
    trialDbId: data.trialDbId,
    ...(params.getAll('f.study').length > 0 ? { studyDbIds: params.getAll('f.study') } : {}),
    aggregation: params.get('agg') ?? 'last',
  });
  function add(rows: readonly Row[]) {
    const items = rows.flatMap((row) => itemOf(row, source) ?? []);
    const { refused } = selection.add(items);
    selectStatus =
      refused > 0 ? t('kit.selection.refused', { max: selection.max, count: refused }) : '';
  }
  function toggle(row: Row) {
    const item = itemOf(row, source);
    if (!item) return;
    if (isSelected(sets, row)) selection.remove([item]);
    else add([row]);
  }
  /** Every matching germplasm, read with `keys=all` (at most the selection's maximum). */
  async function selectAll() {
    const url = new URL(`http://x/${data.search}`);
    try {
      const all = await unwrap(
        api.GET('/trials/{trialDbId}/results', {
          params: {
            path: { trialDbId: data.trialDbId },
            query: { ...resultsQuery(url), keys: 'all', pageSize: 1 } as never,
          },
        }),
      );
      add((all.keys?.items ?? []) as Row[]);
    } catch {
      selectStatus = t('phenotyping.selection.failed');
    }
  }

  /** The same address with `change` applied; `undefined` removes a parameter, a list repeats it. */
  function addressWith(change: Record<string, string | string[] | undefined>): string {
    // A local copy that is built and read once, never state.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new URLSearchParams(data.search);
    for (const [key, value] of Object.entries(change)) {
      next.delete(key);
      if (value === undefined) continue;
      for (const item of Array.isArray(value) ? value : [value]) next.append(key, item);
    }
    const query = next.toString();
    return href(path) + (query ? `?${query}` : '');
  }
  const go = (change: Record<string, string | string[] | undefined>) =>
    void goto(addressWith(change), { keep: true });

  /** The filter form: every field of it replaces its parameter; a new filter starts at the first page. */
  function apply(event: SubmitEvent) {
    event.preventDefault();
    const form = new FormData(event.currentTarget as HTMLFormElement);
    const one = (name: string) => {
      const value = form.get(name);
      return typeof value === 'string' ? value : undefined;
    };
    const all = (name: string) => form.getAll(name).filter((v) => typeof v === 'string');
    const studies = all('f.study');
    const everyStudy = answer && studies.length === answer.studies.length;
    const agg = one('agg') ?? 'last';
    go({
      'f.study': everyStudy ? undefined : studies,
      'f.location': all('f.location'),
      'f.season': all('f.season'),
      level: one('level'),
      rows: form.get('rows') === 'germplasm' ? 'germplasm' : undefined,
      agg: agg === 'last' ? undefined : agg,
      at: agg === 'at' ? (one('at') ?? '') : undefined,
      cols: all('cols'),
      page: undefined,
      // A sort by a column that is no longer shown would be refused.
      sort: params.get('sort')?.startsWith('v.') ? undefined : (params.get('sort') ?? undefined),
    });
  }

  // The choice in the form, reset whenever the address changes.
  let agg = $derived(params.get('agg') ?? 'last');

  const sort = $derived<Sort | undefined>(
    params.get('sort')
      ? { key: params.get('sort')!, direction: params.get('dir') === 'desc' ? 'desc' : 'asc' }
      : undefined,
  );
  const facetLabel: Record<string, string> = $derived({
    location: t('phenotyping.facet.location'),
    season: t('phenotyping.facet.season'),
  });
  const selected = (facet: string, value: string) => params.getAll(`f.${facet}`).includes(value);
  const shownColumns = $derived(new Set(answer?.columns.map((c) => c.observationVariableDbId)));

  function cellText(row: Row, id: string, decimals: number | null): string {
    const cell = row.cells[id];
    if (!cell) return '';
    const value =
      cell.several && cell.value === ''
        ? t('phenotyping.results.differ')
        : cell.number !== null
          ? formatNumber(cell.number, locale(), decimals)
          : cell.value;
    const marks = [
      cell.several && cell.value !== '' ? '*' : '',
      cell.points > 1 ? ` (${cell.points})` : '',
    ];
    return value + marks.join('');
  }

  const columns = $derived<Column<Row>[]>(
    answer
      ? [
          {
            key: 'name',
            header: germplasmRows
              ? t('phenotyping.column.germplasm')
              : t('phenotyping.column.unit'),
            sortable: true,
            rowHeader: true,
            cell: nameCell,
          },
          ...(germplasmRows
            ? [{ key: 'units', header: t('phenotyping.column.units'), value: (r: Row) => r.units }]
            : [
                {
                  key: 'germplasm',
                  header: t('phenotyping.column.germplasm'),
                  sortable: true,
                  cell: germplasmCell,
                },
                {
                  key: 'study',
                  header: t('phenotyping.column.study'),
                  sortable: true,
                  value: (r: Row) =>
                    r.studyDbIds
                      .map((id) => answer.studies.find((s) => s.studyDbId === id)?.studyName ?? id)
                      .join(', '),
                },
                ...answer.relationshipLevels.map((level) => ({
                  key: `level.${level}`,
                  header: level,
                  value: (r: Row) => r.levels[level] ?? '',
                })),
              ]),
          ...answer.columns.map((column) => ({
            key: `v.${column.observationVariableDbId}`,
            header: column.units
              ? `${column.observationVariableName} (${column.units})`
              : column.observationVariableName,
            sortable: true,
            class: column.dataType === 'Numerical' ? 'text-right' : '',
            value: (r: Row) => cellText(r, column.observationVariableDbId, null),
          })),
        ]
      : [],
  );
</script>

{#snippet nameCell(row: Row)}
  {#if germplasmRows && row.germplasmDbId && answer?.germplasmPages && germplasmPath(row.germplasmDbId)}
    <a class="link" href={href(germplasmPath(row.germplasmDbId)!)}>{row.name ?? row.key}</a>
  {:else if !germplasmRows && unitPath(row.key)}
    <!-- A unit row's key is its observationUnitDbId: the unit's page (ADR-0009, section 6). -->
    <a class="link" href={href(unitPath(row.key)!)}>{row.name ?? row.key}</a>
  {:else}
    {row.name ?? row.key}
  {/if}
{/snippet}
{#snippet germplasmCell(row: Row)}
  {#if row.germplasmDbId && answer?.germplasmPages && germplasmPath(row.germplasmDbId)}
    <a class="link" href={href(germplasmPath(row.germplasmDbId)!)}>
      {row.germplasmName ?? row.germplasmDbId}
    </a>
  {:else}
    {row.germplasmName ?? row.germplasmDbId ?? ''}
  {/if}
{/snippet}

<svelte:head><title>{title}</title></svelte:head>

<div class="flex flex-col gap-6">
  <Breadcrumb
    items={[
      { label: t('nav.section.explore') },
      { label: t('phenotyping.trials.title'), href: href('/trials/results') },
      { label: title },
    ]}
  />
  <h1 class="text-3xl font-bold tracking-tight">{title}</h1>

  {#if navigating()}
    <p role="status" class="text-muted">{t('phenotyping.results.reading')}</p>
  {/if}

  {#if data.failure}
    <Failure
      failure={data.failure}
      reset={href(path)}
      onretry={() => void goto(href(path) + data.search, { replace: true })}
      narrow={(studyDbId) => addressWith({ 'f.study': [studyDbId], page: undefined })}
    />
  {:else if answer}
    <p>
      {t('phenotyping.results.lead', {
        observations: formatNumber(answer.observations, locale()),
        studies: answer.studies.filter((s) => s.chosen).length,
      })}
    </p>

    <form class="flex flex-col gap-4" onsubmit={apply}>
      <div class="flex flex-wrap gap-6">
        <fieldset class="flex flex-col gap-1">
          <legend class="font-medium">{t('phenotyping.filter.studies')}</legend>
          {#each answer.studies as study (study.studyDbId)}
            <label class="flex items-center gap-2">
              <input
                type="checkbox"
                class="checkbox checkbox-sm"
                name="f.study"
                value={study.studyDbId}
                checked={study.chosen}
              />
              {study.studyName ?? study.studyDbId}
              {#if study.locationName}<span class="text-muted text-sm">
                  {study.locationName}
                </span>{/if}
            </label>
          {/each}
        </fieldset>

        {#each answer.facets.filter((facet) => facet.options.length > 0) as facet (facet.id)}
          <fieldset class="flex flex-col gap-1">
            <legend class="font-medium">{facetLabel[facet.id] ?? facet.id}</legend>
            {#each facet.options as option (option.value)}
              <label class="flex items-center gap-2">
                <input
                  type="checkbox"
                  class="checkbox checkbox-sm"
                  name="f.{facet.id}"
                  value={option.value}
                  checked={selected(facet.id, option.value)}
                />
                {option.label} <span class="text-muted text-sm">({option.count})</span>
              </label>
            {/each}
          </fieldset>
        {/each}

        <div class="flex flex-col gap-3">
          {#if answer.levels.length > 1}
            <label class="flex flex-col gap-1">
              <span class="font-medium">{t('phenotyping.filter.level')}</span>
              <select name="level" class="select select-sm">
                {#each answer.levels as level (level.levelName)}
                  <option value={level.levelName} selected={level.levelName === answer.level}>
                    {level.levelName === '-' ? t('phenotyping.filter.noLevel') : level.levelName} ({level.units})
                  </option>
                {/each}
              </select>
            </label>
          {/if}
          <fieldset class="flex flex-col gap-1">
            <legend class="font-medium">{t('phenotyping.filter.rows')}</legend>
            <label class="flex items-center gap-2">
              <input
                type="radio"
                class="radio radio-sm"
                name="rows"
                value="units"
                checked={!germplasmRows}
              />
              {t('phenotyping.filter.rowsUnits')}
            </label>
            <label class="flex items-center gap-2">
              <input
                type="radio"
                class="radio radio-sm"
                name="rows"
                value="germplasm"
                checked={germplasmRows}
              />
              {t('phenotyping.filter.rowsGermplasm')}
            </label>
          </fieldset>
          <label class="flex flex-col gap-1">
            <span class="font-medium">{t('phenotyping.filter.agg')}</span>
            <select name="agg" class="select select-sm" bind:value={agg}>
              {#each ['last', 'first', 'mean', 'max', 'min', 'at'] as mode (mode)}
                <option value={mode}>{t(`phenotyping.agg.${mode}`)}</option>
              {/each}
            </select>
          </label>
          {#if agg === 'at'}
            <label class="flex flex-col gap-1">
              <span class="font-medium">{t('phenotyping.filter.at')}</span>
              <select name="at" class="select select-sm">
                {#each answer.days as day (day)}
                  <option value={day} selected={params.get('at') === day}>{day}</option>
                {/each}
              </select>
            </label>
          {/if}
        </div>
      </div>

      <details class="rounded border border-base-300 p-3">
        <summary class="cursor-pointer font-medium">
          {t('phenotyping.filter.columns', {
            shown: answer.columns.length,
            all: answer.variables.length,
          })}
        </summary>
        <fieldset class="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          <legend class="sr-only">{t('phenotyping.filter.columnsLegend')}</legend>
          {#each answer.variables as variable (variable.observationVariableDbId)}
            <label class="flex items-center gap-2">
              <input
                type="checkbox"
                class="checkbox checkbox-sm"
                name="cols"
                value={variable.observationVariableDbId}
                checked={shownColumns.has(variable.observationVariableDbId)}
              />
              {variable.observationVariableName}
            </label>
          {/each}
        </fieldset>
      </details>
      <div>
        <button type="submit" class="btn btn-primary btn-sm">
          {t('phenotyping.filter.apply')}
        </button>
      </div>
    </form>

    {#if answer.columns.length > 0}
      <nav aria-labelledby="results-distributions" class="flex flex-col gap-1">
        <h2 id="results-distributions" class="text-lg font-semibold">
          {t('phenotyping.results.distributions')}
        </h2>
        <ul class="flex flex-wrap gap-x-4 gap-y-1">
          {#each answer.columns as column (column.observationVariableDbId)}
            {@const to = distributionPath(data.trialDbId, column.observationVariableDbId)}
            {#if to}
              <li>
                <a class="link" href={href(to) + sharedSearch(data.search)}>
                  {column.observationVariableName}
                </a>
              </li>
            {/if}
          {/each}
        </ul>
      </nav>
    {/if}

    {#if answer.columns.some((column) => column.fellBack)}
      <p class="text-sm">
        {t('phenotyping.results.fellBack', {
          variables: answer.columns
            .filter((column) => column.fellBack)
            .map((column) => column.observationVariableName)
            .join(', '),
        })}
      </p>
    {/if}
    <p class="text-muted text-sm">{t('phenotyping.results.legend')}</p>

    <DataTable
      caption={t('phenotyping.results.caption', { trial: title })}
      {columns}
      rows={answer.result}
      rowKey={(row: Row) => row.key}
      {sort}
      onsort={(next: Sort) => go({ sort: next.key, dir: next.direction, page: undefined })}
      page={answer.metadata.currentPage}
      pageSize={answer.metadata.pageSize}
      total={answer.metadata.totalCount}
      onpage={(page: number) => go({ page: String(page) })}
      onpagesize={(pageSize: number) => go({ pageSize: String(pageSize), page: undefined })}
      empty={t('phenotyping.results.empty')}
      select={{
        selected: (row: Row) => isSelected(sets, row),
        label: (row: Row) =>
          t('phenotyping.selection.select', {
            name: row.germplasmName ?? row.germplasmDbId ?? row.key,
          }),
        can: (row: Row) => row.germplasmDbId !== null,
        ontoggle: toggle,
        onpage: (rows: Row[], on: boolean) => {
          if (on) add(rows);
          else selection.remove(rows.flatMap((row) => itemOf(row, source) ?? []));
        },
        all: { total: answer.metadata.totalCount, onselect: () => void selectAll() },
      }}
    />
    <p class="text-sm" role="status" aria-live="polite">{selectStatus}</p>
    <SelectionBar {selection} filename="divportal-selection.csv" />
  {/if}
</div>
