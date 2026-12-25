<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import { page } from '$app/state';
  import { getShell, UserAvatar } from '@divportal/ui-kit';
  import Icon from './Icon.svelte';
  import { currentId } from '../nav-tree.ts';

  const { t, href, api, session, navigation } = getShell();
  // The links of the section `account` (the profile, the notification settings), above signing out.
  const links = $derived(navigation().nav.filter((item) => item.section === 'account'));
  const current = $derived(
    currentId(navigation().nav, (page.data as { pattern?: string }).pattern),
  );
  let open = $state(false);
  let root = $state<HTMLElement>();
  let busy = $state(false);
  let failed = $state(false);
  const who = $derived(session());

  async function logout() {
    busy = true;
    failed = false;
    try {
      const { response } = await api.POST('/auth/logout');
      if (!response.ok) throw new Error('logout failed');
      open = false;
      // The session is gone: ask the server again who this is, then show the public start page.
      await invalidateAll();
      await goto(href('/'));
    } catch {
      failed = true;
    } finally {
      busy = false;
    }
  }

  // A click anywhere else closes the menu (a click inside it is the menu's own business).
  function outside(event: MouseEvent) {
    if (open && root && !root.contains(event.target as Node)) open = false;
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && open) {
      open = false;
      (event.currentTarget as HTMLElement).querySelector('button')?.focus();
    }
  }
</script>

<svelte:window onclick={outside} />

{#if who}
  <div class="relative" bind:this={root} {onkeydown} role="presentation">
    <button
      type="button"
      class="btn btn-ghost btn-sm gap-2"
      aria-haspopup="true"
      aria-expanded={open}
      aria-controls="account-menu"
      aria-label={`${t('app.account.menu')}: ${who.user.username}`}
      onclick={() => (open = !open)}
    >
      <UserAvatar hash={who.user.avatarHash} size="md" />
      <span class="hidden sm:inline">{who.user.username}</span>
      <Icon name="chevronDown" size={14} />
    </button>
    {#if open}
      <div
        id="account-menu"
        class="menu bg-base-100 border-base-300 absolute end-0 z-30 mt-2 w-60 rounded-box border p-2 shadow-lg"
      >
        <p class="px-3 py-2 text-sm">{t('app.account.signedInAs', { name: who.user.username })}</p>
        <ul>
          {#each links as item (item.id)}
            <li>
              <a
                href={href(item.path)}
                class={current === item.id ? 'menu-active' : ''}
                aria-current={current === item.id ? 'page' : undefined}
                onclick={() => (open = false)}
              >
                <Icon name={item.icon ?? 'dot'} size={18} />
                {t(item.label)}
              </a>
            </li>
          {/each}
          <li>
            <button type="button" onclick={logout} disabled={busy}>
              <Icon name="logout" size={18} />
              {busy ? t('app.account.loggingOut') : t('app.account.logout')}
            </button>
          </li>
        </ul>
        {#if failed}
          <p class="text-error px-3 py-2 text-sm" role="alert">{t('app.account.logoutFailed')}</p>
        {/if}
      </div>
    {/if}
  </div>
{:else}
  <a class="btn btn-primary btn-sm" href={href('/login')}>{t('app.account.signIn')}</a>
{/if}
