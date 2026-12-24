<script lang="ts">
  // brapi.core's study page, section "Trait summary" (registry `study.section`, contributed by brapi.phenotyping;
  // DivPortal ADR-0009, section 8): per variable observed in the study, the units with a value and, for a numerical
  // one, its statistics (the latest value of each unit), each linking to its distribution in the trial's results.
  import type { UiSectionProps } from '@divportal/contracts';
  import { unwrap } from '@divportal/contracts/client';
  import { DataTable, getShell, type Column } from '@divportal/ui-kit';
  import Failure from './Failure.svelte';
  import { formatNumber } from './format.ts';
  import { failureOf, type Failure as FailureKind } from './loaders.ts';
  import { distributionPath, resultsPath } from './paths.ts';

  // The part of brapi.core's `StudyContext` this section reads.
  let { context }: UiSectionProps<{ studyDbId: string }> = $props();
  const { t, api, href, locale } = getShell();

  type Answer = {
    studyDbId: string;
    trialDbId: string | null;
    variables: {
      observationVariableDbId: string;
      observationVariableName: string;
      dataType: string;
      units: string | null;
      observed: number;
      summary: {
        n: number;
        mean: number | null;
        sd: number | null;
        min: number | null;
        median: number | null;
        max: number | null;
      } | null;
    }[];
  };
  type Row = Answer['variables'][number];
  let answer = $state.raw<Answer>();
  let failure = $state<FailureKind>();

  async function load() {
    failure = undefined;
    try {
      answer = await unwrap(
        api.GET('/studies/{studyDbId}/trait-summary', {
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

  const only = $derived(`?f.study=${encodeURIComponent(context.studyDbId)}`);
  const number = (value: number | null | undefined) => formatNumber(value, locale());
</script>

{#snippet name(row: Row)}
  {@const path = answer?.trialDbId
    ? distributionPath(answer.trialDbId, row.observationVariableDbId)
    : null}
  {#if path}
    <a class="link" href={href(path) + only}>{row.observationVariableName}</a>
  {:else}
    {row.observationVariableName}
  {/if}
{/snippet}

{#if failure}
  <Failure {failure} reset={href('/trials/results')} onretry={load} />
{:else if answer === undefined}
  <p class="text-sm">{t('phenotyping.loading')}</p>
{:else if answer.variables.length === 0}
  <p>{t('phenotyping.traitSummary.none')}</p>
{:else}
  <DataTable
    caption={t('phenotyping.traitSummary.title')}
    columns={[
      { key: 'name', header: t('phenotyping.column.variable'), rowHeader: true, cell: name },
      { key: 'units', header: t('phenotyping.variable.units'), value: (r) => r.units ?? '' },
      {
        key: 'observed',
        header: t('phenotyping.column.units'),
        class: 'text-right',
        value: (r) => r.observed,
      },
      {
        key: 'mean',
        header: t('phenotyping.stat.mean'),
        class: 'text-right',
        value: (r) => (r.summary ? number(r.summary.mean) : ''),
      },
      {
        key: 'sd',
        header: t('phenotyping.stat.sd'),
        class: 'text-right',
        value: (r) => (r.summary ? number(r.summary.sd) : ''),
      },
      {
        key: 'min',
        header: t('phenotyping.stat.min'),
        class: 'text-right',
        value: (r) => (r.summary ? number(r.summary.min) : ''),
      },
      {
        key: 'median',
        header: t('phenotyping.stat.median'),
        class: 'text-right',
        value: (r) => (r.summary ? number(r.summary.median) : ''),
      },
      {
        key: 'max',
        header: t('phenotyping.stat.max'),
        class: 'text-right',
        value: (r) => (r.summary ? number(r.summary.max) : ''),
      },
    ] satisfies Column<Row>[]}
    rows={answer.variables}
    rowKey={(row: Row) => row.observationVariableDbId}
  />
  <p class="text-muted text-sm">{t('phenotyping.traitSummary.note')}</p>
  {#if answer.trialDbId && resultsPath(answer.trialDbId)}
    <p>
      <a class="link" href={href(resultsPath(answer.trialDbId)!) + only}>
        {t('phenotyping.traitSummary.open')}
      </a>
    </p>
  {/if}
{/if}
