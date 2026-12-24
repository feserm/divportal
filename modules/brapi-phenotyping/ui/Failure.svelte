<script lang="ts">
  // Why a page of the results could not be shown (DivPortal ADR-0009, section 10): a busy or unreachable BrAPI server
  // with "Try again", an address the route cannot read with a way back, or a view over the bounds with each study's
  // size and a link to read only that study. Never the error page, never a part of the results.
  import { Alert, getShell } from '@divportal/ui-kit';
  import type { Failure } from './loaders.ts';

  let {
    failure,
    onretry,
    reset,
    narrow,
    studyName,
  }: {
    failure: Failure;
    onretry: () => void;
    /** Where an invalid address goes back to. */
    reset: string;
    /** The address of the view with only this study. */
    narrow?: (studyDbId: string) => string;
    studyName?: (studyDbId: string) => string;
  } = $props();
  const { t, locale } = getShell();
  const count = (value: number) => new Intl.NumberFormat(locale()).format(value);
</script>

<Alert
  kind={failure.kind === 'invalid' || failure.kind === 'results-too-large' ? 'warning' : 'error'}
>
  {#if failure.kind === 'busy'}
    {t('phenotyping.failure.busy', { seconds: failure.retryAfterSeconds })}
  {:else if failure.kind === 'unavailable'}
    {t('phenotyping.failure.unavailable')}
  {:else if failure.kind === 'too-large'}
    {t('phenotyping.failure.tooLarge')}
  {:else if failure.kind === 'results-too-large'}
    {t('phenotyping.results.tooLarge', {
      calls: count(failure.limits.calls),
      observations: count(failure.limits.observations),
    })}
  {:else}
    {t('phenotyping.results.invalid')}
  {/if}
</Alert>
{#if failure.kind === 'results-too-large'}
  <div class="overflow-x-auto">
    <table class="table w-auto">
      <caption class="text-left font-medium">{t('phenotyping.results.sizes')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('phenotyping.column.study')}</th>
          <th scope="col" class="text-right">{t('phenotyping.column.units')}</th>
          <th scope="col" class="text-right">{t('phenotyping.column.observations')}</th>
          <th scope="col" class="text-right">{t('phenotyping.column.calls')}</th>
          <th scope="col"><span class="sr-only">{t('phenotyping.results.onlyThis')}</span></th>
        </tr>
      </thead>
      <tbody>
        {#each failure.studies as study (study.studyDbId)}
          {@const fits =
            study.calls <= failure.limits.calls &&
            study.observations <= failure.limits.observations}
          <tr>
            <th scope="row">{studyName?.(study.studyDbId) ?? study.studyDbId}</th>
            <td class="text-right">{count(study.units)}</td>
            <td class="text-right">{count(study.observations)}</td>
            <td class="text-right">{count(study.calls)}</td>
            <td>
              {#if fits && narrow}
                <a class="link" href={narrow(study.studyDbId)}>
                  {t('phenotyping.results.onlyThis')}
                </a>
              {:else}
                <span class="text-muted">{t('phenotyping.results.tooLargeAlone')}</span>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else if failure.kind === 'invalid'}
  <div><a class="btn btn-sm" href={reset}>{t('phenotyping.results.reset')}</a></div>
{:else if failure.kind !== 'too-large'}
  <div>
    <button type="button" class="btn btn-sm" onclick={onretry}>
      {t('phenotyping.failure.retry')}
    </button>
  </div>
{/if}
