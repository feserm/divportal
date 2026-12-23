<script lang="ts">
  // Administration, BrAPI server (DivPortal ADR-0004, section 12): the address and the token of the one BrAPI server,
  // the calls it offered at the last check, and a button to check again. The address is a setting of brapi.client and
  // saved through the settings route; the token is a secret and saved through the secrets route. **The token is never
  // shown and never sent back**: the page knows only whether one is stored, and its box is emptied the moment it is sent.
  import {
    Alert,
    Breadcrumb,
    describeRoot,
    failureMessage,
    failureOf,
    getShell,
    omitDefaults,
    SubmitButton,
    TextField,
    Time,
  } from '@divportal/ui-kit';
  import { unwrap } from '@divportal/contracts/client';
  import type { BrapiData } from './loaders.ts';

  const TOKEN_SECRET = 'brapi.client.token';

  let { data }: { data: BrapiData } = $props();
  const { t, href, api, refresh, toaster, withReauth } = getShell();

  const status = $derived(data.status);
  // svelte-ignore state_referenced_locally
  let baseUrl = $state(data.status.baseUrl ?? '');
  let token = $state('');
  let saving = $state(false);
  let checking = $state(false);
  let urlErrors = $state<string[]>([]);
  let general = $state<string>();

  async function save(event: SubmitEvent) {
    event.preventDefault();
    // The token leaves the page's memory as it is sent; a failed attempt asks for it again.
    const sending = token;
    token = '';
    saving = true;
    urlErrors = [];
    general = undefined;
    try {
      const address = baseUrl.trim();
      if (address !== (status.baseUrl ?? '')) {
        const values = { ...data.settings.values, baseUrl: address === '' ? undefined : address };
        const stored = omitDefaults(values, describeRoot(data.schema)) as Record<string, unknown>;
        await withReauth(() =>
          unwrap(
            api.PUT('/settings/{module}', {
              params: { path: { module: 'brapi.client' } },
              body: { version: data.settings.version, values: stored },
            }),
          ),
        );
      }
      if (sending !== '') {
        await withReauth(() =>
          unwrap(
            api.PUT('/secrets/{name}', {
              params: { path: { name: TOKEN_SECRET } },
              body: { value: sending },
            }),
          ),
        );
      }
      toaster.success(t('brapi.saved'));
      await refresh();
    } catch (error) {
      const failure = failureOf(error);
      if (failure.status === 422) {
        urlErrors = [...Object.values(failure.fields).flat(), ...failure.general];
      } else {
        general = failureMessage(failure, t);
      }
    } finally {
      saving = false;
    }
  }

  async function check() {
    checking = true;
    general = undefined;
    try {
      const answer = await withReauth(() => unwrap(api.POST('/brapi/serverinfo/check')));
      if (answer.lastError) toaster.error(t('brapi.check.failed'));
      else toaster.success(t('brapi.check.done', { count: answer.calls?.length ?? 0 }));
      await refresh();
    } catch (error) {
      general = failureMessage(failureOf(error), t);
    } finally {
      checking = false;
    }
  }

  const errorText = (error: NonNullable<BrapiData['status']['lastError']>) =>
    error.status === null
      ? t(`brapi.error.${error.kind}`)
      : t('brapi.error.withStatus', { kind: t(`brapi.error.${error.kind}`), status: error.status });
</script>

<svelte:head>
  <title>{t('brapi.title')} · {t('nav.section.admin')}</title>
</svelte:head>

<div class="mx-auto flex max-w-4xl flex-col gap-6">
  <Breadcrumb items={[{ label: t('nav.section.admin') }, { label: t('brapi.title') }]} />
  <h1 class="text-3xl font-bold tracking-tight">{t('brapi.title')}</h1>
  <p class="max-w-prose">{t('brapi.lead')}</p>
  {#if general}<Alert kind="error">{general}</Alert>{/if}

  <section class="card bg-base-100 border-base-300 border" aria-labelledby="connection-title">
    <div class="card-body gap-4">
      <h2 id="connection-title" class="card-title">{t('brapi.connection')}</h2>
      <form method="post" onsubmit={save} class="flex flex-col gap-4">
        <TextField
          label={t('brapi.baseUrl')}
          name="baseUrl"
          type="url"
          autocomplete="off"
          bind:value={baseUrl}
          hint={t('brapi.baseUrlHint')}
          errors={urlErrors}
          maxlength={2000}
        />
        <TextField
          label={t('brapi.token')}
          type="password"
          name="brapiToken"
          autocomplete="new-password"
          bind:value={token}
          hint={status.tokenSet ? t('brapi.tokenHintSet') : t('brapi.tokenHintUnset')}
          maxlength={4096}
        />
        <div class="flex flex-wrap items-center gap-4">
          <SubmitButton busy={saving}>{t('brapi.save')}</SubmitButton>
          <a class="link text-sm" href={href('/admin/settings/brapi.client')}>
            {t('brapi.moreSettings')}
          </a>
        </div>
      </form>
    </div>
  </section>

  <section class="card bg-base-100 border-base-300 border" aria-labelledby="status-title">
    <div class="card-body gap-4">
      <h2 id="status-title" class="card-title">{t('brapi.status')}</h2>
      <dl class="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2" data-testid="brapi-status">
        <dt class="font-semibold">{t('brapi.server')}</dt>
        <dd>{status.serverName ?? t('brapi.unknown')}</dd>
        <dt class="font-semibold">{t('brapi.token')}</dt>
        <dd>{status.tokenSet ? t('brapi.tokenSet') : t('brapi.tokenUnset')}</dd>
        <dt class="font-semibold">{t('brapi.takenAt')}</dt>
        <dd>
          {#if status.takenAt}<Time iso={status.takenAt} />{:else}{t('brapi.never')}{/if}
        </dd>
        <dt class="font-semibold">{t('brapi.checkedAt')}</dt>
        <dd>
          {#if status.checkedAt}<Time iso={status.checkedAt} />{:else}{t('brapi.never')}{/if}
        </dd>
      </dl>
      {#if status.lastError}
        <Alert kind="warning">
          {errorText(status.lastError)}
          {#if status.calls}{t('brapi.keptAnswer')}{/if}
        </Alert>
      {/if}
      <div class="flex flex-wrap items-center gap-4">
        <button
          type="button"
          class="btn btn-primary"
          disabled={checking || !status.baseUrl}
          onclick={check}
        >
          {#if checking}<span class="loading loading-spinner loading-sm"></span>{/if}
          {t('brapi.check')}
        </button>
        <a class="link text-sm" href={href('/admin/modules')}>{t('brapi.modulesLink')}</a>
      </div>
    </div>
  </section>

  <section aria-labelledby="calls-title" class="flex flex-col gap-2">
    <h2 id="calls-title" class="text-2xl font-semibold">
      {t('brapi.calls')}
      {#if status.calls}<span class="badge badge-neutral ml-2">{status.calls.length}</span>{/if}
    </h2>
    {#if !status.calls}
      <p>{t('brapi.calls.none')}</p>
    {:else}
      <div class="overflow-x-auto">
        <table class="table" data-testid="brapi-calls">
          <caption class="sr-only">{t('brapi.calls')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('brapi.calls.service')}</th>
              <th scope="col">{t('brapi.calls.methods')}</th>
              <th scope="col">{t('brapi.calls.versions')}</th>
            </tr>
          </thead>
          <tbody>
            {#each status.calls as call, index (index)}
              <tr>
                <th scope="row" class="font-normal"><code>{call.service}</code></th>
                <td>{call.methods.join(', ')}</td>
                <td>{call.versions?.join(', ') ?? '–'}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
</div>
