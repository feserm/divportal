// The API of the E2E stacks of capability gating (DivPortal ADR-0003, section 8; ADR-0004, section 8). For the browser
// tests only: no image and no profile contains this file, so production never loads a module at runtime.
// `apps/web/e2e/support/stack.ts` starts it instead of `cli.ts start`.
//
// - `E2E_CAPABILITIES=static` (stack `gating`): the `full` profile without brapi.client and the modules that need it
//   (brapi.core, …), plus the fixture modules and a static capability source that offers `GET studies` and
//   `GET seasons`.
// - `E2E_CAPABILITIES=brapi` (stack `brapi`): the `full` profile plus `test.gating`, `test.study-section` (a
//   section of the study page), `test.germplasm-section` (a section of the germplasm page) and `test.variable-section` (a
//   section of the variable page); the capabilities come from brapi.client's `/serverinfo` of the brapi-mock that the
//   stack starts.
// - `E2E_PHENOTYPING_MEMO_MS` (stack `brapi-large`): brapi.phenotyping remembers a study's frame for no longer than this,
//   so that every timed read of the performance check parses from brapi.client's cache (DivPortal ADR-0009,
//   section 11).
import { createBrapiPhenotypingModule } from '@divportal/brapi-phenotyping/module';
import { createLogger, KernelStartupError, loadConfig } from '@divportal/kernel';
import { moduleIds, profileName, sources } from '../generated/profile.ts';
import { startServer } from '../runtime.ts';
import {
  gatingSources,
  germplasmSectionSource,
  studySectionSource,
  variableSectionSource,
} from './gating-fixture.ts';

const fixtures = gatingSources();
const brapi = process.env.E2E_CAPABILITIES === 'brapi';
const extra = brapi
  ? [
      ...fixtures.sources.filter((source) => source.manifest.id === 'test.gating'),
      studySectionSource,
      germplasmSectionSource,
      variableSectionSource,
    ]
  : fixtures.sources;
// Only one module may provide the capability source: the static one replaces brapi.client, and the modules that
// require brapi.client go with it.
const needsClient = (source: (typeof sources)[number]) =>
  source.manifest.id === 'brapi.client' ||
  Object.keys(
    (source.packageJson as { dependencies?: Record<string, string> }).dependencies ?? {},
  ).includes('@divportal/brapi-client');
const dropped = new Set(
  brapi ? [] : sources.filter(needsClient).map((source) => source.manifest.id),
);
const base = moduleIds.filter((id) => !dropped.has(id));
const memoMs = process.env.E2E_PHENOTYPING_MEMO_MS;
const profileSources = sources
  .filter((source) => !dropped.has(source.manifest.id))
  .map((source) =>
    memoMs !== undefined && source.manifest.id === 'brapi.phenotyping'
      ? { ...source, manifest: createBrapiPhenotypingModule({ memoMs: Number(memoMs) }) }
      : source,
  );
const config = loadConfig({ PROFILE: profileName, ...process.env });
const log = createLogger({ level: config.LOG_LEVEL });
const running = startServer({
  config,
  log,
  profile: {
    name: profileName,
    modules: [...base, ...extra.map((source) => source.manifest.id)] as never,
  },
  sources: [...profileSources, ...extra],
});

running.ready.catch((error: unknown) => {
  log.fatal({ err: error }, 'start-up failed');
  if (error instanceof KernelStartupError) console.error(error.message);
  process.exitCode = 1;
  void running.stop();
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => void running.stop());
}
