// The API of the E2E stack `gating` (DivPortal ADR-0003, section 8): the `full` profile plus the fixture
// modules of capability gating and a static capability source that offers `GET studies` and `GET seasons`.
// For the browser tests only: no image and no profile contains this file, so production never loads a
// module at runtime. `apps/web/e2e/support/stack.ts` starts it instead of `cli.ts start`.
import { createLogger, KernelStartupError, loadConfig } from '@divportal/kernel';
import { moduleIds, profileName, sources } from '../generated/profile.ts';
import { startServer } from '../runtime.ts';
import { gatingSources } from './gating-fixture.ts';

const fixtures = gatingSources();
const config = loadConfig({ PROFILE: profileName, ...process.env });
const log = createLogger({ level: config.LOG_LEVEL });
const running = startServer({
  config,
  log,
  profile: {
    name: profileName,
    modules: [...moduleIds, ...fixtures.sources.map((source) => source.manifest.id)] as never,
  },
  sources: [...sources, ...fixtures.sources],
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
