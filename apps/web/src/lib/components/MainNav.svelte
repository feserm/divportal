<script lang="ts">
  import { page } from '$app/state';
  import { getShell } from '@divportal/ui-kit';
  import { currentId, OUTSIDE_THE_BAR } from '../nav-tree.ts';

  // The main navigation: daisyUI's megamenu in a navbar (https://daisyui.com/components/megamenu/#megamenu-in-a-navbar,
  // DivPortal ADR-0009, "Found while implementing"), on the left next to the instance's name. The links of the section
  // `main` sit in the bar; every other section is a button that opens its links, one flat column, in a dropdown under
  // it. The account's links are in the account menu, the section `footer` in the
  // footer. The menu itself is a popover: below `lg` it is hidden and drawn vertically when the header's menu button
  // (`popovertarget="main-nav-menu"`) opens it, as in daisyUI's example.
  const { t, href, navigation } = getShell();

  // The entries arrive sorted: the sections in their fixed order, then by `order`.
  const sections = $derived.by(() => {
    const groups: { id: string; items: ReturnType<typeof navigation>['nav'] }[] = [];
    for (const item of navigation().nav.filter((entry) => !OUTSIDE_THE_BAR.has(entry.section))) {
      let group = groups.find((candidate) => candidate.id === item.section);
      if (!group) groups.push((group = { id: item.section, items: [] }));
      group.items.push(item);
    }
    return groups;
  });
  // The page the catch-all route shows is known by its registered pattern (`/admin/users/:id`), which does not depend
  // on how the address is written or under which base path (defect 11). Exactly one entry is current: the one whose
  // path is the page or the longest path above it.
  const shown = $derived((page.data as { pattern?: string }).pattern);
  const currentEntry = $derived(currentId(navigation().nav, shown));
  const currentSection = $derived(
    navigation().nav.find((item) => item.id === currentEntry)?.section,
  );

  // A link closes its panel and the folded menu: the page changes without a reload.
  function followed(event: MouseEvent) {
    let open = (event.currentTarget as HTMLElement).closest<HTMLElement>('[popover]');
    while (open) {
      if (open.matches(':popover-open')) open.hidePopover();
      open = open.parentElement?.closest<HTMLElement>('[popover]') ?? null;
    }
  }
</script>

<nav id="main-nav" aria-label={t('app.mainNav')}>
  <div id="main-nav-menu" class="megamenu max-lg:megamenu-vertical" popover>
    <span class="megamenu-active"></span>
    {#each sections as section (section.id)}
      {#if section.id === 'main'}
        {#each section.items as item (item.id)}
          <a
            href={href(item.path)}
            class={currentEntry === item.id ? 'text-primary font-semibold' : ''}
            aria-current={currentEntry === item.id ? 'page' : undefined}
            onclick={followed}
          >
            {t(item.label)}
          </a>
        {/each}
      {:else}
        <!-- Below `lg` daisyUI draws the section names as headings over open lists; the muted colour keeps them at AA. -->
        <button
          type="button"
          popovertarget="nav-{section.id}"
          class="max-lg:text-(--divportal-muted) {currentSection === section.id
            ? 'text-primary font-semibold'
            : ''}"
        >
          {t(`nav.section.${section.id}`)}
        </button>
        <div
          id="nav-{section.id}"
          popover
          class="lg:bg-base-100 lg:border-base-300 lg:border lg:p-2 lg:shadow-lg"
        >
          <ul class="menu min-w-56 gap-1">
            {#each section.items as item (item.id)}
              <li>
                <a
                  href={href(item.path)}
                  class={currentEntry === item.id ? 'menu-active' : ''}
                  aria-current={currentEntry === item.id ? 'page' : undefined}
                  onclick={followed}
                >
                  {t(item.label)}
                </a>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    {/each}
  </div>
</nav>
