import { defineConfig, devices } from '@playwright/test';
import { HARNESS_PORT } from './e2e/support/harness.ts';
import {
  BRAPI_SPEC,
  FRESH_SPEC,
  GATING_SPEC,
  LARGE_SPEC,
  SWAP_SPEC,
  SMOKE_SPECS,
  SPECS,
} from './e2e/support/stack.ts';

// The smoke test runs only when its stack is asked for (`pnpm test:smoke`: `E2E_STACKS=smoke`).
const smoke = process.env.E2E_STACKS?.split(',').includes('smoke') ?? false;

// One project per base path: every spec runs under `/`; under `/a/b` only the tests tagged `@base-path`, whose
// behaviour depends on it (links, assets, redirects, cookies, mail links, the reference page).
// `globalSetup` starts a PostgreSQL container and, for each project, the API and the web server.
// `basePath` is an option of the fixtures in e2e/support/fixtures.ts.
export default defineConfig<{ basePath: string }>({
  testDir: 'e2e',
  testMatch: '**/*.spec.ts',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  globalSetup: './e2e/global-setup.ts',
  // The JUnit file is kept as an artifact of the CI run; tests tagged `[ASVS-x.y.z]` name the requirement they prove.
  reporter: process.env.CI
    ? [
        ['list'],
        ['html', { open: 'never' }],
        [
          'junit',
          {
            outputFile:
              process.env.PLAYWRIGHT_JUNIT_OUTPUT_FILE ?? '../../reports/playwright-junit.xml',
          },
        ],
      ]
    : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    ...SPECS.filter((spec) => !spec.smoke || smoke).map((spec) => ({
      name: spec.name,
      // A fresh install has no administrator, so only the bootstrap spec runs on it, and that spec runs nowhere else.
      // The gating stack carries fixture modules, so only the gating spec runs on it, and that spec nowhere else; the
      // same for the BrAPI stack and its spec.
      ...(spec.smoke
        ? { testMatch: `**/${SMOKE_SPECS}` }
        : spec.testMatch
          ? { testMatch: `**/${spec.testMatch}` }
          : spec.admin === false
            ? { testMatch: `**/${FRESH_SPEC}` }
            : spec.gating
              ? { testMatch: `**/${GATING_SPEC}` }
              : spec.brapi
                ? { testMatch: `**/${BRAPI_SPEC}` }
                : {
                    testIgnore: [
                      `**/${FRESH_SPEC}`,
                      `**/${GATING_SPEC}`,
                      `**/${BRAPI_SPEC}`,
                      `**/${LARGE_SPEC}`,
                      `**/${SWAP_SPEC}`,
                      '**/components/**',
                      `**/${SMOKE_SPECS}`,
                    ],
                  }),
      ...(spec.basePath !== '/' ? { grep: /@base-path/ } : {}),
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${spec.webPort}`,
        basePath: spec.basePath,
      },
    })),
    // The shared components on their own page (e2e/components/harness): keyboard and axe, and the behaviour of
    // the ones with real logic; no stack.
    {
      name: 'components',
      testMatch: '**/components/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://127.0.0.1:${HARNESS_PORT}`,
        basePath: '/',
      },
    },
  ],
});
