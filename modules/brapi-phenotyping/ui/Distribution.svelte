<script lang="ts">
  // Explore › Trial results › one trial › one variable (DivPortal ADR-0009, section 4): its summary statistics, the
  // histogram and a box per study or location, the extreme accessions by their mean (highlighted in the charts), and
  // the variable over time. Each chart has its table; the filters are the results view's, carried in the address.
  import {
    Breadcrumb,
    Chart,
    getShell,
    SelectionBar,
    sharedSelection,
    type ChartSpec,
    type SelectedGermplasm,
  } from '@divportal/ui-kit';
  import Failure from './Failure.svelte';
  import { formatNumber } from './format.ts';
  import type { DistributionAnswer, DistributionData } from './loaders.ts';
  import { distributionPath, germplasmPath, resultsPath, sharedSearch } from './paths.ts';
  import { isSelected, itemOf, selectedSets } from './selection.ts';

  let { data }: { data: DistributionData } = $props();
  const { t, href, goto, locale } = getShell();

  const answer = $derived(data.answer);
  const params = $derived(new URLSearchParams(data.search));
  const self = $derived(
    distributionPath(data.trialDbId, data.observationVariableDbId) ?? '/trials/results',
  );
  const back = $derived(
    href(resultsPath(data.trialDbId) ?? '/trials/results') + sharedSearch(data.search),
  );
  const title = $derived(answer?.variable.observationVariableName ?? data.observationVariableDbId);
  const decimals = $derived(answer?.variable.decimalPlaces ?? null);
  const number = (value: number | null | undefined) => formatNumber(value, locale(), decimals);
  const unit = $derived(answer?.variable.units ?? undefined);
  const by = $derived(params.get('by') === 'location' ? 'location' : 'study');
  const n = $derived(Number(params.get('n') ?? 10));

  // The tab's selection of germplasm (ADR-0009, section 7): the extremes select their germplasm, with their rank.
  type Extreme = NonNullable<Answer['extremes']>['top'][number];
  const selection = sharedSelection(href('/'));
  let picked = $state.raw<readonly SelectedGermplasm[]>([]);
  $effect(() => selection.subscribe((now) => (picked = now)));
  const sets = $derived(selectedSets(picked));
  let selectStatus = $state('');
  function itemFor(row: Extreme, end: 'top' | 'bottom') {
    return itemOf(row, {
      label: t('phenotyping.selection.fromExtremes', {
        variable: title,
        trial: answer?.trial.trialName ?? data.trialDbId,
        end: t(`phenotyping.selection.${end}`),
        rank: row.rank,
      }),
      trialDbId: data.trialDbId,
      observationVariableDbId: data.observationVariableDbId,
      ...(params.getAll('f.study').length > 0 ? { studyDbIds: params.getAll('f.study') } : {}),
      aggregation: params.get('agg') ?? 'last',
      rank: row.rank,
    });
  }
  function add(rows: readonly Extreme[], end: 'top' | 'bottom') {
    const { refused } = selection.add(rows.flatMap((row) => itemFor(row, end) ?? []));
    selectStatus =
      refused > 0 ? t('kit.selection.refused', { max: selection.max, count: refused }) : '';
  }
  function toggle(row: Extreme, end: 'top' | 'bottom') {
    const item = itemFor(row, end);
    if (!item) return;
    if (isSelected(sets, row)) selection.remove([item]);
    else add([row], end);
  }

  function go(change: Record<string, string | undefined>) {
    // A local copy that is built and read once, never state.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new URLSearchParams(data.search);
    for (const [key, value] of Object.entries(change)) {
      if (value === undefined) next.delete(key);
      else next.set(key, value);
    }
    const query = next.toString();
    void goto(href(self) + (query ? `?${query}` : ''), { keep: true });
  }

  type Answer = DistributionAnswer;
  const integerBins = $derived(
    (answer?.histogram ?? []).every((bin) => Number.isInteger(bin.from) && bin.to === bin.from + 1),
  );
  const histogramSpec = $derived<ChartSpec | undefined>(
    answer && answer.histogram.length > 0
      ? {
          type: 'bar',
          // One bin per integer (a count, a stage) is labelled by its integer; one bin of equal values by its value.
          categories: answer.histogram.map((bin) =>
            bin.from === bin.to || integerBins
              ? number(bin.from)
              : `${number(bin.from)}–${number(bin.to)}`,
          ),
          series: [
            {
              name: t('phenotyping.column.units'),
              values: answer.histogram.map((bin) => bin.count),
            },
          ],
          highlight: answer.histogram.flatMap((bin, index) => (bin.highlighted ? [index] : [])),
        }
      : undefined,
  );
  const boxSpec = $derived<ChartSpec | undefined>(
    answer && answer.groups.some((group) => group.box)
      ? {
          type: 'boxplot',
          categories: answer.groups.filter((g) => g.box).map((group) => group.label),
          series: [],
          boxes: answer.groups
            .filter((g) => g.box)
            .map((group) => ({
              ...group.box!,
              outliers: group.box!.outliers.map((outlier) => ({
                value: outlier.value,
                label: [outlier.label.unit, outlier.label.germplasm].filter((p) => p).join(' · '),
              })),
            })),
          ...(unit ? { unit } : {}),
        }
      : undefined,
  );
  const categorySpec = $derived<ChartSpec | undefined>(
    answer?.categories && answer.categories.length > 0
      ? {
          type: 'bar',
          categories: answer.categories.map((c) => (c.label ? `${c.value} · ${c.label}` : c.value)),
          series: [
            { name: t('phenotyping.column.units'), values: answer.categories.map((c) => c.count) },
          ],
        }
      : undefined,
  );
  const timeSpec = $derived<ChartSpec | undefined>(
    answer?.overTime
      ? {
          type: 'line',
          categories: answer.overTime.days,
          series: answer.overTime.lines.map((line, index) => ({
            name:
              line.kind === 'germplasm'
                ? `${line.label} (${t('phenotyping.distribution.accession')})`
                : line.label,
            values: line.values,
            slot: index,
          })),
          ...(unit ? { unit } : {}),
        }
      : undefined,
  );
  const summaryRows = $derived(
    answer?.summary
      ? ([
          ['n', String(answer.summary.n)],
          ['missing', String(answer.summary.missing)],
          ['notNumeric', String(answer.summary.notNumeric)],
          ['mean', number(answer.summary.mean)],
          ['sd', number(answer.summary.sd)],
          ['min', number(answer.summary.min)],
          ['q1', number(answer.summary.q1)],
          ['median', number(answer.summary.median)],
          ['q3', number(answer.summary.q3)],
          ['max', number(answer.summary.max)],
        ] as const)
      : [],
  );
</script>

{#snippet extremeTable(caption: string, rows: Extreme[], end: 'top' | 'bottom')}
  <div class="flex flex-col gap-2 overflow-x-auto">
    <table class="table table-sm w-auto">
      <caption class="text-left font-medium">{caption}</caption>
      <thead>
        <tr>
          <th scope="col" class="w-0">
            <span class="sr-only">{t('kit.selection.label')}</span>
          </th>
          <th scope="col" class="text-right">{t('phenotyping.column.rank')}</th>
          <th scope="col">{t('phenotyping.column.germplasm')}</th>
          <th scope="col" class="text-right">{t('phenotyping.distribution.meanOfUnits')}</th>
          <th scope="col" class="text-right">{t('phenotyping.column.units')}</th>
          <th scope="col" class="text-right">{t('phenotyping.column.studies')}</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as row, index (index)}
          {@const path =
            row.germplasmDbId && answer?.germplasmPages ? germplasmPath(row.germplasmDbId) : null}
          <tr class={isSelected(sets, row) ? 'bg-base-200' : ''}>
            <td class="w-0">
              {#if row.germplasmDbId}
                <input
                  type="checkbox"
                  class="checkbox checkbox-sm"
                  aria-label={t('phenotyping.selection.select', {
                    name: row.germplasmName ?? row.germplasmDbId,
                  })}
                  checked={isSelected(sets, row)}
                  onchange={() => toggle(row, end)}
                />
              {/if}
            </td>
            <td class="text-right">{row.rank}</td>
            <th scope="row">
              {#if path}
                <a class="link" href={href(path)}>{row.germplasmName ?? row.germplasmDbId}</a>
              {:else}
                {row.germplasmName ?? row.germplasmDbId ?? '–'}
              {/if}
            </th>
            <td class="text-right">{number(row.mean)}</td>
            <td class="text-right">{row.units}</td>
            <td class="text-right">{row.studies}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <p>
      <button type="button" class="btn btn-sm" onclick={() => add(rows, end)}>
        {t('phenotyping.selection.these', { count: rows.length })}
      </button>
    </p>
  </div>
{/snippet}

<svelte:head><title>{title}</title></svelte:head>

<div class="flex flex-col gap-6">
  <Breadcrumb
    items={[
      { label: t('nav.section.explore') },
      { label: t('phenotyping.trials.title'), href: href('/trials/results') },
      { label: answer?.trial.trialName ?? data.trialDbId, href: back },
      { label: title },
    ]}
  />
  <header class="flex flex-col gap-1">
    <h1 class="text-3xl font-bold tracking-tight">{title}</h1>
    {#if answer}
      <p class="text-muted">
        {answer.variable.dataType}{#if answer.variable.units}, {answer.variable.units}{/if}
        · {t('phenotyping.distribution.lead', {
          units: answer.unitCount,
          level: answer.level ?? '–',
        })}
      </p>
    {/if}
    <p><a class="link" href={back}>{t('phenotyping.distribution.back')}</a></p>
  </header>

  {#if data.failure}
    <Failure
      failure={data.failure}
      reset={back}
      onretry={() => void goto(href(self) + data.search, { replace: true })}
    />
  {:else if answer}
    {#if answer.summary}
      <div class="flex flex-wrap items-end gap-4">
        <label class="flex flex-col gap-1">
          <span class="font-medium">{t('phenotyping.distribution.by')}</span>
          <select
            class="select select-sm"
            value={by}
            onchange={(e) =>
              go({ by: e.currentTarget.value === 'study' ? undefined : e.currentTarget.value })}
          >
            <option value="study">{t('phenotyping.column.study')}</option>
            <option value="location">{t('phenotyping.facet.location')}</option>
          </select>
        </label>
        <label class="flex flex-col gap-1">
          <span class="font-medium">{t('phenotyping.distribution.n')}</span>
          <select
            class="select select-sm"
            value={String(n)}
            onchange={(e) =>
              go({ n: e.currentTarget.value === '10' ? undefined : e.currentTarget.value })}
          >
            {#each [5, 10, 20, 50] as choice (choice)}<option value={String(choice)}>
                {choice}
              </option>{/each}
          </select>
        </label>
      </div>

      <section aria-labelledby="distribution-summary" class="flex flex-col gap-2">
        <h2 id="distribution-summary" class="text-2xl font-semibold">
          {t('phenotyping.distribution.summary')}
        </h2>
        <dl
          class="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 sm:grid-cols-[repeat(5,max-content_minmax(4rem,1fr))]"
        >
          {#each summaryRows as [key, value] (key)}
            <dt class="font-medium">{t(`phenotyping.stat.${key}`)}</dt>
            <dd class="text-right tabular-nums">{value}</dd>
          {/each}
        </dl>
        <p class="text-muted text-sm">{t('phenotyping.distribution.quantiles')}</p>
      </section>

      {#if histogramSpec}
        <section aria-labelledby="distribution-histogram" class="flex flex-col gap-2">
          <h2 id="distribution-histogram" class="text-2xl font-semibold">
            {t('phenotyping.distribution.histogram')}
          </h2>
          <p class="text-sm">{t('phenotyping.distribution.highlightNote')}</p>
          <Chart
            spec={histogramSpec}
            label={t('phenotyping.distribution.histogramOf', { variable: title })}
            size="sm"
          />
        </section>
      {/if}
      {#if boxSpec}
        <section aria-labelledby="distribution-boxes" class="flex flex-col gap-2">
          <h2 id="distribution-boxes" class="text-2xl font-semibold">
            {by === 'location'
              ? t('phenotyping.distribution.boxesByLocation')
              : t('phenotyping.distribution.boxesByStudy')}
          </h2>
          <Chart
            spec={boxSpec}
            label={t('phenotyping.distribution.boxesOf', { variable: title })}
            size="sm"
          />
        </section>
      {/if}

      {#if answer.extremes}
        <section aria-labelledby="distribution-extremes" class="flex flex-col gap-3">
          <h2 id="distribution-extremes" class="text-2xl font-semibold">
            {t('phenotyping.distribution.extremes')}
          </h2>
          <p class="text-sm">{t('phenotyping.distribution.extremesLead')}</p>
          {#if answer.extremes.top.length > answer.extremes.n}
            <p class="text-sm">
              {t('phenotyping.distribution.ties', {
                shown: answer.extremes.top.length,
                n: answer.extremes.n,
              })}
            </p>
          {/if}
          {#if answer.extremes.withoutValue > 0}
            <p class="text-sm">
              {t('phenotyping.distribution.withoutValue', { count: answer.extremes.withoutValue })}
            </p>
          {/if}
          <div class="flex flex-wrap gap-8">
            {@render extremeTable(
              t('phenotyping.distribution.top', { n: answer.extremes.n }),
              answer.extremes.top,
              'top',
            )}
            {@render extremeTable(
              t('phenotyping.distribution.bottom', { n: answer.extremes.n }),
              answer.extremes.bottom,
              'bottom',
            )}
          </div>
          <p class="text-sm" role="status" aria-live="polite">{selectStatus}</p>
          <SelectionBar {selection} filename="divportal-selection.csv" />
        </section>
      {/if}

      {#if timeSpec}
        <section aria-labelledby="distribution-time" class="flex flex-col gap-2">
          <h2 id="distribution-time" class="text-2xl font-semibold">
            {t('phenotyping.distribution.overTime')}
          </h2>
          <p class="text-sm">{t('phenotyping.distribution.overTimeLead')}</p>
          <Chart
            spec={timeSpec}
            label={t('phenotyping.distribution.overTimeOf', { variable: title })}
          />
        </section>
      {/if}
    {:else if categorySpec}
      <section aria-labelledby="distribution-categories" class="flex flex-col gap-2">
        <h2 id="distribution-categories" class="text-2xl font-semibold">
          {t('phenotyping.distribution.categories')}
        </h2>
        {#if answer.categories?.some((c) => !c.inScale)}
          <p class="text-sm">
            {t('phenotyping.distribution.outsideScale', {
              values: answer.categories
                .filter((c) => !c.inScale)
                .map((c) => c.value)
                .join(', '),
            })}
          </p>
        {/if}
        <Chart
          spec={categorySpec}
          label={t('phenotyping.distribution.categoriesOf', { variable: title })}
          size="sm"
        />
      </section>
    {:else if answer.dates}
      <dl class="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1">
        <dt class="font-medium">{t('phenotyping.distribution.first')}</dt>
        <dd>{answer.dates.first}</dd>
        <dt class="font-medium">{t('phenotyping.stat.median')}</dt>
        <dd>{answer.dates.median}</dd>
        <dt class="font-medium">{t('phenotyping.distribution.last')}</dt>
        <dd>{answer.dates.last}</dd>
      </dl>
    {:else}
      <p>{t('phenotyping.distribution.none')}</p>
    {/if}
  {/if}
</div>
