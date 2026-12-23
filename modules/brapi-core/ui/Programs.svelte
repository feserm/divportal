<script lang="ts">
  // Explore › Programs: the programs of the BrAPI server, with links to their trials and studies.
  import { getShell, type Column } from '@divportal/ui-kit';
  import { filteredPath } from '@divportal/contracts/facet-values';
  import ExploreList from './ExploreList.svelte';
  import Name from './Name.svelte';
  import type { ProgramsData } from './loaders.ts';

  let { data }: { data: ProgramsData } = $props();
  const { t, href } = getShell();
  type Row = NonNullable<ProgramsData['answer']>['result'][number];
</script>

{#snippet name(row: Row)}<Name name={row.programName} id={row.programDbId} />{/snippet}
{#snippet links(row: Row)}
  <span class="flex flex-wrap gap-3">
    <a class="link" href={href(filteredPath('/trials', 'program', row.programDbId))}>
      {t('explore.programs.trials')}
    </a>
    <a class="link" href={href(filteredPath('/studies', 'program', row.programDbId))}>
      {t('explore.programs.studies')}
    </a>
  </span>
{/snippet}

<ExploreList
  title={t('explore.programs.title')}
  lead={t('explore.programs.lead')}
  path="/programs"
  search={data.search}
  answer={data.answer}
  failure={data.failure}
  facetLabels={{ crop: t('explore.facet.crop'), type: t('explore.facet.programType') }}
  columns={[
    { key: 'name', header: t('explore.column.name'), sortable: true, rowHeader: true, cell: name },
    { key: 'abbreviation', header: t('explore.column.abbreviation'), sortable: true },
    {
      key: 'crop',
      header: t('explore.column.crop'),
      sortable: true,
      value: (r) => r.commonCropName,
    },
    { key: 'type', header: t('explore.column.type'), sortable: true, value: (r) => r.programType },
    { key: 'links', header: t('explore.column.links'), cell: links },
  ] satisfies Column<Row>[]}
  rowKey={(row: Row) => row.programDbId}
  empty={t('explore.programs.empty')}
/>
