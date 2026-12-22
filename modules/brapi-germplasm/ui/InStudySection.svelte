<script lang="ts">
  // brapi.core's study page, section "Germplasm in this study" (registry `study.section`, contributed by
  // brapi.germplasm; needs `GET observationunits`): the germplasm of the study's units, each linking to its page, with
  // its PUI where the server's germplasm search gives it (DivPortal ADR-0006, section 7).
  import type { UiSectionProps } from '@divportal/contracts';
  import { unwrap } from '@divportal/contracts/client';
  import { DataTable, getShell, type Column } from '@divportal/ui-kit';
  import { failureOf, type Failure } from './loaders.ts';
  import Name from './Name.svelte';
  import { germplasmPath } from './paths.ts';
  import SectionFailure from './SectionFailure.svelte';

  // The part of brapi.core's `StudyContext` this section reads.
  let { context }: UiSectionProps<{ studyDbId: string }> = $props();
  const { t, api, href } = getShell();

  type Answer = {
    germplasm: {
      germplasmDbId: string;
      germplasmName: string | null;
      germplasmPUI: string | null;
      units: number;
    }[];
    totalUnits: number;
    complete: boolean;
    withoutGermplasm: number;
  };
  type Row = Answer['germplasm'][number];
  let answer = $state.raw<Answer>();
  let failure = $state<Failure>();

  async function load() {
    failure = undefined;
    try {
      answer = await unwrap(
        api.GET('/studies/{studyDbId}/germplasm', {
          params: { path: { studyDbId: context.studyDbId } },
        }),
      );
    } catch (error) {
      failure = failureOf(error);
    }
  }
  $effect(() => {
    void load();
  });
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
  {#if row.germplasmPUI}<span class="break-all">{row.germplasmPUI}</span>{/if}
{/snippet}

{#if failure}
  <SectionFailure {failure} onretry={load} />
{:else if answer === undefined}
  <p class="text-sm">{t('germplasm.loading')}</p>
{:else if answer.germplasm.length === 0}
  <p>{t('germplasm.inStudy.none')}</p>
{:else}
  {#if !answer.complete}
    <p class="text-sm opacity-80">
      {t('germplasm.inStudy.incomplete', {
        count: answer.germplasm.length,
        units: answer.totalUnits,
      })}
    </p>
  {/if}
  <DataTable
    caption={t('germplasm.inStudy.title')}
    columns={[
      { key: 'name', header: t('germplasm.column.name'), rowHeader: true, cell: name },
      { key: 'pui', header: t('germplasm.column.pui'), cell: pui },
      {
        key: 'units',
        header: t('germplasm.column.units'),
        value: (r: Row) => r.units,
        class: 'text-right tabular-nums',
      },
    ] satisfies Column<Row>[]}
    rows={answer.germplasm}
    rowKey={(row: Row) => row.germplasmDbId}
  />
{/if}
