<script lang="ts">
  // Explore › Trial results: every trial with its studies (from brapi.core), each opening its results
  // (DivPortal ADR-0009, section 3). Paged here: the list is already whole.
  import { Breadcrumb, DataTable, getShell, type Column } from '@divportal/ui-kit';
  import Failure from './Failure.svelte';
  import type { TrialListData } from './loaders.ts';
  import { resultsPath } from './paths.ts';

  let { data }: { data: TrialListData } = $props();
  const { t, href, goto } = getShell();
  type Row = NonNullable<TrialListData['answer']>['result'][number];

  let page = $state(0);
  let pageSize = $state(25);
  const rows = $derived(data.answer?.result ?? []);
  const shown = $derived(rows.slice(page * pageSize, (page + 1) * pageSize));
  const title = $derived(t('phenotyping.trials.title'));
</script>

{#snippet name(row: Row)}
  {@const path = resultsPath(row.trialDbId)}
  {#if path}
    <a class="link" href={href(path)}>{row.trialName ?? row.trialDbId}</a>
  {:else}
    {row.trialName ?? row.trialDbId}
  {/if}
{/snippet}
{#snippet studies(row: Row)}
  {row.studies.map((study) => study.studyName ?? study.studyDbId).join(', ')}
{/snippet}

<svelte:head><title>{title}</title></svelte:head>

<div class="flex flex-col gap-6">
  <Breadcrumb items={[{ label: t('nav.section.explore') }, { label: title }]} />
  <h1 class="text-3xl font-bold tracking-tight">{title}</h1>
  <p>{t('phenotyping.trials.lead')}</p>
  {#if data.failure}
    <Failure
      failure={data.failure}
      reset={href('/trials/results')}
      onretry={() => void goto(href('/trials/results'), { replace: true })}
    />
  {:else}
    <DataTable
      caption={title}
      columns={[
        { key: 'name', header: t('phenotyping.column.trial'), rowHeader: true, cell: name },
        { key: 'program', header: t('phenotyping.column.program'), value: (r) => r.programName },
        { key: 'studies', header: t('phenotyping.column.studies'), cell: studies },
        { key: 'start', header: t('phenotyping.column.start'), value: (r) => r.startDate },
      ] satisfies Column<Row>[]}
      rows={shown}
      rowKey={(row: Row) => row.trialDbId}
      {page}
      {pageSize}
      total={rows.length}
      onpage={(next: number) => (page = next)}
      onpagesize={(next: number) => {
        pageSize = next;
        page = 0;
      }}
      empty={t('phenotyping.trials.empty')}
    />
  {/if}
</div>
