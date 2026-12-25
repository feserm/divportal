<script lang="ts">
  // brapi.germplasm's page, section "Observations of this germplasm" (registry `germplasm.section`, contributed by
  // brapi.phenotyping; DivPortal ADR-0009, section 8): per study, level and variable, the germplasm's units with a
  // value and their days, and for a numerical variable the mean, min and max of the latest value per unit. A numerical
  // variable observed on several days gets a line chart, one line per study (the mean over the units per day), with
  // the chart adapter's table beside it. Each row links to the trial results of its study and variable.
  import type { UiSectionProps } from '@divportal/contracts';
  import { unwrap } from '@divportal/contracts/client';
  import {
    Chart,
    DataTable,
    getShell,
    sharedSelection,
    type ChartSpec,
    type Column,
    type SelectedGermplasm,
  } from '@divportal/ui-kit';
  import Failure from './Failure.svelte';
  import { formatNumber } from './format.ts';
  import { failureOf, type Failure as FailureKind } from './loaders.ts';
  import { distributionPath } from './paths.ts';
  import { isSelected, itemOf, selectedSets } from './selection.ts';

  // The part of brapi.germplasm's `GermplasmContext` this section reads.
  let {
    context,
  }: UiSectionProps<{
    germplasmDbId: string;
    germplasmPUI: string | null;
    germplasmName: string | null;
  }> = $props();
  const { t, api, href, locale } = getShell();

  type Answer = {
    germplasmDbId: string;
    observations: number;
    rows: {
      studyDbId: string;
      studyName: string | null;
      trialDbId: string | null;
      levelName: string | null;
      observationVariableDbId: string;
      observationVariableName: string;
      dataType: string;
      units: string | null;
      decimalPlaces: number | null;
      observed: number;
      days: number;
      mean: number | null;
      min: number | null;
      max: number | null;
      perDay: { day: string; mean: number; units: number }[];
    }[];
  };
  type Row = Answer['rows'][number];
  let answer = $state.raw<Answer>();
  let failure = $state<FailureKind>();

  async function load() {
    failure = undefined;
    try {
      answer = await unwrap(
        api.GET('/germplasm/{germplasmDbId}/observations', {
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

  const number = (row: Row, value: number | null) =>
    value === null ? '' : formatNumber(value, locale(), row.decimalPlaces);
  const studyOf = (row: Row) => row.studyName ?? row.studyDbId;

  /** One chart per numerical variable that has a study observed on at least two days: a line per study (and level). */
  const charts = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local, built and read within this derivation
    const byVariable = new Map<string, Row[]>();
    for (const row of answer?.rows ?? []) {
      if (row.perDay.length < 2) continue;
      const rows = byVariable.get(row.observationVariableDbId) ?? [];
      rows.push(row);
      byVariable.set(row.observationVariableDbId, rows);
    }
    return [...byVariable.values()].map((rows) => {
      const days = [...new Set(rows.flatMap((row) => row.perDay.map((point) => point.day)))].sort();
      const levels = new Set(rows.map((row) => row.levelName)).size > 1;
      const spec: ChartSpec = {
        type: 'line',
        categories: days,
        series: rows.map((row) => {
          const byDay = new Map(row.perDay.map((point) => [point.day, point.mean]));
          return {
            name: levels && row.levelName ? `${studyOf(row)} (${row.levelName})` : studyOf(row),
            values: days.map((day) => byDay.get(day) ?? null),
          };
        }),
        ...(rows[0]!.units ? { unit: rows[0]!.units } : {}),
      };
      return { variable: rows[0]!, spec };
    });
  });
  const levels = $derived(new Set(answer?.rows.map((row) => row.levelName)).size > 1);

  // The tab's selection (ADR-0009, section 7): this germplasm, with the PUI the page already has.
  const selection = sharedSelection(href('/'));
  let picked = $state.raw<readonly SelectedGermplasm[]>([]);
  $effect(() => selection.subscribe((now) => (picked = now)));
  const chosen = $derived(isSelected(selectedSets(picked), context));
  function toggleThis() {
    const item = itemOf(context, {
      label: t('phenotyping.selection.fromGermplasm', {
        name: context.germplasmName ?? context.germplasmDbId,
      }),
    });
    if (item) selection.toggle(item);
  }
</script>

{#snippet variable(row: Row)}
  {@const path = row.trialDbId
    ? distributionPath(row.trialDbId, row.observationVariableDbId)
    : null}
  {#if path}
    <a class="link" href={href(path) + `?f.study=${encodeURIComponent(row.studyDbId)}`}>
      {row.observationVariableName}
    </a>
  {:else}
    {row.observationVariableName}
  {/if}
{/snippet}

{#if failure}
  <Failure {failure} reset={href('/trials/results')} onretry={load} />
{:else if answer === undefined}
  <p class="text-sm">{t('phenotyping.loading')}</p>
{:else if answer.rows.length === 0}
  <p>{t('phenotyping.germplasmObservations.none')}</p>
{:else}
  <DataTable
    caption={t('phenotyping.germplasmObservations.title')}
    columns={[
      { key: 'study', header: t('phenotyping.column.study'), value: studyOf },
      ...(levels
        ? [
            {
              key: 'level',
              header: t('phenotyping.germplasmObservations.level'),
              value: (r: Row) => r.levelName ?? '',
            },
          ]
        : []),
      {
        key: 'variable',
        header: t('phenotyping.column.variable'),
        rowHeader: true,
        cell: variable,
      },
      { key: 'units', header: t('phenotyping.variable.units'), value: (r) => r.units ?? '' },
      {
        key: 'observed',
        header: t('phenotyping.column.units'),
        class: 'text-right',
        value: (r) => r.observed,
      },
      {
        key: 'days',
        header: t('phenotyping.germplasmObservations.days'),
        class: 'text-right',
        value: (r) => r.days,
      },
      {
        key: 'mean',
        header: t('phenotyping.stat.mean'),
        class: 'text-right',
        value: (r) => number(r, r.mean),
      },
      {
        key: 'min',
        header: t('phenotyping.stat.min'),
        class: 'text-right',
        value: (r) => number(r, r.min),
      },
      {
        key: 'max',
        header: t('phenotyping.stat.max'),
        class: 'text-right',
        value: (r) => number(r, r.max),
      },
    ] satisfies Column<Row>[]}
    rows={answer.rows}
    rowKey={(row: Row) =>
      JSON.stringify([row.studyDbId, row.levelName, row.observationVariableDbId])}
  />
  <p class="text-muted text-sm">{t('phenotyping.germplasmObservations.note')}</p>
  <p>
    <button type="button" class="btn btn-sm" aria-pressed={chosen} onclick={toggleThis}>
      {t(chosen ? 'phenotyping.selection.unselectThis' : 'phenotyping.selection.selectThis')}
    </button>
  </p>
  {#each charts as chart (chart.variable.observationVariableDbId)}
    <Chart
      spec={chart.spec}
      label={t('phenotyping.germplasmObservations.overTime', {
        variable: chart.variable.observationVariableName,
      })}
      size="sm"
    />
  {/each}
{/if}
