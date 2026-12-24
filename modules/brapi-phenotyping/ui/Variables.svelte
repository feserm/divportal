<script lang="ts">
  // Explore › Variables: the observation variables of the BrAPI server, with their trait, method and scale.
  import { getShell, type Column } from '@divportal/ui-kit';
  import CatalogueList from './CatalogueList.svelte';
  import type { VariablesData } from './loaders.ts';
  import { variablePath } from './paths.ts';

  let { data }: { data: VariablesData } = $props();
  const { t, href } = getShell();
  type Row = NonNullable<VariablesData['answer']>['result'][number];
</script>

{#snippet name(row: Row)}
  {@const path = variablePath(row.observationVariableDbId)}
  {#if path}
    <a class="link" href={href(path)}>{row.observationVariableName}</a>
  {:else}
    {row.observationVariableName}
  {/if}
{/snippet}
{#snippet scale(row: Row)}
  {[row.scaleName, row.units && row.units !== row.scaleName ? `(${row.units})` : null]
    .filter((p) => p)
    .join(' ')}
{/snippet}

<CatalogueList
  title={t('phenotyping.variables.title')}
  lead={t('phenotyping.variables.lead')}
  path="/variables"
  search={data.search}
  answer={data.answer}
  failure={data.failure}
  facetLabels={{
    dataType: t('phenotyping.facet.dataType'),
    traitClass: t('phenotyping.facet.traitClass'),
    crop: t('phenotyping.facet.crop'),
  }}
  columns={[
    {
      key: 'name',
      header: t('phenotyping.column.variable'),
      sortable: true,
      rowHeader: true,
      cell: name,
    },
    {
      key: 'trait',
      header: t('phenotyping.column.trait'),
      sortable: true,
      value: (r) => r.traitName,
    },
    { key: 'method', header: t('phenotyping.column.method'), value: (r) => r.methodName },
    { key: 'scale', header: t('phenotyping.column.scale'), cell: scale },
    {
      key: 'dataType',
      header: t('phenotyping.column.dataType'),
      sortable: true,
      value: (r) => r.dataType,
    },
  ] satisfies Column<Row>[]}
  rowKey={(row: Row) => row.observationVariableDbId}
  empty={t('phenotyping.variables.empty')}
/>
