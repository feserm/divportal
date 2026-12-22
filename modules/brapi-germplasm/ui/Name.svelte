<script lang="ts">
  // A name from the BrAPI server, as text (escaped); germplasm without one shows its DbId, marked as such.
  import { getShell } from '@divportal/ui-kit';

  let { name, id }: { name: string | null; id: string } = $props();
  const { t } = getShell();
</script>

{#if name}{name}{:else}<span class="italic opacity-70" title={t('germplasm.noName')}>
    {id}
  </span>{/if}
