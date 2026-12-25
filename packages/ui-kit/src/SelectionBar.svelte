<script lang="ts">
  // The bar of the selection (DivPortal ADR-0009, section 7): how many germplasm are selected, the list with "remove",
  // "clear", "copy PUIs" and "Download CSV". It shows nothing while the selection is empty. M7 adds "Add to
  // collection" through its own registry; the bar takes extra buttons in `actions` for that.
  import type { Snippet } from 'svelte';
  import { getShell } from './context.ts';
  import { saveBlob } from './download.ts';
  import {
    selectionCsv,
    selectionKey,
    type Selection,
    type SelectedGermplasm,
  } from './selection.ts';

  let {
    selection,
    filename = 'selection.csv',
    actions,
  }: { selection: Selection; filename?: string; actions?: Snippet } = $props();
  const { t } = getShell();

  let items = $state.raw<readonly SelectedGermplasm[]>([]);
  $effect(() => selection.subscribe((now) => (items = now)));

  let status = $state('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  function say(text: string) {
    status = text;
    clearTimeout(timer);
    timer = setTimeout(() => (status = ''), 6000);
  }

  const withPui = $derived(items.filter((item) => item.germplasmPUI !== null));

  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(withPui.map((item) => item.germplasmPUI).join('\n'));
      const missing = items.length - withPui.length;
      say(
        t('kit.selection.copied', { count: withPui.length }) +
          (missing > 0 ? ' ' + t('kit.selection.withoutPui', { count: missing }) : ''),
      );
    } catch {
      say(t('kit.selection.copyFailed'));
    }
  }

  function download() {
    const csv = selectionCsv(items, {
      pui: t('kit.selection.column.pui'),
      dbId: t('kit.selection.column.dbId'),
      name: t('kit.selection.column.name'),
      source: t('kit.selection.column.source'),
    });
    saveBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), filename);
  }
</script>

<section
  aria-label={t('kit.selection.label')}
  class="border-base-300 bg-base-100 flex flex-col gap-2 rounded-box border p-3"
  hidden={items.length === 0}
>
  <div class="flex flex-wrap items-center gap-2">
    <p class="font-semibold">{t('kit.selection.count', { count: items.length })}</p>
    <button type="button" class="btn btn-sm" onclick={copy} disabled={withPui.length === 0}>
      {t('kit.selection.copy')}
    </button>
    <button type="button" class="btn btn-sm" onclick={download}>{t('kit.selection.csv')}</button>
    {@render actions?.()}
    <button type="button" class="btn btn-sm btn-ghost" onclick={() => selection.clear()}>
      {t('kit.selection.clear')}
    </button>
    <span class="text-sm" role="status" aria-live="polite">{status}</span>
  </div>
  <details>
    <summary class="cursor-pointer text-sm">{t('kit.selection.show')}</summary>
    <ul class="mt-2 flex max-h-64 flex-col gap-1 overflow-y-auto">
      {#each items as item (selectionKey(item))}
        <li class="flex flex-wrap items-center gap-2 text-sm">
          <span class="font-medium">{item.germplasmName ?? item.germplasmDbId}</span>
          <span class="text-muted font-mono">{item.germplasmPUI ?? t('kit.selection.noPui')}</span>
          <span class="text-muted">{item.source.label}</span>
          <button
            type="button"
            class="btn btn-xs btn-ghost"
            aria-label={t('kit.selection.remove', {
              name: item.germplasmName ?? item.germplasmDbId,
            })}
            onclick={() => selection.remove([item])}
          >
            ×
          </button>
        </li>
      {/each}
    </ul>
  </details>
</section>
