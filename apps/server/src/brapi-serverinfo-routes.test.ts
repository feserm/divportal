// The `/serverinfo` source of brapi.client feeds capability gating (DivPortal ADR-0004, section 8), through the whole
// pipeline over real Postgres, with brapi-mock as the server. The fixture `test.gating` requires `GET studies`.
import { startBrapiMock, type StartedMock } from '@divportal/brapi-mock';
import { TOKEN_SECRET } from '@divportal/brapi-client/public';
import { tablesContaining } from '@divportal/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { GATING_ROUTE, gatingModule } from './testing/gating-fixture.ts';
import { useIdentityApp } from './testing/identity-app.ts';

const TOKEN = 'serverinfo-test-token-5f1c0e9a';
const OPERATOR = [
  'core.settings.read',
  'core.settings.write',
  'core.settings.secret.write',
  'brapi.client.status.read',
  'brapi.client.check',
];

const harness = useIdentityApp();
let mock: StartedMock;
beforeAll(async () => {
  mock = await startBrapiMock({ fixtures: 'minimal', token: TOKEN });
});
afterEach(() => mock.reset());
afterAll(() => mock.close());

async function start() {
  const app = await harness.start({
    permissions: OPERATOR,
    brapiClient: { env: { BRAPI_PRIVATE_HOSTS: '127.0.0.1' } },
    extraModules: [
      {
        id: 'test.gating',
        manifest: gatingModule,
        requires: ['@divportal/core-ui-shell'],
      },
    ],
  });
  const operator = await app.signedIn('operator');
  const connect = async (baseUrl: string) => {
    const current = await app.call('GET', '/settings/brapi.client', operator);
    const version = (current.body as { version: number }).version;
    const saved = await app.call('PUT', '/settings/brapi.client', {
      ...operator,
      body: { version, values: { baseUrl } },
    });
    expect(saved.status).toBe(200);
  };
  const setToken = async () => {
    const saved = await app.call('PUT', `/secrets/${TOKEN_SECRET}`, {
      ...operator,
      body: { value: TOKEN },
    });
    expect(saved.status).toBe(200);
  };
  const check = () => app.call('POST', '/brapi/serverinfo/check', operator);
  const status = async () =>
    (await app.call('GET', '/brapi/status', operator)).body as {
      calls: unknown[] | null;
      tokenSet: boolean;
      lastError: { kind: string; status: number | null } | null;
    };
  const gated = async () => (await app.call('GET', GATING_ROUTE)).status;
  /** What the job does: one read of `/serverinfo`. */
  const job = () =>
    (
      app.kernel.services.get('brapi.client') as {
        serverinfo: { read: () => Promise<unknown> };
      }
    ).serverinfo.read();
  return { app, operator, connect, setToken, check, status, gated, job };
}

describe('the /serverinfo source', () => {
  it('feeds gating without a restart, keeps the last good answer, and fails closed on a new base URL', async () => {
    const { app, connect, setToken, check, status, gated, job } = await start();
    // No source has answered: closed.
    expect(await gated()).toBe(404);

    await connect(mock.url);
    await setToken();
    const checked = await check();
    expect(checked.status).toBe(200);
    expect((checked.body as { calls: unknown[] }).calls).toHaveLength(18);
    expect(await gated()).toBe(200);

    // The server drops `GET studies`: the job's next read hides the module.
    mock.switches.calls['GET studies'] = false;
    await job();
    expect(await gated()).toBe(404);
    mock.switches.calls['GET studies'] = true;
    await job();
    expect(await gated()).toBe(200);

    // The server fails: the last good answer stays, and the failure is shown without a body.
    mock.switches.refuse = { status: 500, count: 10 };
    await job();
    expect(await gated()).toBe(200);
    const failed = await status();
    expect(failed.lastError).toEqual({ kind: 'http', status: 500 });
    expect(failed.calls).toHaveLength(18);

    // A new base URL knows nothing yet: closed until its own /serverinfo is read.
    await connect(mock.url.replace('/brapi/v2', '/other/brapi/v2'));
    // The handler of `settings.changed` forgets the old rows and this process's snapshot, and queues a read.
    await app.kernel.dispatcher.dispatchOnce();
    expect(await gated()).toBe(404);
    expect((await status()).calls).toBeNull();
  });
});

describe('POST /brapi/serverinfo/check', () => {
  it('refuses a caller without brapi.client.check, and asks the server once within the cooldown', async () => {
    const { app, connect, setToken, check } = await start();
    await connect(mock.url);
    await setToken();

    const reader = await app.signedIn('reader', { roles: ['user'] });
    const denied = await app.call('POST', '/brapi/serverinfo/check', reader);
    expect(denied.status).toBe(403);
    expect((await app.call('GET', '/brapi/status', reader)).status).toBe(403);
    expect(mock.requests).toEqual([]);

    expect((await check()).status).toBe(200);
    expect((await check()).status).toBe(200);
    expect(mock.requests.filter((request) => request.path === 'serverinfo')).toHaveLength(1);
  });

  it('never puts the token in a response, a log line or a table', async () => {
    const { app, connect, setToken, check, status } = await start();
    await connect(mock.url);
    await setToken();
    const checked = await check();
    expect(checked.status).toBe(200);
    expect((await status()).tokenSet).toBe(true);
    // The mock saw it: it was sent where it belongs.
    expect(mock.requests.length).toBeGreaterThan(0);

    expect(JSON.stringify(checked.body)).not.toContain(TOKEN);
    expect(JSON.stringify(await status())).not.toContain(TOKEN);
    expect(app.logText()).not.toContain(TOKEN);
    expect(await tablesContaining(app.kernel.pool, TOKEN)).toEqual([]);
  });
});
