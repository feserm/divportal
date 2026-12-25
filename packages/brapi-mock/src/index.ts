// brapi-mock: a small BrAPI 2.1 server for tests, E2E and development (DivPortal ADR-0004, section 11).
//
//     const mock = await startBrapiMock({ fixtures: 'minimal', token: 'test-token' });
//     mock.url;                                // http://127.0.0.1:<port>/brapi/v2
//     mock.switches.calls['GET studies'] = false;  // gone from /serverinfo, and 404
//     mock.requests;                           // what it was asked, without tokens
//     await mock.close();
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { BASE_PATH, createMockApp, defaultSwitches, type MockState } from './app.ts';
import { loadFixtureSet, type FixtureSet } from './fixtures.ts';

export {
  BASE_PATH,
  createMockApp,
  defaultSwitches,
  type MockState,
  type RecordedRequest,
  type Switches,
} from './app.ts';
export {
  FIXTURES_DIR,
  fixtureSetNames,
  loadFixtureSet,
  type FixtureSet,
  type ServerCall,
} from './fixtures.ts';
export { generateLargeTrial, LARGE_TRIAL, type LargeTrialOptions } from './generate.ts';

export interface StartedMock extends MockState {
  /** The base URL of the mock's BrAPI root, without a trailing slash. */
  url: string;
  port: number;
  fixtures: FixtureSet;
  /** Puts every switch back and forgets the recorded requests. */
  reset(): void;
  close(): Promise<void>;
}

export async function startBrapiMock(options: {
  fixtures: string | FixtureSet;
  /** The bearer token it accepts; `undefined`: a public server that needs none. */
  token: string | undefined;
  port?: number;
  host?: string;
  /**
   * Also serve `/__mock/switches` (GET, PUT), `/__mock/requests` (GET) and `/__mock/reset` (POST), for a test that runs
   * the mock in another process (E2E). Only on a loopback host.
   */
  control?: boolean;
}): Promise<StartedMock> {
  const fixtures =
    typeof options.fixtures === 'string' ? loadFixtureSet(options.fixtures) : options.fixtures;
  const state: MockState = {
    switches: defaultSwitches(),
    requests: [],
    inFlight: { now: 0, max: 0 },
  };
  const host = options.host ?? '127.0.0.1';
  const app = new Hono();
  if (options.control) {
    if (!['127.0.0.1', '::1', 'localhost'].includes(host))
      throw new Error('brapi-mock: the control routes are only served on a loopback host');
    app.get('/__mock/switches', (c) => c.json(state.switches));
    app.put('/__mock/switches', async (c) => {
      const body = (await c.req.json().catch(() => ({}))) as Partial<MockState['switches']>;
      state.switches = { ...defaultSwitches(), ...body };
      return c.json(state.switches);
    });
    app.get('/__mock/requests', (c) => c.json(state.requests));
    app.post('/__mock/reset', (c) => {
      state.switches = defaultSwitches();
      state.requests = [];
      state.inFlight = { now: 0, max: 0 };
      return c.body(null, 204);
    });
  }
  app.route('/', createMockApp(fixtures, { token: options.token, state }));
  const server = await new Promise<ReturnType<typeof serve>>((resolve) => {
    const started = serve({ fetch: app.fetch, port: options.port ?? 0, hostname: host }, () =>
      resolve(started),
    );
  });
  const port = (server.address() as AddressInfo).port;
  const mock: StartedMock = {
    get switches() {
      return state.switches;
    },
    set switches(value) {
      state.switches = value;
    },
    get requests() {
      return state.requests;
    },
    set requests(value) {
      state.requests = value;
    },
    get inFlight() {
      return state.inFlight;
    },
    set inFlight(value) {
      state.inFlight = value;
    },
    url: `http://${host}:${port}${BASE_PATH}`,
    port,
    fixtures,
    reset() {
      state.switches = defaultSwitches();
      state.requests = [];
      state.inFlight = { now: 0, max: 0 };
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
  return mock;
}
