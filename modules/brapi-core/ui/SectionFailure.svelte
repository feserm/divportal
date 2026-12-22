<script lang="ts">
  // Why a section of the study page could not load, with "Try again"; the rest of the page stays.
  import { Alert, getShell } from '@divportal/ui-kit';
  import type { ListFailure } from './loaders.ts';

  let { failure, onretry }: { failure: ListFailure; onretry: () => void } = $props();
  const { t } = getShell();
</script>

<Alert kind="error">
  {failure.kind === 'busy'
    ? t('explore.failure.busy', { seconds: failure.retryAfterSeconds })
    : t('explore.failure.unavailable')}
</Alert>
<div>
  <button type="button" class="btn btn-sm" onclick={onretry}>{t('explore.failure.retry')}</button>
</div>
