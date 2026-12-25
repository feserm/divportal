<script lang="ts">
  // A tile of the start page (registry `ui.widget`, DivPortal ADR-0009, section 8): the five studies that started last,
  // linked to their pages. It reads brapi.core's study list, which is cached and shared with every other user.
  import { unwrap } from '@divportal/contracts/client';
  import { getShell } from '@divportal/ui-kit';

  const { t, api, href } = getShell();

  type Study = { studyDbId: string; studyName: string | null; startDate: string | null };
  let studies = $state.raw<Study[]>();
  let failed = $state(false);

  $effect(() => {
    unwrap(
      api.GET('/studies', { params: { query: { sort: 'startDate', dir: 'desc', pageSize: '5' } } }),
    ).then(
      (answer) => (studies = answer.result as Study[]),
      () => (failed = true),
    );
  });
</script>

<section aria-labelledby="widget-recent-studies" class="flex h-full flex-col gap-2 p-4">
  <h2 id="widget-recent-studies" class="text-lg font-semibold">{t('core.widget.recent.title')}</h2>
  {#if failed}
    <p class="text-sm">{t('core.widget.recent.failed')}</p>
  {:else if studies === undefined}
    <p class="text-sm">{t('core.widget.loading')}</p>
  {:else if studies.length === 0}
    <p class="text-sm">{t('core.widget.recent.none')}</p>
  {:else}
    <ul class="flex flex-col gap-1">
      {#each studies as study (study.studyDbId)}
        <li class="flex flex-wrap items-baseline justify-between gap-x-2">
          <a class="link" href={href(`/studies/${encodeURIComponent(study.studyDbId)}`)}>
            {study.studyName ?? study.studyDbId}
          </a>
          {#if study.startDate}
            <span class="text-muted text-sm">{study.startDate.slice(0, 10)}</span>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <p class="mt-auto text-sm">
    <a class="link" href={href('/studies')}>{t('core.widget.recent.all')}</a>
  </p>
</section>
