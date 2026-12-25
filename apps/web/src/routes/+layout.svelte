<script lang="ts">
  import '../app.css';
  import { navigating, page } from '$app/state';
  import {
    afterNavigate,
    beforeNavigate,
    goto,
    invalidateAll,
    replaceState,
  } from '$app/navigation';
  import { onMount } from 'svelte';
  import { createApiClient } from '@divportal/contracts/client';
  import { isLocalPath, url } from '@divportal/contracts';
  import {
    createReauthController,
    createToaster,
    createTranslator,
    mergeBundles,
    ReauthDialog,
    setShell,
    takeReturn,
    Toasts,
    uiKitMessages,
    type Intent,
    type Shell,
  } from '@divportal/ui-kit';
  import AccountMenu from '#lib/components/AccountMenu.svelte';
  import Footer from '#lib/components/Footer.svelte';
  import Icon from '#lib/components/Icon.svelte';
  import MainNav from '#lib/components/MainNav.svelte';
  import Widget from '#lib/components/Widget.svelte';
  import { shownPage } from '#lib/shown-page.ts';
  import Widgets from '#lib/components/Widgets.svelte';
  import ThemeToggle from '#lib/components/ThemeToggle.svelte';
  import { logoSources } from '#lib/logos.ts';
  import { themeHref } from '#lib/theme-link.ts';
  import { shellMessages } from '#lib/messages.ts';
  import { forwardWizardExtensions } from '#lib/wizard-extensions.ts';
  import { uiModules } from '../generated/ui.ts';
  import type { LayoutProps } from './$types';

  let { data, children }: LayoutProps = $props();

  // What a module contributes to the services wizard and page reaches the pages that read it, once per process.
  forwardWizardExtensions(uiModules);

  const bundles = mergeBundles([
    shellMessages,
    uiKitMessages,
    ...uiModules.map((module) => module.messages),
  ]);
  // The language follows the page's data, so a changed preference takes effect after `invalidateAll()`.
  const translate = $derived(createTranslator(bundles, data.locale));
  const t = (key: string, params?: Record<string, string | number>) => translate(key, params);
  // `BASE_PATH` is a constant of the process, so reading it once is right.
  // svelte-ignore state_referenced_locally
  const basePath = data.basePath;
  const href = (path: string) => url(basePath, path);
  const api = createApiClient({
    basePath,
    csrfToken: () => data.session?.csrfToken ?? undefined,
  });

  // The server wrote `lang` for the first page; a change of language by client navigation updates it.
  $effect(() => {
    document.documentElement.lang = data.locale;
  });

  const localPath = (candidate: unknown) => (isLocalPath(basePath, candidate) ? candidate : null);

  // Session storage may be missing (a private window) or throw: the dialog then cannot resume a change
  // after a visit to the provider, and says nothing more about it.
  const storage = () => {
    try {
      return window.sessionStorage;
    } catch {
      return undefined;
    }
  };

  const reauth = createReauthController({
    api,
    get storage() {
      return storage();
    },
    path: () => `${window.location.pathname}${window.location.search}`,
    navigate: (address) => window.location.assign(address),
  });

  const toaster = createToaster();

  // Pages that hold unsaved work register a guard; leaving (a link, a reload, a closed tab) asks first.
  // Not state: it is read only when the person leaves, never to draw anything.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const guards = new Set<() => boolean>();
  const unsaved = () => [...guards].some((isDirty) => isDirty());
  beforeNavigate((navigation) => {
    if (navigation.willUnload) {
      if (unsaved()) navigation.cancel(); // the browser shows its own prompt
      return;
    }
    if (unsaved() && !window.confirm(t('kit.wizard.leave'))) navigation.cancel();
  });
  // The page is interactive from here on (the children have mounted): handlers exist and bound state follows input.
  onMount(() => {
    document.body.dataset.hydrated = 'true';
  });
  onMount(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!unsaved()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  });

  // The widgets that follow the pages (Shell.onNavigated, ADR-0054). Each hears the page on screen when it starts and
  // after every navigation.
  type NavigatedListener = Parameters<Shell['onNavigated']>[0];
  // Not state: nothing is drawn from it.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const navigatedListeners = new Set<NavigatedListener>();
  const currentPage = () =>
    shownPage(basePath, { data: page.data, status: page.status, pathname: page.url.pathname });
  afterNavigate(() => {
    const shown = currentPage();
    for (const listener of navigatedListeners) listener(shown);
  });

  // What the person asked for before they left for the provider: kept here until the page asks for it.
  let returnedIntent: Intent | undefined;

  setShell({
    href,
    t,
    api,
    session: () => data.session,
    navigation: () => data.navigation,
    branding: () => data.branding,
    locale: () => data.locale,
    localPath,
    refresh: () => invalidateAll(),
    goto: (address, options) =>
      goto(address, {
        replaceState: options?.replace,
        ...(options?.keep && { reset: false }),
      }),
    navigating: () => navigating.to !== null,
    replaceUrl: (address) => void replaceState(address, {}),
    withReauth: (action, intent) => reauth.run(action, intent),
    toaster,
    Widgets,
    Widget,
    guardLeave: (isDirty) => {
      guards.add(isDirty);
      return () => void guards.delete(isDirty);
    },
    onNavigated: (listener) => {
      navigatedListeners.add(listener);
      listener(currentPage());
      return () => void navigatedListeners.delete(listener);
    },
    takeIntent: (id) => {
      if (returnedIntent?.id !== id) return undefined;
      const { payload } = returnedIntent;
      returnedIntent = undefined;
      return { payload };
    },
  });

  // The provider's callback ends at the start page with no return path. When this load is that return,
  // the page that asked for the change is opened again and finds its intent waiting.
  onMount(() => {
    const returned = takeReturn(storage(), localPath);
    if (!returned || !data.session) return;
    returnedIntent = returned.intent;
    void goto(returned.path, { replaceState: true });
  });

  const brand = $derived(data.branding);
  // The start page uses the full width; every other page keeps a readable column. Wide tables join this list: the germplasm (DivPortal
  // ADR-0006, section 8) and the trial results (ADR-0009, section 9).
  const WIDE_PAGES = [
    '/',
    '/germplasm',
    '/germplasm/:germplasmDbId',
    '/trials/results',
    '/trials/:trialDbId/results',
  ];
  const wide = $derived(WIDE_PAGES.includes((page.data as { pattern?: string }).pattern ?? ''));
  const theme = $derived(themeHref(brand, href));
  const logos = $derived(logoSources(brand.logos, (hash) => href(`/api/internal/files/${hash}`)));
</script>

<svelte:head>
  <title>{brand.instanceName}</title>
  <!-- No icon of the software's own (no hard-coded branding): an empty one, so the browser asks for no /favicon.ico. -->
  <link rel="icon" href="data:," />
  <!-- The administrator's theme colours (ADR-0051), only when some are set: a stylesheet from this origin, never inline style. -->
  {#if theme}<link rel="stylesheet" href={theme} />{/if}
</svelte:head>

<a
  href="#main"
  class="btn btn-primary sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50"
>
  {t('app.skipToContent')}
</a>

<div class="flex min-h-screen">
  <div class="flex min-w-0 flex-1 flex-col">
    <header class="navbar bg-base-100 border-base-300 sticky top-0 z-10 gap-2 border-b px-4">
      <!-- The instance's name and the main navigation on the left (ADR-0009), the theme, the header widgets and
           the account on the right. -->
      <div class="flex min-w-0 flex-1 items-center gap-4">
        <a href={href('/')} class="flex min-w-0 shrink-0 items-center gap-2 text-lg font-bold">
          <!-- The operator's uploaded logo; none until there is one. -->
          {#if logos.light}<img class="logo-light h-8 w-auto" src={logos.light} alt="" />{/if}
          {#if logos.dark}<img class="logo-dark h-8 w-auto" src={logos.dark} alt="" />{/if}
          <span class="truncate">{brand.instanceName}</span>
        </a>
        {#if !data.bootstrap}<MainNav />{/if}
      </div>
      {#if !data.bootstrap}
        <div class="flex shrink-0 items-center gap-2">
          <!-- Below `sm` there is no room for the theme buttons; the system's choice of light or dark applies. -->
          <div class="max-sm:hidden"><ThemeToggle /></div>
          <Widgets slot="header" />
          <AccountMenu />
          <button
            type="button"
            class="btn btn-ghost btn-sm lg:hidden"
            aria-label={t('app.menu.open')}
            popovertarget="main-nav-menu"
          >
            <Icon name="menu" />
          </button>
        </div>
      {/if}
    </header>
    <main
      id="main"
      tabindex="-1"
      class="mx-auto w-full flex-1 p-4 sm:p-6 {wide ? '' : 'max-w-6xl'}"
    >
      {@render children()}
    </main>
    <Footer branding={brand} />
  </div>
</div>

<!-- Widgets with nothing to show that run on every page (the usage tracker, ADR-0054). Outside the bootstrap check: they decide themselves. -->
<Widgets slot="page-end" />
<ReauthDialog controller={reauth} />
<Toasts {toaster} />
