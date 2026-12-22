<script lang="ts">
  // Explore › Germplasm (DivPortal ADR-0006, section 2): a search sent to the BrAPI server and paged by it. BrAPI's
  // filters match exactly, so the form says so; there are no facets, no counts per value and no sorting, because
  // the server gives none. The form's values live in the address, so a search can be shared.
  import { Alert, Breadcrumb, DataTable, getShell, type Column } from '@divportal/ui-kit';
  import Name from './Name.svelte';
  import { germplasmPath } from './paths.ts';
  import { SEARCH_FIELDS, type SearchData } from './loaders.ts';

  let { data }: { data: SearchData } = $props();
  const { t, href, goto } = getShell();
  type Row = NonNullable<SearchData['answer']>['result'][number];

  const params = $derived(new URLSearchParams(data.search));
  const searched = $derived(SEARCH_FIELDS.some((field) => params.get(field)));
  // The fields start from the address and are read as a whole on submit; a new address redraws the form.
  const current = $derived(
    Object.fromEntries(SEARCH_FIELDS.map((field) => [field, params.get(field) ?? ''])),
  );
  const multiValue = $derived(data.answer?.multiValue ?? true);
  const moreOpen = $derived(
    !!(params.get('genus') || params.get('species') || params.get('crop') || params.get('list')),
  );

  /** The address of a search: the form's values, and the page when given. */
  function addressOf(values: Record<string, string>, page?: number) {
    // A local copy that is built and read once, never state.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new URLSearchParams();
    for (const field of SEARCH_FIELDS) {
      const value = values[field]?.trim();
      if (value) next.set(field, value);
    }
    const pageSize = params.get('pageSize');
    if (pageSize) next.set('pageSize', pageSize);
    if (page) next.set('page', String(page));
    const query = next.toString();
    return href('/germplasm') + (query ? `?${query}` : '');
  }

  function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const text = (field: string) => {
      const value = values.get(field);
      return typeof value === 'string' ? value : '';
    };
    void goto(addressOf(Object.fromEntries(SEARCH_FIELDS.map((f) => [f, text(f)]))), {
      keep: true,
    });
  }

  const toPage = (page: number) => void goto(addressOf(current, page), { keep: true });
  const retry = () => void goto(href('/germplasm') + data.search, { replace: true });
</script>

{#snippet name(row: Row)}
  {@const path = germplasmPath(row.germplasmDbId)}
  {#if path}
    <a class="link" href={href(path)}><Name name={row.germplasmName} id={row.germplasmDbId} /></a>
  {:else}
    <Name name={row.germplasmName} id={row.germplasmDbId} />
  {/if}
{/snippet}

{#snippet pui(row: Row)}
  {#if row.germplasmPUI}
    <span class="break-all">{row.germplasmPUI}</span>
  {:else}
    <span class="italic opacity-70">{t('germplasm.noPui')}</span>
  {/if}
{/snippet}

<svelte:head><title>{t('germplasm.search.title')}</title></svelte:head>

<div class="flex flex-col gap-6">
  <Breadcrumb
    items={[{ label: t('nav.section.explore') }, { label: t('germplasm.search.title') }]}
  />
  <h1 class="text-3xl font-bold tracking-tight">{t('germplasm.search.title')}</h1>
  <p>{t('germplasm.search.lead')}</p>

  {#key data.search}
    <form class="flex flex-col gap-4" role="search" onsubmit={submit}>
      <div class="flex flex-col gap-1">
        <label class="font-medium" for="germplasm-q">{t('germplasm.search.q')}</label>
        <div class="flex flex-wrap gap-2">
          <input
            id="germplasm-q"
            name="q"
            class="input input-bordered w-full max-w-xl"
            maxlength="200"
            autocomplete="off"
            aria-describedby="germplasm-q-hint"
            value={current.q}
          />
          <button type="submit" class="btn btn-primary">{t('germplasm.search.submit')}</button>
          {#if searched}
            <a class="btn btn-ghost" href={href('/germplasm')}>{t('germplasm.search.clear')}</a>
          {/if}
        </div>
        <p id="germplasm-q-hint" class="text-sm opacity-80">{t('germplasm.search.exact')}</p>
      </div>

      <details class="rounded-box border border-base-300 p-3" open={moreOpen}>
        <summary class="cursor-pointer font-medium">{t('germplasm.search.more')}</summary>
        <div class="mt-3 grid gap-4 md:grid-cols-3">
          {#each ['genus', 'species', 'crop'] as const as field (field)}
            <div class="flex flex-col gap-1">
              <label class="font-medium" for={`germplasm-${field}`}>
                {t(`germplasm.search.${field}`)}
              </label>
              <input
                id={`germplasm-${field}`}
                name={field}
                class="input input-bordered"
                maxlength="200"
                autocomplete="off"
                value={current[field]}
              />
            </div>
          {/each}
        </div>
        <p class="mt-2 text-sm opacity-80">{t('germplasm.search.taxonHint')}</p>
        {#if multiValue}
          <div class="mt-4 flex flex-col gap-1">
            <label class="font-medium" for="germplasm-list">{t('germplasm.search.list')}</label>
            <textarea
              id="germplasm-list"
              name="list"
              class="textarea textarea-bordered w-full max-w-xl"
              rows="5"
              aria-describedby="germplasm-list-hint"
              value={current.list}></textarea>
            <p id="germplasm-list-hint" class="text-sm opacity-80">
              {t('germplasm.search.listHint')}
            </p>
          </div>
        {/if}
      </details>
    </form>
  {/key}

  {#if data.failure}
    <Alert
      kind={data.failure.kind === 'busy' || data.failure.kind === 'unavailable'
        ? 'error'
        : 'warning'}
    >
      {#if data.failure.kind === 'busy'}
        {t('germplasm.failure.busy', { seconds: data.failure.retryAfterSeconds })}
      {:else if data.failure.kind === 'unavailable'}
        {data.failure.timeout ? t('germplasm.failure.timeout') : t('germplasm.failure.unavailable')}
      {:else if data.failure.kind === 'not-supported'}
        {t('germplasm.failure.notSupported')}
      {:else}
        {t('germplasm.failure.invalid')}
      {/if}
    </Alert>
    {#if data.failure.kind === 'busy' || data.failure.kind === 'unavailable'}
      <div>
        <button type="button" class="btn btn-sm" onclick={retry}>
          {t('germplasm.failure.retry')}
        </button>
      </div>
    {/if}
  {:else if data.answer}
    {@const answer = data.answer}
    {#if answer.truncated}
      <Alert kind="warning">{t('germplasm.search.truncated')}</Alert>
    {/if}
    <p aria-live="polite">
      {#if answer.total !== null}
        {t(answer.total === 1 ? 'germplasm.search.count.one' : 'germplasm.search.count.other', {
          count: answer.total,
        })}
      {:else}
        {t('germplasm.search.pageOnly', { page: answer.page + 1 })}
      {/if}
    </p>
    <DataTable
      caption={t('germplasm.search.title')}
      columns={[
        { key: 'name', header: t('germplasm.column.name'), rowHeader: true, cell: name },
        {
          key: 'accessionNumber',
          header: t('germplasm.column.accessionNumber'),
          value: (r: Row) => r.accessionNumber,
        },
        { key: 'pui', header: t('germplasm.column.pui'), cell: pui },
        {
          key: 'scientificName',
          header: t('germplasm.column.scientificName'),
          value: (r: Row) => r.scientificName,
          class: 'italic',
        },
        { key: 'crop', header: t('germplasm.column.crop'), value: (r: Row) => r.commonCropName },
        {
          key: 'origin',
          header: t('germplasm.column.origin'),
          value: (r: Row) => r.countryOfOriginCode,
        },
        {
          key: 'institute',
          header: t('germplasm.column.institute'),
          value: (r: Row) => r.instituteCode,
        },
      ] satisfies Column<Row>[]}
      rows={answer.result}
      rowKey={(row: Row) => row.germplasmDbId}
      {...answer.total !== null
        ? {
            page: answer.page,
            pageSize: answer.pageSize,
            total: answer.total,
            onpage: toPage,
          }
        : {}}
      empty={searched ? t('germplasm.search.empty') : t('germplasm.search.none')}
    />
    {#if answer.total === null && (answer.page > 0 || answer.hasMore)}
      <nav class="flex items-center gap-2" aria-label={t('germplasm.search.pages')}>
        <button
          type="button"
          class="btn btn-sm"
          disabled={answer.page === 0}
          onclick={() => toPage(answer.page - 1)}
        >
          {t('germplasm.search.previous')}
        </button>
        <span>{t('germplasm.search.pageOnly', { page: answer.page + 1 })}</span>
        <button
          type="button"
          class="btn btn-sm"
          disabled={!answer.hasMore}
          onclick={() => toPage(answer.page + 1)}
        >
          {t('germplasm.search.next')}
        </button>
      </nav>
    {/if}
  {/if}
</div>
