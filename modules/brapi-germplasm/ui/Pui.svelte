<script lang="ts">
  // A link by PUI (`/germplasm/pui?id=<PUI>`, DivPortal ADR-0006, section 6). One match has already gone to its page;
  // here the reader learns that this server has no germplasm with the PUI, or several, to choose from.
  import { Alert, Breadcrumb, getShell } from '@divportal/ui-kit';
  import type { PuiData } from './loaders.ts';
  import Name from './Name.svelte';
  import { germplasmPath } from './paths.ts';

  let { data }: { data: PuiData } = $props();
  const { t, href, goto } = getShell();
  const retry = () =>
    void goto(href(`/germplasm/pui?id=${encodeURIComponent(data.pui)}`), { replace: true });
</script>

<svelte:head><title>{t('germplasm.byPui.title')}</title></svelte:head>

<div class="flex flex-col gap-6">
  <Breadcrumb
    items={[
      { label: t('nav.section.explore') },
      { label: t('germplasm.search.title'), href: href('/germplasm') },
      { label: t('germplasm.byPui.title') },
    ]}
  />
  <h1 class="text-3xl font-bold tracking-tight">{t('germplasm.byPui.title')}</h1>
  {#if data.pui}<p class="break-all font-mono">{data.pui}</p>{/if}

  {#if data.failure}
    <Alert kind={data.failure.kind === 'invalid' ? 'warning' : 'error'}>
      {#if data.failure.kind === 'busy'}
        {t('germplasm.failure.busy', { seconds: data.failure.retryAfterSeconds })}
      {:else if data.failure.kind === 'unavailable'}
        {t('germplasm.failure.unavailable')}
      {:else}
        {t('germplasm.byPui.invalid')}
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
    {#if data.answer.matches.length === 0}
      <Alert kind="info">{t('germplasm.byPui.none')}</Alert>
    {:else}
      <p>{t('germplasm.byPui.several')}</p>
      <ul class="list-disc pl-6">
        {#each data.answer.matches as match (match.germplasmDbId)}
          {@const path = germplasmPath(match.germplasmDbId)}
          <li>
            {#if path}
              <a class="link" href={href(path)}>
                <Name name={match.germplasmName} id={match.germplasmDbId} />
              </a>
            {:else}
              <Name name={match.germplasmName} id={match.germplasmDbId} />
            {/if}
            {#if match.accessionNumber}<span class="opacity-70">
                ({match.accessionNumber})
              </span>{/if}
          </li>
        {/each}
      </ul>
      {#if data.answer.more}<p class="text-sm opacity-80">{t('germplasm.byPui.more')}</p>{/if}
    {/if}
  {/if}
</div>
