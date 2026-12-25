<script lang="ts">
  // A tile of the start page (registry `ui.widget`, DivPortal ADR-0009, sections 7 and 8): the tab's selection of
  // germplasm with its bar (copy the PUIs, download the CSV, clear), or how to start one. It reads nothing from BrAPI.
  import {
    getShell,
    SelectionBar,
    sharedSelection,
    type SelectedGermplasm,
  } from '@divportal/ui-kit';

  const { t, href } = getShell();
  const selection = sharedSelection(href('/'));
  let picked = $state.raw<readonly SelectedGermplasm[]>([]);
  $effect(() => selection.subscribe((now) => (picked = now)));
</script>

<section aria-labelledby="widget-selection" class="flex h-full flex-col gap-2 p-4">
  <h2 id="widget-selection" class="text-lg font-semibold">
    {t('phenotyping.widget.selection.title')}
  </h2>
  {#if picked.length === 0}
    <p class="text-sm">
      {t('phenotyping.widget.selection.empty')}
      <a class="link" href={href('/trials/results')}>{t('phenotyping.widget.trials.all')}</a>
    </p>
  {/if}
  <SelectionBar {selection} filename="divportal-selection.csv" />
</section>
