<script lang="ts">
  // Explore › Studies: the studies of the BrAPI server, by program, trial, location, type, season and crop. The season
  // facet is there only when the server offers `GET seasons` (DivPortal ADR-0005, section 1). A study's name opens its
  // page.
  import { getShell, type Column } from '@divportal/ui-kit';
  import ExploreList from './ExploreList.svelte';
  import Name from './Name.svelte';
  import type { StudiesData } from './loaders.ts';

  let { data }: { data: StudiesData } = $props();
  const { t, href } = getShell();
  type Row = NonNullable<StudiesData['answer']>['result'][number];
</script>

{#snippet name(row: Row)}
  <a class="link" href={href(`/studies/${encodeURIComponent(row.studyDbId)}`)}>
    <Name name={row.studyName} id={row.studyDbId} />
  </a>
{/snippet}

<ExploreList
  title={t('explore.studies.title')}
  lead={t('explore.studies.lead')}
  path="/studies"
  search={data.search}
  answer={data.answer}
  failure={data.failure}
  facetLabels={{
    program: t('explore.facet.program'),
    trial: t('explore.facet.trial'),
    location: t('explore.facet.location'),
    type: t('explore.facet.studyType'),
    season: t('explore.facet.season'),
    crop: t('explore.facet.crop'),
  }}
  columns={[
    { key: 'name', header: t('explore.column.name'), sortable: true, rowHeader: true, cell: name },
    { key: 'type', header: t('explore.column.type'), sortable: true, value: (r) => r.studyType },
    { key: 'trial', header: t('explore.column.trial'), sortable: true, value: (r) => r.trialName },
    {
      key: 'location',
      header: t('explore.column.location'),
      sortable: true,
      value: (r) => r.locationName,
    },
    {
      key: 'seasons',
      header: t('explore.column.seasons'),
      value: (r) => r.seasons.map((season) => season.label).join(', '),
    },
    {
      key: 'startDate',
      header: t('explore.column.start'),
      sortable: true,
      value: (r) => r.startDate,
    },
    { key: 'endDate', header: t('explore.column.end'), sortable: true, value: (r) => r.endDate },
  ] satisfies Column<Row>[]}
  rowKey={(row: Row) => row.studyDbId}
  empty={t('explore.studies.empty')}
/>
