<script lang="ts">
  // A link that leaves DivPortal, to an address `linkOf` allowed (http, https or a DOI); the text is the server's.
  import { getShell } from '@divportal/ui-kit';

  let { href, text }: { href: string; text: string } = $props();
  const { t } = getShell();
</script>

<a class="link break-all" {href} rel="noopener noreferrer nofollow" target="_blank">
  {text}<span class="sr-only"> {t('germplasm.external')}</span> ↗
</a>
