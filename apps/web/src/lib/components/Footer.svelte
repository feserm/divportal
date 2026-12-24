<script lang="ts">
  import { getShell } from '@divportal/ui-kit';
  import type { Branding } from '@divportal/contracts/client';
  import { page } from '$app/state';
  import { currentId } from '../nav-tree.ts';
  import { SOFTWARE } from '../software.ts';

  let { branding }: { branding: Branding } = $props();
  const { t, href, navigation } = getShell();
  // The links of the section `footer` (the API documentation, About this instance).
  const links = $derived(navigation().nav.filter((item) => item.section === 'footer'));
  const current = $derived(
    currentId(navigation().nav, (page.data as { pattern?: string }).pattern),
  );
  const year = new Date().getFullYear();
</script>

<footer class="bg-base-200 border-base-300 border-t px-4 py-4 text-sm">
  <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
    <div class="flex flex-col gap-1">
      <p>{t('app.footer.copyright', { year, name: branding.instanceName })}</p>
      <!-- The software's own attribution: fixed, no setting (ADR-0050). -->
      <p data-testid="software-attribution" class="text-base-content/70">
        {t('app.footer.poweredBy')}
        {#if SOFTWARE.url}
          <a class="link" href={SOFTWARE.url} rel="noopener noreferrer">{SOFTWARE.name}</a>
        {:else}
          {SOFTWARE.name}
        {/if}
        {SOFTWARE.version} ·
        <a class="link" href={SOFTWARE.licenceUrl} rel="noopener noreferrer">
          {t('app.footer.licence', { licence: SOFTWARE.licence })}
        </a>
      </p>
    </div>
    {#if links.length > 0}
      <nav aria-label={t('app.footer.links')}>
        <ul class="flex flex-wrap gap-4">
          {#each links as item (item.id)}
            <li>
              <a
                class="link"
                href={href(item.path)}
                aria-current={current === item.id ? 'page' : undefined}
              >
                {t(item.label)}
              </a>
            </li>
          {/each}
        </ul>
      </nav>
    {/if}
    <nav aria-label={t('app.footer.legal')}>
      <ul class="flex flex-wrap gap-4">
        {#each branding.legalPages as legal (legal)}
          <li><a class="link" href={href(`/legal/${legal}`)}>{t(`legal.${legal}`)}</a></li>
        {/each}
        {#if branding.imprintUrl}
          <li>
            <a class="link" href={branding.imprintUrl} rel="noopener noreferrer">
              {t('legal.imprintExternal')}
            </a>
          </li>
        {/if}
        {#if branding.contactEmail}
          <li>
            <a class="link" href={`mailto:${branding.contactEmail}`}>{t('app.footer.contact')}</a>
          </li>
        {/if}
      </ul>
    </nav>
  </div>
</footer>
