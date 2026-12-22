<script lang="ts">
  // The study page's section "Observation units" (registry `study.section`, needs `GET observationunits`): how many
  // units the study has, per observation level as the server writes it. Above 10,000 units only the total.
  import type { UiSectionProps } from '@divportal/contracts';
  import { unwrap } from '@divportal/contracts/client';
  import { getShell } from '@divportal/ui-kit';
  import { failureOfList, type ListFailure } from './loaders.ts';
  import SectionFailure from './SectionFailure.svelte';
  import type { StudyContext } from './study-context.ts';

  let { context }: UiSectionProps<StudyContext> = $props();
  const { t, api } = getShell();

  let counts = $state.raw<{
    total: number;
    levels: { level: string | null; count: number }[] | null;
  }>();
  let failure = $state<ListFailure>();

  async function load() {
    failure = undefined;
    try {
      counts = await unwrap(
        api.GET('/studies/{studyDbId}/units', {
          params: { path: { studyDbId: context.studyDbId } },
        }),
      );
    } catch (error) {
      failure = failureOfList(error);
    }
  }
  $effect(() => {
    void load();
  });
</script>

{#if failure}
  <SectionFailure {failure} onretry={load} />
{:else if counts === undefined}
  <p class="text-sm">{t('explore.loading')}</p>
{:else}
  <p>{t('explore.study.unitTotal', { count: counts.total })}</p>
  {#if counts.levels === null}
    <p class="text-sm opacity-80">{t('explore.study.tooManyUnits')}</p>
  {:else if counts.levels.length > 0}
    <table class="table table-sm w-auto">
      <caption class="sr-only">{t('explore.study.units')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('explore.column.level')}</th><th scope="col">
            {t('explore.column.units')}
          </th>
        </tr>
      </thead>
      <tbody>
        {#each counts.levels as row (row.level)}
          <tr>
            <th scope="row" class="font-normal">
              {#if row.level === null}<span class="italic">
                  {t('explore.study.noLevel')}
                </span>{:else}{row.level}{/if}
            </th>
            <td class="text-right tabular-nums">{row.count}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
{/if}
