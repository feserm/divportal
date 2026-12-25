<script lang="ts">
  // Explore › Variables › one variable (DivPortal ADR-0009, section 5): the variable, its trait, method and scale with
  // the scale's categories, and the ontology references as the server gives them. Every value is the server's, shown
  // as escaped text; descriptions keep their line breaks and are never Markdown.
  import type { UiSectionProps } from '@divportal/contracts';
  import { Alert, Breadcrumb, getShell } from '@divportal/ui-kit';
  import External from './External.svelte';
  import Ontology from './Ontology.svelte';
  import type { VariableData } from './loaders.ts';
  import { variablePath } from './paths.ts';
  import type { VariableContext } from './variable-context.ts';

  let { data }: { data: VariableData } = $props();
  const { t, href, goto, Widget } = getShell();

  const v = $derived(data.variable);
  const title = $derived(v?.observationVariableName ?? data.observationVariableDbId);
  const range = $derived(
    v && (v.scale.minimumValue !== null || v.scale.maximumValue !== null)
      ? `${v.scale.minimumValue ?? '…'} – ${v.scale.maximumValue ?? '…'}`
      : null,
  );
  const context = $derived<UiSectionProps<VariableContext> | undefined>(
    v
      ? {
          context: {
            observationVariableDbId: v.observationVariableDbId,
            observationVariableName: v.observationVariableName,
          },
        }
      : undefined,
  );
  const retry = () => {
    const path = variablePath(data.observationVariableDbId);
    if (path) void goto(href(path), { replace: true });
  };
</script>

{#snippet fact(label: string, value: string | null | undefined, pre = false)}
  {#if value}
    <dt class="font-medium">{label}</dt>
    <dd class={pre ? 'whitespace-pre-line' : ''}>{value}</dd>
  {/if}
{/snippet}
{#snippet linkFact(label: string, value: { text: string; href: string | null } | null)}
  {#if value}
    <dt class="font-medium">{label}</dt>
    <dd><External {value} /></dd>
  {/if}
{/snippet}

<svelte:head><title>{title}</title></svelte:head>

<div class="flex flex-col gap-6">
  <Breadcrumb
    items={[
      { label: t('nav.section.explore') },
      { label: t('phenotyping.variables.title'), href: href('/variables') },
      { label: title },
    ]}
  />

  {#if data.failure}
    <h1 class="text-3xl font-bold tracking-tight">{t('phenotyping.variable.title')}</h1>
    <Alert kind="error">
      {data.failure.kind === 'busy'
        ? t('phenotyping.failure.busy', { seconds: data.failure.retryAfterSeconds })
        : t('phenotyping.failure.unavailable')}
    </Alert>
    <div>
      <button type="button" class="btn btn-sm" onclick={retry}>
        {t('phenotyping.failure.retry')}
      </button>
    </div>
  {:else if v}
    <header class="flex flex-col gap-1">
      <h1 class="text-3xl font-bold tracking-tight">{v.observationVariableName}</h1>
      <p class="text-muted">{v.dataType}</p>
    </header>

    <section aria-labelledby="variable-facts" class="flex flex-col gap-2">
      <h2 id="variable-facts" class="text-2xl font-semibold">{t('phenotyping.variable.facts')}</h2>
      <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {@render linkFact(t('phenotyping.variable.pui'), v.observationVariablePUI)}
        {@render fact(t('phenotyping.variable.synonyms'), v.synonyms.join(', '))}
        {@render fact(t('phenotyping.facet.crop'), v.commonCropName)}
        {@render fact(t('phenotyping.variable.growthStage'), v.growthStage)}
        {@render fact(t('phenotyping.variable.contextOfUse'), v.contextOfUse.join(', '))}
        {@render fact(t('phenotyping.variable.institution'), v.institution)}
        {@render fact(t('phenotyping.variable.scientist'), v.scientist)}
        {@render fact(t('phenotyping.variable.status'), v.status)}
        {@render linkFact(t('phenotyping.variable.documentation'), v.documentation)}
        {#if v.ontology}<Ontology ontology={v.ontology} />{/if}
      </dl>
    </section>

    <section aria-labelledby="variable-trait" class="flex flex-col gap-2">
      <h2 id="variable-trait" class="text-2xl font-semibold">{t('phenotyping.column.trait')}</h2>
      <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {@render fact(t('phenotyping.variable.name'), v.traitName)}
        {@render fact(t('phenotyping.facet.traitClass'), v.traitClass)}
        {@render fact(t('phenotyping.variable.description'), v.trait.description, true)}
        {@render fact(t('phenotyping.variable.entity'), v.trait.entity)}
        {@render fact(t('phenotyping.variable.attribute'), v.trait.attribute)}
        {@render fact(
          t('phenotyping.variable.abbreviations'),
          [v.trait.mainAbbreviation, ...v.trait.alternativeAbbreviations]
            .filter((p) => p)
            .join(', '),
        )}
        {@render linkFact(t('phenotyping.variable.pui'), v.trait.pui)}
        {#if v.trait.ontology}<Ontology ontology={v.trait.ontology} />{/if}
      </dl>
    </section>

    <section aria-labelledby="variable-method" class="flex flex-col gap-2">
      <h2 id="variable-method" class="text-2xl font-semibold">{t('phenotyping.column.method')}</h2>
      <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {@render fact(t('phenotyping.variable.name'), v.methodName)}
        {@render fact(t('phenotyping.variable.methodClass'), v.method.methodClass)}
        {@render fact(t('phenotyping.variable.description'), v.method.description, true)}
        {@render fact(t('phenotyping.variable.formula'), v.method.formula, true)}
        {@render fact(t('phenotyping.variable.reference'), v.method.bibliographicalReference, true)}
        {@render linkFact(t('phenotyping.variable.pui'), v.method.pui)}
        {#if v.method.ontology}<Ontology ontology={v.method.ontology} />{/if}
      </dl>
    </section>

    <section aria-labelledby="variable-scale" class="flex flex-col gap-2">
      <h2 id="variable-scale" class="text-2xl font-semibold">{t('phenotyping.column.scale')}</h2>
      <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {@render fact(t('phenotyping.variable.name'), v.scaleName)}
        {@render fact(t('phenotyping.column.dataType'), v.dataType)}
        {@render fact(t('phenotyping.variable.units'), v.units)}
        {@render fact(
          t('phenotyping.variable.decimalPlaces'),
          v.decimalPlaces === null ? null : String(v.decimalPlaces),
        )}
        {@render fact(t('phenotyping.variable.range'), range)}
        {@render linkFact(t('phenotyping.variable.pui'), v.scale.pui)}
        {#if v.scale.ontology}<Ontology ontology={v.scale.ontology} />{/if}
      </dl>
      {#if v.categories.length > 0}
        <div class="overflow-x-auto">
          <table class="table w-auto">
            <caption class="text-left font-medium">{t('phenotyping.variable.categories')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('phenotyping.variable.value')}</th>
                <th scope="col">{t('phenotyping.variable.label')}</th>
              </tr>
            </thead>
            <tbody>
              {#each v.categories as category, index (index)}
                <tr>
                  <td>{category.value}</td>
                  <td>{category.label ?? ''}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>

    {#each v.sections as section (section.id)}
      <section
        aria-labelledby={`section-${section.id}`}
        class="flex flex-col gap-2"
        data-section={section.id}
      >
        <h2 id={`section-${section.id}`} class="text-2xl font-semibold">{t(section.label)}</h2>
        <Widget name={section.component} props={context} />
      </section>
    {/each}
  {/if}
</div>
