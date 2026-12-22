// The API of the E2E stacks of capability gating (DivPortal ADR-0003, section 8; ADR-0004, section 8). For the browser
// tests only: no image and no profile contains this file, so production never loads a module at runtime.
// `apps/web/e2e/support/stack.ts` starts it instead of `cli.ts start`.
//
// - `E2E_CAPABILITIES=static` (stack `gating`): the `full` profile without brapi.client, plus the fixture modules and
//   a static capability source that offers `GET studies` and `GET seasons`.
// - `E2E_CAPABILITIES=brapi` (stack `brapi`): the `full` profile plus `test.gating`; the capabilities come from
//   brapi.client's `/serverinfo` of the brapi-mock that the stack starts.
import { createLogger, KernelStartupError, loadConfig } from '@divportal/kernel';
import { moduleIds, profileName, sources } from '../generated/profile.ts';
import { startServer } from '../runtime.ts';
import { gatingSources } from './gating-fixture.ts';

const fixtures = gatingSources();
const brapi = process.env.E2E_CAPABILITIES === 'brapi';
const extra = brapi
  ? fixtures.sources.filter((source) => source.manifest.id === 'test.gating')
  : fixtures.sources;
// Only one module may provide the capability source: the static one replaces brapi.client.
const base = brapi ? moduleIds : moduleIds.filter((id) => id !== 'brapi.client');
const config = loadConfig({ PROFILE: profileName, ...process.env });
const log = createLogger({ level: config.LOG_LEVEL });
const running = startServer({
  config,
  log,
  profile: {
    name: profileName,
    modules: [...base, ...extra.map((source) => source.manifest.id)] as never,
  },
  sources: [
    ...sources.filter((source) => brapi || source.manifest.id !== 'brapi.client'),
    ...extra,
  ],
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
