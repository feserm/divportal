<script lang="ts">
  // Administration, modules (DivPortal ADR-0003): every loaded module with its state (on, off by the operator,
  // unavailable) and why, and a switch for each optional module that nothing else needs. The states come from
  // the kernel; a switch is checked again by the route (core.settings.write).
  import { Alert, Breadcrumb, failureMessage, failureOf, getShell } from '@divportal/ui-kit';
  import { unwrap } from '@divportal/contracts/client';
  import type { ModuleRow, ModulesData } from './loaders.ts';

  let { data }: { data: ModulesData } = $props();
  const { t, href, api, refresh, toaster, withReauth, Widgets } = getShell();

  let busy = $state<string>();
  /** What the operator asked for while the answer is on its way, so the switch does not jump back. */
  let pending = $state<Record<string, boolean>>({});
  let general = $state<string>();

  const call = (c: { method: string; service: string }) => `${c.method} ${c.service}`;
  const nameOf = (id: string) => data.modules.find((m) => m.id === id)?.displayName ?? id;
  const badge: Record<ModuleRow['state'], string> = {
    on: 'badge-success',
    off: 'badge-neutral',
    unavailable: 'badge-warning',
  };

  async function toggle(row: ModuleRow, enabled: boolean) {
    busy = row.id;
    pending[row.id] = enabled;
    general = undefined;
    try {
      await withReauth(() =>
        unwrap(
          api.PUT('/admin/modules/{module}', {
            params: { path: { module: row.id } },
            body: { enabled },
          }),
        ),
      );
      toaster.success(
        t(enabled ? 'admin.modules.switchedOn' : 'admin.modules.switchedOff', {
          module: row.displayName,
        }),
      );
    } catch (error) {
      general = failureMessage(failureOf(error), t);
    } finally {
      busy = undefined;
      // The menu and the state of the other modules may have changed with it.
      await refresh();
      delete pending[row.id];
    }
  }
</script>

<svelte:head>
  <title>{t('admin.modules.title')} · {t('admin.settings.title')}</title>
</svelte:head>

<div class="flex flex-col gap-6">
  <Breadcrumb
    items={[
      { label: t('nav.section.admin') },
      { label: t('admin.settings.title'), href: href('/admin/settings') },
      { label: t('admin.modules.title') },
    ]}
  />
  <h1 class="text-3xl font-bold tracking-tight">{t('admin.modules.title')}</h1>
  <p class="max-w-prose">{t('admin.modules.lead')}</p>
  {#if general}<Alert kind="error">{general}</Alert>{/if}
  <!-- Cards of other modules about where the states come from (the BrAPI server of brapi.client). -->
  <Widgets slot="admin-modules" />

  <div class="overflow-x-auto">
    <table class="table" data-testid="modules">
      <caption class="sr-only">{t('admin.modules.title')}</caption>
      <thead>
        <tr>
          <th scope="col">{t('admin.modules.module')}</th>
          <th scope="col">{t('admin.modules.state')}</th>
          <th scope="col">{t('admin.modules.reasons')}</th>
          <th scope="col">{t('admin.modules.switch')}</th>
        </tr>
      </thead>
      <tbody>
        {#each data.modules as row (row.id)}
          <tr id={`module-${row.id}`} data-testid={`module-${row.id}`}>
            <th scope="row" class="font-normal">
              {row.displayName}
              <code class="num block text-xs opacity-80">{row.id}</code>
            </th>
            <td>
              <span class={`badge ${badge[row.state]}`} data-testid="state">
                {t(`admin.modules.state.${row.state}`)}
              </span>
            </td>
            <td>
              <ul class="flex flex-col gap-1 text-sm">
                {#each row.reasons as reason, index (index)}
                  <li>
                    {#if reason.kind === 'missing-call'}
                      {t('admin.modules.reason.missingCall', { call: call(reason.call) })}
                    {:else if reason.kind === 'capabilities-unknown'}
                      {t('admin.modules.reason.unknown')}
                    {:else}
                      <a class="link" href={`#module-${reason.module}`}>
                        {t('admin.modules.reason.dependency', {
                          module: nameOf(reason.module),
                          state: t(`admin.modules.state.${reason.state}`),
                        })}
                      </a>
                    {/if}
                  </li>
                {/each}
                {#if row.missingOptional.length > 0}
                  <li class="opacity-80">
                    {t('admin.modules.missingOptional', {
                      calls: row.missingOptional.map(call).join(', '),
                    })}
                  </li>
                {/if}
                {#if row.switchIgnored}
                  <li class="text-warning">{t('admin.modules.switchIgnored')}</li>
                {/if}
              </ul>
            </td>
            <td>
              {#if row.switchable}
                <input
                  type="checkbox"
                  class="toggle toggle-primary"
                  checked={pending[row.id] ?? row.enabled}
                  disabled={busy !== undefined}
                  aria-label={t('admin.modules.switchNamed', { module: row.displayName })}
                  onchange={(event) => toggle(row, event.currentTarget.checked)}
                />
              {:else}
                <span class="text-sm opacity-80">
                  {t(
                    row.kind === 'core'
                      ? 'admin.modules.fixed.core'
                      : 'admin.modules.fixed.required',
                  )}
                </span>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>
