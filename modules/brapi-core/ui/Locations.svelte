<script lang="ts">
  // Explore › Locations: where the studies were done, each with a link to its studies, and a map of every location
  // that matches the facets (DivPortal ADR-0005, section 7). The map is drawn on a bundled world outline; the table is
  // its text alternative, and choosing a point opens that location's studies.
  import { Chart, getShell, type ChartSpec, type Column } from '@divportal/ui-kit';
  import { filteredPath } from '../service/facet-values.ts';
  import ExploreList from './ExploreList.svelte';
  import Name from './Name.svelte';
  import type { LocationsData } from './loaders.ts';

  let { data }: { data: LocationsData } = $props();
  const { t, href, goto } = getShell();
  type Row = NonNullable<LocationsData['answer']>['result'][number];

  const map = $derived(data.answer?.map);
  const spec = $derived<ChartSpec | undefined>(
    map && map.points.length > 0
      ? {
          type: 'map',
          categories: map.points.map((point) => point.name),
          series: [
            {
              name: t('explore.locations.longitude'),
              values: map.points.map((point) => point.longitude),
            },
            {
              name: t('explore.locations.latitude'),
              values: map.points.map((point) => point.latitude),
            },
          ],
          unit: '°',
        }
      : undefined,
  );
  function open(index: number) {
    const point = map?.points[index];
    if (point) void goto(href(filteredPath('/studies', 'location', point.locationDbId)));
  }
</script>

{#snippet name(row: Row)}<Name name={row.locationName} id={row.locationDbId} />{/snippet}
{#snippet studies(row: Row)}
  {#if row.studyCount > 0}
    <a class="link" href={href(filteredPath('/studies', 'location', row.locationDbId))}>
      {t('explore.studyCount', { count: row.studyCount })}
    </a>
  {:else}{t('explore.studyCount', { count: 0 })}{/if}
{/snippet}
{#snippet country(row: Row)}{row.countryName ?? row.countryCode ?? ''}{/snippet}
{#snippet mapAbove()}
  {#if spec}
    <Chart {spec} label={t('explore.locations.map')} size="lg" onselect={open} />
  {/if}
  {#if map && map.withoutCoordinates > 0}
    <p class="text-sm opacity-80">
      {t('explore.locations.withoutCoordinates', { count: map.withoutCoordinates })}
    </p>
  {/if}
{/snippet}

<ExploreList
  title={t('explore.locations.title')}
  lead={t('explore.locations.lead')}
  path="/locations"
  search={data.search}
  answer={data.answer}
  failure={data.failure}
  facetLabels={{ country: t('explore.facet.country'), type: t('explore.facet.locationType') }}
  columns={[
    { key: 'name', header: t('explore.column.name'), sortable: true, rowHeader: true, cell: name },
    { key: 'country', header: t('explore.column.country'), sortable: true, cell: country },
    { key: 'type', header: t('explore.column.type'), sortable: true, value: (r) => r.locationType },
    { key: 'institute', header: t('explore.column.institute'), value: (r) => r.instituteName },
    { key: 'studies', header: t('explore.column.studies'), sortable: true, cell: studies },
  ] satisfies Column<Row>[]}
  rowKey={(row: Row) => row.locationDbId}
  above={mapAbove}
  empty={t('explore.locations.empty')}
/>
