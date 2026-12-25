<script lang="ts">
  // A tile of the start page (registry `ui.widget`, DivPortal ADR-0009, section 8): a search for germplasm by name,
  // PUI or accession number, sent to the search page. It reads nothing until the person searches.
  import { getShell } from '@divportal/ui-kit';

  const { t, href, goto } = getShell();
  let text = $state('');

  function search(event: SubmitEvent) {
    event.preventDefault();
    const q = text.trim();
    void goto(href('/germplasm') + (q ? `?q=${encodeURIComponent(q)}` : ''));
  }
</script>

<section aria-labelledby="widget-germplasm-search" class="flex h-full flex-col gap-2 p-4">
  <h2 id="widget-germplasm-search" class="text-lg font-semibold">
    {t('germplasm.widget.title')}
  </h2>
  <form role="search" class="flex flex-wrap gap-2" onsubmit={search}>
    <input
      class="input input-bordered min-w-0 flex-1"
      type="search"
      bind:value={text}
      aria-label={t('germplasm.widget.label')}
      placeholder={t('germplasm.widget.placeholder')}
    />
    <button type="submit" class="btn btn-primary">{t('germplasm.widget.search')}</button>
  </form>
</section>
