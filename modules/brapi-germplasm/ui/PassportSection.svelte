<script lang="ts">
  // The germplasm page's section "Passport (MCPD)" (registry `germplasm.section`, needs
  // `GET germplasm/{germplasmDbId}/mcpd`): the MCPD lines the server fills, in MCPD's order, and the collecting site on
  // a map. Remarks are plain text, shown escaped with their line breaks; nothing is read as Markdown.
  import type { UiSectionProps } from '@divportal/contracts';
  import { unwrap } from '@divportal/contracts/client';
  import { Chart, getShell, type ChartSpec } from '@divportal/ui-kit';
  import External from './External.svelte';
  import type { GermplasmContext } from './germplasm-context.ts';
  import { failureOf, type Failure } from './loaders.ts';
  import SectionFailure from './SectionFailure.svelte';

  let { context }: UiSectionProps<GermplasmContext> = $props();
  const { t, api } = getShell();

  type Passport = {
    facts: { key: string; value: string; link: string | null }[];
    collectingSite: { latitude: number; longitude: number } | null;
  } | null;
  let passport = $state.raw<Passport>();
  let loaded = $state(false);
  let failure = $state<Failure>();

  async function load() {
    failure = undefined;
    try {
      const answer = await unwrap(
        api.GET('/germplasm/{germplasmDbId}/mcpd', {
          params: { path: { germplasmDbId: context.germplasmDbId } },
        }),
      );
      passport = answer.passport;
      loaded = true;
    } catch (error) {
      failure = failureOf(error);
    }
  }
  $effect(() => {
    void load();
  });

  /** The facts grouped by line, keeping MCPD's order: one heading, several values. */
  const groups = $derived(
    (passport?.facts ?? []).reduce<
      { key: string; values: { value: string; link: string | null }[] }[]
    >((all, fact) => {
      const last = all.at(-1);
      if (last?.key === fact.key) last.values.push(fact);
      else all.push({ key: fact.key, values: [fact] });
      return all;
    }, []),
  );
  const site = $derived<ChartSpec | undefined>(
    passport?.collectingSite
      ? {
          type: 'map',
          categories: [t('germplasm.mcpd.collectingSite')],
          series: [
            { name: t('germplasm.map.longitude'), values: [passport.collectingSite.longitude] },
            { name: t('germplasm.map.latitude'), values: [passport.collectingSite.latitude] },
          ],
          unit: '°',
        }
      : undefined,
  );
</script>

{#if failure}
  <SectionFailure {failure} onretry={load} />
{:else if !loaded}
  <p class="text-sm">{t('germplasm.loading')}</p>
{:else if passport === null}
  <p>{t('germplasm.passport.none')}</p>
{:else if groups.length === 0}
  <p>{t('germplasm.passport.empty')}</p>
{:else}
  <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
    {#each groups as group (group.key)}
      <dt class="font-medium">{t(`germplasm.mcpd.${group.key}`)}</dt>
      <dd class:whitespace-pre-line={group.key === 'remarks'}>
        {#if group.values.length === 1}
          {@const one = group.values[0]!}
          {#if one.link}<External href={one.link} text={one.value} />{:else}{one.value}{/if}
        {:else}
          <ul>
            {#each group.values as item, index (index)}
              <li>
                {#if item.link}<External
                    href={item.link}
                    text={item.value}
                  />{:else}{item.value}{/if}
              </li>
            {/each}
          </ul>
        {/if}
      </dd>
    {/each}
  </dl>
  {#if site}
    <Chart spec={site} label={t('germplasm.map.site')} size="sm" />
  {/if}
{/if}
