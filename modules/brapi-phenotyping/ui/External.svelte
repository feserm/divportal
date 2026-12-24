<script lang="ts">
  // A server value that `linkOf` allowed as a link (http, https or a DOI) leaves DivPortal; any other is plain text.
  import { getShell } from '@divportal/ui-kit';

  let { value }: { value: { text: string; href: string | null } } = $props();
  const { t } = getShell();
</script>

{#if value.href}
  <a class="link break-all" href={value.href} rel="noopener noreferrer nofollow" target="_blank">
    {value.text}<span class="sr-only"> {t('phenotyping.external')}</span> ↗
  </a>
{:else}
  <span class="break-all">{value.text}</span>
{/if}
