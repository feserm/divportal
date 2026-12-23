<script lang="ts">
  // "Copy" for the PUI (DivPortal ADR-0006, section 6): the clipboard API on a click, which needs a secure context
  // (HTTPS, or localhost). When it is missing or refused, the PUI's text is selected and the status says how to copy it
  // by keyboard. The PUI stays visible and selectable either way.
  import { getShell } from '@divportal/ui-kit';

  let { pui }: { pui: string } = $props();
  const { t } = getShell();

  let field = $state<HTMLInputElement>();
  let status = $state('');
  let timer: ReturnType<typeof setTimeout> | undefined;

  function say(text: string) {
    status = text;
    clearTimeout(timer);
    timer = setTimeout(() => (status = ''), 4000);
  }

  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(pui);
      say(t('germplasm.pui.copied'));
    } catch {
      field?.focus();
      field?.select();
      say(t('germplasm.pui.copyByHand'));
    }
  }
</script>

<span class="flex flex-wrap items-center gap-2">
  <input
    bind:this={field}
    class="input input-sm input-bordered w-full max-w-xl font-mono"
    readonly
    value={pui}
    aria-label={t('germplasm.pui.label')}
  />
  <button type="button" class="btn btn-sm" onclick={copy}>{t('germplasm.pui.copy')}</button>
  <span class="text-sm" role="status" aria-live="polite">{status}</span>
</span>
