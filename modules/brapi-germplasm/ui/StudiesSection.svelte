<script lang="ts">
  // The germplasm page's section "Studies" (registry `germplasm.section`, needs `GET observationunits`): the studies
  // its units are in, with brapi.core's study page as the link while that module is on. At most 5,000 units are read.
  import type { UiSectionProps } from '@divportal/contracts';
  import { unwrap } from '@divportal/contracts/client';
  import { DataTable, getShell, type Column } from '@divportal/ui-kit';
  import type { GermplasmContext } from './germplasm-context.ts';
  import { failureOf, type Failure } from './loaders.ts';
  import Name from './Name.svelte';
  import { studyPath } from './paths.ts';
  import SectionFailure from './SectionFailure.svelte';

  let { context }: UiSectionProps<GermplasmContext> = $props();
  const { t, api, href } = getShell();

  type Answer = {
    studies: {
      studyDbId: string;
      studyName: string | null;
      trialName: string | null;
      locationName: string | null;
      units: number;
    }[];
    linkable: boolean;
    totalUnits: number;
    complete: boolean;
    outsideStudy: number;
  };
  type Row = Answer['studies'][number];
  let answer = $state.raw<Answer>();
  let failure = $state<Failure>();

  async function load() {
    failure = undefined;
    try {
      answer = await unwrap(
        api.GET('/germplasm/{germplasmDbId}/studies', {
          params: { path: { germplasmDbId: context.germplasmDbId } },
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

{#snippet study(row: Row)}
  {@const path = answer?.linkable ? studyPath(row.studyDbId) : null}
  {#if path}
    <a class="link" href={href(path)}><Name name={row.studyName} id={row.studyDbId} /></a>
  {:else}
    <Name name={row.studyName} id={row.studyDbId} />
  {/if}
{/snippet}

{#if failure}
  <SectionFailure {failure} onretry={load} />
{:else if answer === undefined}
  <p class="text-sm">{t('germplasm.loading')}</p>
{:else if answer.studies.length === 0}
  <p>{t('germplasm.studies.none')}</p>
{:else}
  {#if !answer.complete}
    <p class="text-sm opacity-80">
      {t('germplasm.studies.incomplete', {
        count: answer.studies.length,
        units: answer.totalUnits,
      })}
    </p>
  {/if}
  <DataTable
    caption={t('germplasm.studies.title')}
    columns={[
      { key: 'study', header: t('germplasm.column.study'), rowHeader: true, cell: study },
      { key: 'trial', header: t('germplasm.column.trial'), value: (r: Row) => r.trialName },
      {
        key: 'location',
        header: t('germplasm.column.location'),
        value: (r: Row) => r.locationName,
      },
      {
        key: 'units',
        header: t('germplasm.column.units'),
        value: (r: Row) => r.units,
        class: 'text-right tabular-nums',
      },
    ] satisfies Column<Row>[]}
    rows={answer.studies}
    rowKey={(row: Row) => row.studyDbId}
  />
{/if}
