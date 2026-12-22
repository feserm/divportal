<script lang="ts">
  // Explore › Germplasm › one germplasm (DivPortal ADR-0006, section 3): what the BrAPI server says about it, its PUI
  // with "Copy", its origin on a map, and the sections of the registry `germplasm.section` (brapi.germplasm's own: the
  // MCPD passport and the studies it was observed in). Every value is the server's, shown as escaped text.
  import type { UiSectionProps } from '@divportal/contracts';
  import { Alert, Breadcrumb, Chart, getShell, type ChartSpec } from '@divportal/ui-kit';
  import CopyPui from './CopyPui.svelte';
  import External from './External.svelte';
  import type { GermplasmContext } from './germplasm-context.ts';
  import type { GermplasmData } from './loaders.ts';
  import Name from './Name.svelte';
  import { germplasmPath } from './paths.ts';

  let { data }: { data: GermplasmData } = $props();
  const { t, href, goto, Widget } = getShell();

  const g = $derived(data.germplasm);
  const title = $derived(g?.germplasmName ?? g?.defaultDisplayName ?? data.germplasmDbId);
  const context = $derived<UiSectionProps<GermplasmContext> | undefined>(
    g
      ? {
          context: {
            germplasmDbId: g.germplasmDbId,
            germplasmPUI: g.germplasmPUI,
            germplasmName: g.germplasmName,
          },
        }
      : undefined,
  );
  const name = $derived(
    g?.scientificName
      ? [g.scientificName, g.subtaxaAuthority ?? g.speciesAuthority].filter((p) => p).join(' ')
      : null,
  );
  const status = $derived(
    g ? [g.biologicalStatusCode, g.biologicalStatus].filter((p) => p).join(' – ') : '',
  );
  const institute = $derived(
    g
      ? [g.instituteName, g.instituteCode && `(${g.instituteCode})`].filter((p) => p).join(' ')
      : '',
  );
  const seedSource = $derived(
    g ? [g.seedSource, g.seedSourceDescription].filter((p) => p).join(' – ') : '',
  );
  const map = $derived<ChartSpec | undefined>(
    g && g.origin.points.length > 0
      ? {
          type: 'map',
          categories: g.origin.points.map(
            (p) => `${p.latitude.toFixed(4)}, ${p.longitude.toFixed(4)}`,
          ),
          series: [
            { name: t('germplasm.map.longitude'), values: g.origin.points.map((p) => p.longitude) },
            { name: t('germplasm.map.latitude'), values: g.origin.points.map((p) => p.latitude) },
          ],
          unit: '°',
        }
      : undefined,
  );
  const retry = () => {
    const path = germplasmPath(data.germplasmDbId);
    if (path) void goto(href(path), { replace: true });
  };
</script>

<svelte:head><title>{title}</title></svelte:head>

<div class="flex flex-col gap-6">
  <Breadcrumb
    items={[
      { label: t('nav.section.explore') },
      { label: t('germplasm.search.title'), href: href('/germplasm') },
      { label: title },
    ]}
  />

  {#if data.failure}
    <h1 class="text-2xl font-bold">{t('germplasm.page.title')}</h1>
    <Alert kind="error">
      {data.failure.kind === 'busy'
        ? t('germplasm.failure.busy', { seconds: data.failure.retryAfterSeconds })
        : t('germplasm.failure.unavailable')}
    </Alert>
    <div>
      <button type="button" class="btn btn-sm" onclick={retry}>
        {t('germplasm.failure.retry')}
      </button>
    </div>
  {:else if g}
    <header class="flex flex-col gap-2">
      <h1 class="text-2xl font-bold">
        <Name name={g.germplasmName ?? g.defaultDisplayName} id={g.germplasmDbId} />
      </h1>
      {#if name}<p class="italic">{name}</p>{/if}
      <div class="flex flex-col gap-1">
        <span class="font-medium">{t('germplasm.pui.label')}</span>
        {#if g.germplasmPUI}
          <CopyPui pui={g.germplasmPUI} />
          {#if g.puiLink}
            <span class="text-sm">
              <External href={g.puiLink} text={t('germplasm.pui.open')} />
            </span>
          {/if}
        {:else}
          <span class="italic opacity-70">{t('germplasm.noPui')}</span>
        {/if}
      </div>
    </header>

    <section aria-labelledby="germplasm-facts" class="flex flex-col gap-2">
      <h2 id="germplasm-facts" class="text-lg font-semibold">{t('germplasm.page.facts')}</h2>
      <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {#if g.accessionNumber}
          <dt class="font-medium">{t('germplasm.column.accessionNumber')}</dt>
          <dd>{g.accessionNumber}</dd>
        {/if}
        {#if g.defaultDisplayName && g.defaultDisplayName !== g.germplasmName}
          <dt class="font-medium">{t('germplasm.page.displayName')}</dt>
          <dd>{g.defaultDisplayName}</dd>
        {/if}
        {#if g.commonCropName}
          <dt class="font-medium">{t('germplasm.column.crop')}</dt>
          <dd>{g.commonCropName}</dd>
        {/if}
        {#if institute}
          <dt class="font-medium">{t('germplasm.column.institute')}</dt>
          <dd>{institute}</dd>
        {/if}
        {#if g.countryOfOriginCode}
          <dt class="font-medium">{t('germplasm.column.origin')}</dt>
          <dd>{g.countryOfOriginCode}</dd>
        {/if}
        {#if status}
          <dt class="font-medium">{t('germplasm.page.biologicalStatus')}</dt>
          <dd>{status}</dd>
        {/if}
        {#if g.acquisitionDate}
          <dt class="font-medium">{t('germplasm.page.acquisitionDate')}</dt>
          <dd>{g.acquisitionDate}</dd>
        {/if}
        {#if g.pedigree}
          <dt class="font-medium">{t('germplasm.page.pedigree')}</dt>
          <dd class="break-all">{g.pedigree}</dd>
        {/if}
        {#if g.breedingMethodName}
          <dt class="font-medium">{t('germplasm.page.breedingMethod')}</dt>
          <dd>{g.breedingMethodName}</dd>
        {/if}
        {#if seedSource}
          <dt class="font-medium">{t('germplasm.page.seedSource')}</dt>
          <dd class="whitespace-pre-line">{seedSource}</dd>
        {/if}
        {#if g.collection}
          <dt class="font-medium">{t('germplasm.page.collection')}</dt>
          <dd>{g.collection}</dd>
        {/if}
        {#if g.synonyms.length > 0}
          <dt class="font-medium">{t('germplasm.page.synonyms')}</dt>
          <dd>
            <ul>
              {#each g.synonyms as s, index (index)}
                <li>
                  {s.synonym}{#if s.type}<span class="opacity-70"> ({s.type})</span>{/if}
                </li>
              {/each}
            </ul>
          </dd>
        {/if}
        {#if g.donors.length > 0}
          <dt class="font-medium">{t('germplasm.page.donors')}</dt>
          <dd>
            <ul>
              {#each g.donors as d, index (index)}
                <li>
                  {[d.donorInstituteCode, d.donorAccessionNumber].filter((p) => p).join(': ')}
                </li>
              {/each}
            </ul>
          </dd>
        {/if}
        {#if g.storageTypes.length > 0}
          <dt class="font-medium">{t('germplasm.page.storage')}</dt>
          <dd>
            <ul>
              {#each g.storageTypes as s, index (index)}
                <li>{[s.code, s.description].filter((p) => p).join(' – ')}</li>
              {/each}
            </ul>
          </dd>
        {/if}
        {#if g.taxonIds.length > 0}
          <dt class="font-medium">{t('germplasm.page.taxonIds')}</dt>
          <dd>
            <ul>
              {#each g.taxonIds as taxon, index (index)}
                <li>
                  {#if taxon.sourceName}<span class="opacity-70">{taxon.sourceName}: </span>{/if}
                  {#if taxon.link}<External
                      href={taxon.link}
                      text={taxon.taxonId}
                    />{:else}{taxon.taxonId}{/if}
                </li>
              {/each}
            </ul>
          </dd>
        {/if}
        {#if g.documentationURL}
          <dt class="font-medium">{t('germplasm.page.documentation')}</dt>
          <dd><External href={g.documentationURL} text={g.documentationURL} /></dd>
        {/if}
      </dl>
    </section>

    {#if map || g.origin.withoutCoordinates > 0}
      <section aria-labelledby="germplasm-origin" class="flex flex-col gap-2">
        <h2 id="germplasm-origin" class="text-lg font-semibold">{t('germplasm.page.origin')}</h2>
        {#if map}
          <Chart spec={map} label={t('germplasm.map.label')} size="md" />
        {/if}
        {#if g.origin.withoutCoordinates > 0}
          <p class="text-sm opacity-80">
            {t('germplasm.map.without', { count: g.origin.withoutCoordinates })}
          </p>
        {/if}
      </section>
    {/if}

    {#each g.sections as section (section.id)}
      <section
        aria-labelledby={`section-${section.id}`}
        class="flex flex-col gap-2"
        data-section={section.id}
      >
        <h2 id={`section-${section.id}`} class="text-lg font-semibold">{t(section.label)}</h2>
        <Widget name={section.component} props={context} />
      </section>
    {/each}
  {/if}
</div>
