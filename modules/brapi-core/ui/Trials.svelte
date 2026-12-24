<script lang="ts">
  // Explore › Trials: the trials of the BrAPI server, each with a link to its studies.
  import { getShell, type Column } from '@divportal/ui-kit';
  import { filteredPath } from '@divportal/contracts/facet-values';
  import ExploreList from './ExploreList.svelte';
  import Name from './Name.svelte';
  import type { TrialsData } from './loaders.ts';

  let { data }: { data: TrialsData } = $props();
  const { t, href } = getShell();
  type Row = NonNullable<TrialsData['answer']>['result'][number];
</script>

{#snippet name(row: Row)}<Name name={row.trialName} id={row.trialDbId} />{/snippet}
{#snippet studies(row: Row)}
  {#if row.studyCount > 0}
    <a class="link" href={href(filteredPath('/studies', 'trial', row.trialDbId))}>
      {t('explore.studyCount', { count: row.studyCount })}
    </a>
  {:else}{t('explore.studyCount', { count: 0 })}{/if}
{/snippet}

<ExploreList
  title={t('explore.trials.title')}
  lead={t('explore.trials.lead')}
  path="/trials"
  search={data.search}
  answer={data.answer}
  failure={data.failure}
  facetLabels={{
    program: t('explore.facet.program'),
    location: t('explore.facet.location'),
    crop: t('explore.facet.crop'),
  }}
  columns={[
    { key: 'name', header: t('explore.column.name'), sortable: true, rowHeader: true, cell: name },
    {
      key: 'program',
      header: t('explore.column.program'),
      sortable: true,
      value: (r) => r.programName,
    },
    {
      key: 'startDate',
      header: t('explore.column.start'),
      sortable: true,
      value: (r) => r.startDate,
    },
    { key: 'endDate', header: t('explore.column.end'), sortable: true, value: (r) => r.endDate },
    { key: 'studies', header: t('explore.column.studies'), sortable: true, cell: studies },
  ] satisfies Column<Row>[]}
  rowKey={(row: Row) => row.trialDbId}
  empty={t('explore.trials.empty')}
/>
