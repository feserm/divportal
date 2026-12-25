<script lang="ts">
  // One observation unit (DivPortal ADR-0009, section 6): where it is, what it belongs to, its level relationships
  // and its observations per variable. A variable with several time points gets a line chart and its table; one with
  // a single point shows the value. Every value is the server's, shown as escaped text.
  import { germplasmPuiPath } from '@divportal/brapi-germplasm/public';
  import { Alert, Breadcrumb, Chart, getShell, PlaceMap, type ChartSpec } from '@divportal/ui-kit';
  import { formatNumber } from './format.ts';
  import type { UnitAnswer, UnitData } from './loaders.ts';
  import { germplasmPath, resultsPath, studyPath, unitPath } from './paths.ts';

  let { data }: { data: UnitData } = $props();
  const { t, href, goto, locale } = getShell();

  const u = $derived(data.unit);
  const title = $derived(u?.observationUnitName ?? data.observationUnitDbId);
  const retry = () => {
    const path = unitPath(data.observationUnitDbId);
    if (path) void goto(href(path), { replace: true });
  };

  type Variable = UnitAnswer['variables'][number];
  const day = (o: Variable['observations'][number]) =>
    o.observationTimeStamp ? o.observationTimeStamp.slice(0, 10) : t('phenotyping.unit.noTime');
  /** A line chart for a numerical variable with at least two timed values. */
  function seriesOf(v: Variable): ChartSpec | undefined {
    if (v.dataType !== 'Numerical') return undefined;
    const timed = v.observations.filter((o) => o.time !== null && Number.isFinite(Number(o.value)));
    if (timed.length < 2) return undefined;
    return {
      type: 'line',
      categories: timed.map(day),
      series: [{ name: v.observationVariableName, values: timed.map((o) => Number(o.value)) }],
      ...(v.units ? { unit: v.units } : {}),
    };
  }
  const value = (v: Variable, raw: string) => {
    const n = Number(raw);
    return v.dataType === 'Numerical' && raw.trim() !== '' && Number.isFinite(n)
      ? formatNumber(n, locale(), v.decimalPlaces)
      : raw;
  };
</script>

{#snippet fact(label: string, text: string | null | undefined)}
  {#if text}
    <dt class="font-medium">{label}</dt>
    <dd>{text}</dd>
  {/if}
{/snippet}

<svelte:head><title>{title}</title></svelte:head>

<div class="flex flex-col gap-6">
  <Breadcrumb
    items={[
      { label: t('nav.section.explore') },
      { label: t('phenotyping.trials.title'), href: href('/trials/results') },
      ...(u?.trial
        ? [
            {
              label: u.trial.trialName ?? u.trial.trialDbId,
              ...(resultsPath(u.trial.trialDbId)
                ? { href: href(resultsPath(u.trial.trialDbId)!) }
                : {}),
            },
          ]
        : []),
      { label: title },
    ]}
  />

  {#if data.failure}
    <h1 class="text-3xl font-bold tracking-tight">{t('phenotyping.unit.title')}</h1>
    <Alert kind="error">
      {data.failure.kind === 'busy'
        ? t('phenotyping.failure.busy', { seconds: data.failure.retryAfterSeconds })
        : t('phenotyping.failure.unavailable')}
    </Alert>
    <div>
      <button type="button" class="btn btn-sm" onclick={retry}>
        {t('phenotyping.failure.retry')}
      </button>
    </div>
  {:else if u}
    <header class="flex flex-col gap-1">
      <h1 class="text-3xl font-bold tracking-tight">{title}</h1>
      <p class="text-muted">{t('phenotyping.unit.title')}</p>
    </header>

    <section aria-labelledby="unit-facts" class="flex flex-col gap-2">
      <h2 id="unit-facts" class="text-2xl font-semibold">{t('phenotyping.unit.facts')}</h2>
      <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {@render fact(t('phenotyping.unit.pui'), u.observationUnitPUI)}
        {#if u.germplasm}
          <dt class="font-medium">{t('phenotyping.column.germplasm')}</dt>
          <dd class="flex flex-wrap items-baseline gap-x-3">
            {#if u.germplasmPages && germplasmPath(u.germplasm.germplasmDbId)}
              <a class="link" href={href(germplasmPath(u.germplasm.germplasmDbId)!)}>
                {u.germplasm.germplasmName ?? u.germplasm.germplasmDbId}
              </a>
            {:else}
              <span>{u.germplasm.germplasmName ?? u.germplasm.germplasmDbId}</span>
            {/if}
            {#if u.germplasm.germplasmPUI}
              {#if u.germplasmPages}
                <a
                  class="link font-mono text-sm"
                  href={href(germplasmPuiPath(u.germplasm.germplasmPUI))}
                >
                  {u.germplasm.germplasmPUI}
                </a>
              {:else}
                <span class="font-mono text-sm">{u.germplasm.germplasmPUI}</span>
              {/if}
            {:else if u.germplasm.germplasmPUI === null}
              <span class="text-muted text-sm">{t('phenotyping.unit.noPui')}</span>
            {/if}
          </dd>
        {/if}
        {#if u.study}
          <dt class="font-medium">{t('phenotyping.column.study')}</dt>
          <dd>
            {#if studyPath(u.study.studyDbId)}
              <a class="link" href={href(studyPath(u.study.studyDbId)!)}>
                {u.study.studyName ?? u.study.studyDbId}
              </a>
            {:else}
              {u.study.studyName ?? u.study.studyDbId}
            {/if}
          </dd>
        {/if}
        {#if u.trial}
          <dt class="font-medium">{t('phenotyping.unit.trial')}</dt>
          <dd>
            {#if resultsPath(u.trial.trialDbId)}
              <a class="link" href={href(resultsPath(u.trial.trialDbId)!)}>
                {u.trial.trialName ?? u.trial.trialDbId}
              </a>
            {:else}
              {u.trial.trialName ?? u.trial.trialDbId}
            {/if}
          </dd>
        {/if}
        {@render fact(
          t('phenotyping.facet.location'),
          u.location?.locationName ?? u.location?.locationDbId,
        )}
        {@render fact(t('phenotyping.unit.seedLot'), u.seedLot)}
        {#if u.treatments.length > 0}
          <dt class="font-medium">{t('phenotyping.unit.treatments')}</dt>
          <dd>
            <ul>
              {#each u.treatments as treatment, index (index)}
                <li>{treatment.factor ?? '–'}: {treatment.modality ?? '–'}</li>
              {/each}
            </ul>
          </dd>
        {/if}
      </dl>
    </section>

    <section aria-labelledby="unit-position" class="flex flex-col gap-2">
      <h2 id="unit-position" class="text-2xl font-semibold">{t('phenotyping.unit.position')}</h2>
      <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {@render fact(u.position.xType ?? t('phenotyping.unit.x'), u.position.x)}
        {@render fact(u.position.yType ?? t('phenotyping.unit.y'), u.position.y)}
        {@render fact(t('phenotyping.unit.entryType'), u.position.entryType)}
      </dl>
      {#if !u.position.x && !u.position.y && !u.position.entryType && !u.position.point}
        <p class="text-muted">{t('phenotyping.unit.noPosition')}</p>
      {/if}
      {#if u.position.point}
        <PlaceMap
          places={[{ name: title, ...u.position.point }]}
          label={t('phenotyping.unit.mapOf', { unit: title })}
          size="sm"
        />
      {/if}
    </section>

    <section aria-labelledby="unit-levels" class="flex flex-col gap-2">
      <h2 id="unit-levels" class="text-2xl font-semibold">{t('phenotyping.unit.levels')}</h2>
      {#if u.levels.length === 0}
        <p class="text-muted">{t('phenotyping.unit.noLevels')}</p>
      {:else}
        <div class="overflow-x-auto">
          <table class="table w-auto">
            <caption class="sr-only">{t('phenotyping.unit.levels')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('phenotyping.unit.level')}</th>
                <th scope="col">{t('phenotyping.unit.code')}</th>
                <th scope="col">{t('phenotyping.unit.order')}</th>
              </tr>
            </thead>
            <tbody>
              {#each u.levels as level, index (index)}
                <tr>
                  <th scope="row">
                    {level.levelName}
                    {#if level.own}<span class="text-muted text-sm">
                        ({t('phenotyping.unit.own')})
                      </span>{/if}
                  </th>
                  <td>
                    {#if level.observationUnitDbId && !level.own && unitPath(level.observationUnitDbId)}
                      <a class="link" href={href(unitPath(level.observationUnitDbId)!)}>
                        {level.levelCode ?? level.observationUnitDbId}
                      </a>
                    {:else}
                      {level.levelCode ?? '–'}
                    {/if}
                  </td>
                  <td class="num">{level.levelOrder ?? '–'}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>

    <section aria-labelledby="unit-observations" class="flex flex-col gap-4">
      <h2 id="unit-observations" class="text-2xl font-semibold">
        {t('phenotyping.unit.observations')}
      </h2>
      {#if u.variables.length === 0}
        <p class="text-muted">{t('phenotyping.unit.noObservations')}</p>
      {/if}
      {#each u.variables as v (v.observationVariableDbId)}
        {@const spec = seriesOf(v)}
        <section
          aria-labelledby="var-{v.observationVariableDbId}"
          class="border-base-300 flex flex-col gap-2 rounded-box border p-4"
        >
          <h3 id="var-{v.observationVariableDbId}" class="text-lg font-semibold">
            {v.observationVariableName}{#if v.units}<span class="text-muted font-normal">
                ({v.units})
              </span>{/if}
          </h3>
          {#if v.observations.length === 1}
            <p>
              <span class="num text-lg">{value(v, v.observations[0]!.value)}</span>
              <span class="text-muted text-sm">{day(v.observations[0]!)}</span>
            </p>
          {:else}
            {#if spec}
              <Chart
                {spec}
                label={t('phenotyping.unit.seriesOf', { variable: v.observationVariableName })}
                size="sm"
              />
            {/if}
            <details>
              <summary class="cursor-pointer">
                {t('phenotyping.unit.values', { count: v.observations.length })}
              </summary>
              <div class="overflow-x-auto">
                <table class="table table-sm w-auto">
                  <caption class="sr-only">
                    {t('phenotyping.unit.seriesOf', { variable: v.observationVariableName })}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{t('phenotyping.unit.time')}</th>
                      <th scope="col">{t('phenotyping.unit.value')}</th>
                      <th scope="col">{t('phenotyping.facet.season')}</th>
                      <th scope="col">{t('phenotyping.unit.collector')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {#each v.observations as o, index (index)}
                      <tr>
                        <td>{o.observationTimeStamp ?? t('phenotyping.unit.noTime')}</td>
                        <td class="num">{value(v, o.value)}</td>
                        <td>{o.season ?? '–'}</td>
                        <td>{o.collector ?? '–'}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            </details>
          {/if}
        </section>
      {/each}
    </section>
  {/if}
</div>
