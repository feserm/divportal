<script lang="ts" generics="Row">
  // A catalogue list of brapi.phenotyping (DivPortal ADR-0009, section 5), after brapi.core's ExploreList: the faceted
  // search over the rows the route counted, and the table with its sort and pages, all in the address so a filtered
  // list can be shared. A failure of the BrAPI server is a message with "Try again", never the error page.
  import type { Snippet } from 'svelte';
  import {
    Alert,
    Breadcrumb,
    DataTable,
    FacetSearch,
    getShell,
    parseFacets,
    type Column,
    type FacetDefinition,
    type Sort,
  } from '@divportal/ui-kit';
  import type { Failure } from './loaders.ts';

  interface Answer {
    metadata: { currentPage: number; pageSize: number; totalCount: number };
    result: Row[];
    facets: { id: string; options: { value: string; label: string; count: number }[] }[];
  }

  let {
    title,
    lead,
    path,
    search,
    answer,
    failure,
    facetLabels,
    columns,
    rowKey,
    empty,
    above,
  }: {
    title: string;
    lead: string;
    path: string;
    /** The address's query (`?q=…&f.location=…`). */
    search: string;
    answer: Answer | undefined;
    failure: Failure | undefined;
    /** The heading of each facet, by its id. */
    facetLabels: Record<string, string>;
    columns: readonly Column<Row>[];
    rowKey: (row: Row) => string;
    empty: string;
    /** Drawn between the search and the table (the map of the locations). */
    above?: Snippet<[Row[]]>;
  } = $props();

  const { t, href, goto } = getShell();

  const params = $derived(new URLSearchParams(search));
  // A facet with nothing to offer is left out (the season facet of a server without seasons has no options).
  const definitions = $derived<FacetDefinition[]>(
    (answer?.facets ?? [])
      .filter((facet) => facet.options.length > 0)
      .map((facet) => ({
        id: facet.id,
        label: facetLabels[facet.id] ?? facet.id,
        type: 'checkbox' as const,
        options: facet.options,
      })),
  );
  const state = $derived(parseFacets(params, definitions));
  const sort = $derived<Sort | undefined>(
    params.get('sort')
      ? { key: params.get('sort')!, direction: params.get('dir') === 'desc' ? 'desc' : 'asc' }
      : undefined,
  );

  /** The same address with `change` applied; a new sort or page size starts at the first page. */
  function go(change: Record<string, string | undefined>) {
    // A local copy that is built and read once, never state.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new URLSearchParams(search);
    for (const [key, value] of Object.entries(change)) {
      if (value === undefined) next.delete(key);
      else next.set(key, value);
    }
    const query = next.toString();
    void goto(href(path) + (query ? `?${query}` : ''), { keep: true });
  }

  const retry = () => void goto(href(path) + search, { replace: true });
</script>

<svelte:head><title>{title}</title></svelte:head>

<div class="flex flex-col gap-6">
  <Breadcrumb items={[{ label: t('nav.section.explore') }, { label: title }]} />
  <h1 class="text-3xl font-bold tracking-tight">{title}</h1>
  <p>{lead}</p>

  {#if failure}
    <Alert kind={failure.kind === 'invalid' ? 'warning' : 'error'}>
      {#if failure.kind === 'busy'}
        {t('phenotyping.failure.busy', { seconds: failure.retryAfterSeconds })}
      {:else if failure.kind === 'unavailable'}
        {t('phenotyping.failure.unavailable')}
      {:else if failure.kind === 'too-large'}
        {t('phenotyping.failure.tooLarge')}
      {:else}
        {t('phenotyping.failure.invalid')}
      {/if}
    </Alert>
    <div>
      {#if failure.kind === 'invalid'}
        <a class="btn btn-sm" href={href(path)}>{t('phenotyping.failure.reset')}</a>
      {:else if failure.kind !== 'too-large'}
        <button type="button" class="btn btn-sm" onclick={retry}>
          {t('phenotyping.failure.retry')}
        </button>
      {/if}
    </div>
  {:else if answer}
    <FacetSearch
      {definitions}
      {state}
      q={params.get('q') ?? ''}
      total={answer.metadata.totalCount}
      {path}
    >
      {@render above?.(answer.result)}
      <DataTable
        caption={title}
        {columns}
        rows={answer.result}
        {rowKey}
        {sort}
        onsort={(next: Sort) => go({ sort: next.key, dir: next.direction, page: undefined })}
        page={answer.metadata.currentPage}
        pageSize={answer.metadata.pageSize}
        total={answer.metadata.totalCount}
        onpage={(page: number) => go({ page: String(page) })}
        onpagesize={(pageSize: number) => go({ pageSize: String(pageSize), page: undefined })}
        {empty}
      />
    </FacetSearch>
  {/if}
</div>
