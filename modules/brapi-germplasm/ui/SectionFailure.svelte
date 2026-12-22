<script lang="ts">
  // Why a section could not load, with "Try again"; the rest of the page stays.
  import { Alert, getShell } from '@divportal/ui-kit';
  import type { Failure } from './loaders.ts';

  let { failure, onretry }: { failure: Failure; onretry: () => void } = $props();
  const { t } = getShell();
</script>

<Alert kind="error">
  {failure.kind === 'busy'
    ? t('germplasm.failure.busy', { seconds: failure.retryAfterSeconds })
    : t('germplasm.failure.unavailable')}
</Alert>
<div>
  <button type="button" class="btn btn-sm" onclick={onretry}>{t('germplasm.failure.retry')}</button>
</div>
