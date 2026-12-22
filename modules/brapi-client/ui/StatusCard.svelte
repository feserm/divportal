<script lang="ts">
  // A card on the shell's page of modules (slot `admin-modules`): which BrAPI server the states below come from,
  // when it was last read, and a link to its page. Read through the status route, so it shows what that page would.
  import { onMount } from 'svelte';
  import { getShell, Time } from '@divportal/ui-kit';
  import { unwrap } from '@divportal/contracts/client';
  import type { BrapiStatus } from './loaders.ts';

  const { t, href, api } = getShell();
  const titleId = $props.id();
  let status = $state<BrapiStatus>();
  let failed = $state(false);

  onMount(async () => {
    try {
      status = await unwrap(api.GET('/brapi/status'));
    } catch {
      failed = true;
    }
  });
</script>

<section
  class="card bg-base-100 border-base-300 border"
  aria-labelledby={titleId}
  data-testid="brapi-status-card"
>
  <div class="card-body gap-2">
    <h2 id={titleId} class="card-title text-base">{t('brapi.title')}</h2>
    {#if failed}
      <p class="text-error text-sm" role="alert">{t('brapi.card.failed')}</p>
    {:else if status === undefined}
      <p class="text-sm">{t('brapi.card.loading')}</p>
    {:else if !status.baseUrl}
      <p class="text-sm">{t('brapi.card.unset')}</p>
    {:else if status.takenAt}
      <p class="text-sm">
        {t('brapi.card.calls', {
          server: status.serverName ?? status.baseUrl,
          count: status.calls?.length ?? 0,
        })}
        <Time iso={status.takenAt} />
      </p>
    {:else}
      <p class="text-sm">{t('brapi.card.unknown')}</p>
    {/if}
    <div class="card-actions">
      <a class="link text-sm" href={href('/admin/brapi')}>{t('brapi.card.link')}</a>
    </div>
  </div>
</section>
