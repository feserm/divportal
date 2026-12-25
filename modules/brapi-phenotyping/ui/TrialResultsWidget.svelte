<script lang="ts">
  // A tile of the start page (registry `ui.widget`, DivPortal ADR-0009, section 8): the trials that started last, each
  // linked to its results. It reads brapi.core's trial list, which is cached and shared with every other user.
  import { unwrap } from '@divportal/contracts/client';
  import { getShell } from '@divportal/ui-kit';
  import { resultsPath } from './paths.ts';

  const { t, api, href } = getShell();
  const SHOWN = 5;

  type Trial = { trialDbId: string; trialName: string | null; startDate: string | null };
  let trials = $state.raw<Trial[]>();
  let failed = $state(false);

  $effect(() => {
    unwrap(api.GET('/results/trials')).then(
      (answer) =>
        (trials = [...(answer.result as Trial[])]
          .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''))
          .slice(0, SHOWN)),
      () => (failed = true),
    );
  });
</script>

<section aria-labelledby="widget-trial-results" class="flex h-full flex-col gap-2 p-4">
  <h2 id="widget-trial-results" class="text-lg font-semibold">
    {t('phenotyping.widget.trials.title')}
  </h2>
  {#if failed}
    <p class="text-sm">{t('phenotyping.widget.trials.failed')}</p>
  {:else if trials === undefined}
    <p class="text-sm">{t('phenotyping.loading')}</p>
  {:else if trials.length === 0}
    <p class="text-sm">{t('phenotyping.widget.trials.none')}</p>
  {:else}
    <ul class="flex flex-col gap-1">
      {#each trials as trial (trial.trialDbId)}
        {@const path = resultsPath(trial.trialDbId)}
        <li class="flex flex-wrap items-baseline justify-between gap-x-2">
          {#if path}
            <a class="link" href={href(path)}>{trial.trialName ?? trial.trialDbId}</a>
          {:else}
            {trial.trialName ?? trial.trialDbId}
          {/if}
          {#if trial.startDate}
            <span class="text-muted text-sm">{trial.startDate.slice(0, 10)}</span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <p class="mt-auto text-sm">
    <a class="link" href={href('/trials/results')}>{t('phenotyping.widget.trials.all')}</a>
  </p>
</section>
