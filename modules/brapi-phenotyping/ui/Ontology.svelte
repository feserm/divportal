<script lang="ts">
  // The ontology reference of a variable, trait, method or scale, exactly as the server gives it.
  import { getShell } from '@divportal/ui-kit';
  import External from './External.svelte';
  import type { VariableAnswer } from './loaders.ts';

  let { ontology }: { ontology: NonNullable<VariableAnswer['ontology']> } = $props();
  const { t } = getShell();
  const name = $derived(
    [ontology.ontologyName, ontology.version && `(${ontology.version})`].filter((p) => p).join(' '),
  );
</script>

<dt class="font-medium">{t('phenotyping.variable.ontology')}</dt>
<dd class="flex flex-col gap-1">
  {#if name}<span>{name}</span>{/if}
  {#each ontology.links as link, index (index)}
    <span>
      <External value={link} />
      {#if link.type}<span class="text-muted text-sm"> · {link.type}</span>{/if}
    </span>
  {/each}
</dd>
