<script lang="ts">
  // The study page's section "Variables observed" (registry `study.section`, needs `GET variables`): the variables of
  // the study with their trait, method and scale, as the server names them.
  import type { UiSectionProps } from '@divportal/contracts';
  import { unwrap } from '@divportal/contracts/client';
  import { DataTable, getShell, type Column } from '@divportal/ui-kit';
  import { failureOfList, type ListFailure } from './loaders.ts';
  import Name from './Name.svelte';
  import SectionFailure from './SectionFailure.svelte';
  import type { StudyContext } from './study-context.ts';

  let { context }: UiSectionProps<StudyContext> = $props();
  const { t, api } = getShell();

  type Row = {
    observationVariableDbId: string;
    name: string | null;
    pui: string | null;
    trait: string | null;
    method: string | null;
    scale: string | null;
    dataType: string | null;
  };
  let rows = $state.raw<Row[]>();
  let failure = $state<ListFailure>();

  async function load() {
    failure = undefined;
    try {
      const answer = await unwrap(
        api.GET('/studies/{studyDbId}/variables', {
          params: { path: { studyDbId: context.studyDbId } },
        }),
      );
      rows = answer.result;
    } catch (error) {
      failure = failureOfList(error);
    }
  }
  $effect(() => {
    void load();
  });
</script>

{#snippet name(row: Row)}<Name name={row.name} id={row.observationVariableDbId} />{/snippet}

{#if failure}
  <SectionFailure {failure} onretry={load} />
{:else if rows === undefined}
  <p class="text-sm">{t('explore.loading')}</p>
{:else}
  <DataTable
    caption={t('explore.study.variables')}
    columns={[
      {
        key: 'name',
        header: t('explore.column.name'),
        sortable: true,
        rowHeader: true,
        cell: name,
      },
      { key: 'trait', header: t('explore.column.trait'), sortable: true },
      { key: 'method', header: t('explore.column.method'), sortable: true },
      { key: 'scale', header: t('explore.column.scale'), sortable: true },
      { key: 'dataType', header: t('explore.column.dataType'), sortable: true },
    ] satisfies Column<Row>[]}
    {rows}
    rowKey={(row: Row) => row.observationVariableDbId}
    empty={t('explore.study.noVariables')}
  />
{/if}
