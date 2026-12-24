<script lang="ts">
  // Explore › Studies › one study (DivPortal ADR-0005, section 4): what the BrAPI server says about it, where and when
  // it ran, who to contact, and the sections of the registry `study.section` (brapi.core's own: the variables observed
  // and the units per level; later modules add theirs). Every text from the server is shown escaped, and only http(s)
  // addresses become links.
  import type { UiSectionProps } from '@divportal/contracts';
  import { Alert, Breadcrumb, getShell } from '@divportal/ui-kit';
  import { filteredPath } from '@divportal/contracts/facet-values';
  import Name from './Name.svelte';
  import type { StudyContext } from './study-context.ts';
  import type { StudyData } from './study-loader.ts';

  let { data }: { data: StudyData } = $props();
  const { t, href, goto, Widget } = getShell();

  const study = $derived(data.study);
  const title = $derived(study?.studyName ?? data.studyDbId);
  const context = $derived<UiSectionProps<StudyContext> | undefined>(
    study
      ? {
          context: {
            studyDbId: study.studyDbId,
            studyName: study.studyName,
            trialDbId: study.trial?.trialDbId ?? null,
            locationDbId: study.location?.locationDbId ?? null,
          },
        }
      : undefined,
  );
  const dates = $derived(
    study ? [study.startDate, study.endDate].filter((date) => date !== null).join(' – ') : '',
  );
  const retry = () =>
    void goto(href(`/studies/${encodeURIComponent(data.studyDbId)}`), { replace: true });
</script>

<svelte:head><title>{title}</title></svelte:head>

<div class="flex flex-col gap-6">
  <Breadcrumb
    items={[
      { label: t('nav.section.explore') },
      { label: t('explore.studies.title'), href: href('/studies') },
      { label: title },
    ]}
  />

  {#if data.failure}
    <h1 class="text-3xl font-bold tracking-tight">{t('explore.study.title')}</h1>
    <Alert kind="error">
      {data.failure.kind === 'busy'
        ? t('explore.failure.busy', { seconds: data.failure.retryAfterSeconds })
        : t('explore.failure.unavailable')}
    </Alert>
    <div>
      <button type="button" class="btn btn-sm" onclick={retry}>{t('explore.failure.retry')}</button>
    </div>
  {:else if study}
    <header class="flex flex-col gap-2">
      <h1 class="text-3xl font-bold tracking-tight">
        <Name name={study.studyName} id={study.studyDbId} />
      </h1>
      <p class="flex flex-wrap gap-2">
        {#if study.studyType}<span class="badge badge-outline">{study.studyType}</span>{/if}
        {#if study.studyCode}<span class="badge badge-ghost">{study.studyCode}</span>{/if}
        {#if study.active === true}<span class="badge badge-success">
            {t('explore.study.active')}
          </span>{/if}
      </p>
      {#if study.studyDescription}<p class="whitespace-pre-line">{study.studyDescription}</p>{/if}
    </header>

    <section aria-labelledby="study-facts" class="flex flex-col gap-2">
      <h2 id="study-facts" class="text-2xl font-semibold">{t('explore.study.facts')}</h2>
      <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
        {#if study.program}
          <dt class="font-medium">{t('explore.column.program')}</dt>
          <dd>
            <a
              class="link"
              href={href(filteredPath('/studies', 'program', study.program.programDbId))}
            >
              <Name name={study.program.programName} id={study.program.programDbId} />
            </a>
          </dd>
        {/if}
        {#if study.trial}
          <dt class="font-medium">{t('explore.column.trial')}</dt>
          <dd>
            <a class="link" href={href(filteredPath('/studies', 'trial', study.trial.trialDbId))}>
              <Name name={study.trial.trialName} id={study.trial.trialDbId} />
            </a>
          </dd>
        {/if}
        {#if study.location}
          <dt class="font-medium">{t('explore.column.location')}</dt>
          <dd>
            <a
              class="link"
              href={href(filteredPath('/studies', 'location', study.location.locationDbId))}
            >
              <Name name={study.location.locationName} id={study.location.locationDbId} />
            </a>
            {#if study.location.countryName || study.location.instituteName}
              <span class="opacity-80">
                ({[study.location.instituteName, study.location.countryName]
                  .filter((part) => part)
                  .join(', ')})
              </span>
            {/if}
            {#if study.location.coordinates}
              <span class="block text-sm opacity-80">
                {t('explore.study.coordinates', {
                  latitude: study.location.coordinates.latitude.toFixed(4),
                  longitude: study.location.coordinates.longitude.toFixed(4),
                })}
              </span>
            {/if}
          </dd>
        {/if}
        {#if dates}
          <dt class="font-medium">{t('explore.study.dates')}</dt>
          <dd>{dates}</dd>
        {/if}
        {#if study.seasons.length > 0}
          <dt class="font-medium">{t('explore.column.seasons')}</dt>
          <dd>{study.seasons.map((season) => season.label).join(', ')}</dd>
        {/if}
        {#if study.commonCropName}
          <dt class="font-medium">{t('explore.column.crop')}</dt>
          <dd>{study.commonCropName}</dd>
        {/if}
        {#if study.studyPUI}
          <dt class="font-medium">{t('explore.study.pui')}</dt>
          <dd class="break-all">{study.studyPUI}</dd>
        {/if}
        {#if study.experimentalDesign}
          <dt class="font-medium">{t('explore.study.design')}</dt>
          <dd class="whitespace-pre-line">{study.experimentalDesign}</dd>
        {/if}
        {#if study.growthFacility}
          <dt class="font-medium">{t('explore.study.facility')}</dt>
          <dd class="whitespace-pre-line">{study.growthFacility}</dd>
        {/if}
        {#if study.culturalPractices}
          <dt class="font-medium">{t('explore.study.practices')}</dt>
          <dd class="whitespace-pre-line">{study.culturalPractices}</dd>
        {/if}
        {#if study.observationUnitsDescription}
          <dt class="font-medium">{t('explore.study.unitsDescription')}</dt>
          <dd class="whitespace-pre-line">{study.observationUnitsDescription}</dd>
        {/if}
        {#if study.observationLevels.length > 0}
          <dt class="font-medium">{t('explore.study.levels')}</dt>
          <dd>{study.observationLevels.join(' › ')}</dd>
        {/if}
        {#if study.license}
          <dt class="font-medium">{t('explore.study.license')}</dt>
          <dd>{study.license}</dd>
        {/if}
        {#if study.documentationURL}
          <dt class="font-medium">{t('explore.study.documentation')}</dt>
          <dd>
            <a
              class="link break-all"
              href={study.documentationURL}
              rel="noopener noreferrer nofollow"
              target="_blank"
            >
              {study.documentationURL}<span class="sr-only"> {t('explore.external')}</span> ↗
            </a>
          </dd>
        {/if}
      </dl>
    </section>

    {#if study.contacts.length > 0}
      <section aria-labelledby="study-contacts" class="flex flex-col gap-2">
        <h2 id="study-contacts" class="text-2xl font-semibold">{t('explore.study.contacts')}</h2>
        <ul class="flex flex-col gap-2">
          {#each study.contacts as contact, index (index)}
            <li>
              <span class="font-medium">{contact.name ?? t('explore.study.unnamed')}</span>
              {#if contact.type}<span class="opacity-80"> · {contact.type}</span>{/if}
              {#if contact.instituteName}<span class="block text-sm">
                  {contact.instituteName}
                </span>{/if}
              <span class="flex flex-wrap gap-3 text-sm">
                {#if contact.emailLink}
                  <a class="link" href={contact.emailLink}>{contact.email}</a>
                {:else if contact.email}{contact.email}{/if}
                {#if contact.orcidLink}
                  <a
                    class="link"
                    href={contact.orcidLink}
                    rel="noopener noreferrer nofollow"
                    target="_blank"
                  >
                    ORCID {contact.orcid}<span class="sr-only"> {t('explore.external')}</span> ↗
                  </a>
                {:else if contact.orcid}ORCID {contact.orcid}{/if}
              </span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#each study.sections as section (section.id)}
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
