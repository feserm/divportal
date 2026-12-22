// What brapi.client refuses, and what it never lets out (CLAUDE.md, BrAPI and security rules; DivPortal ADR-0004,
// sections 2, 3 and 9). Every refusal happens before any traffic: the mock must not see the request.
import { Invalid } from '@divportal/contracts';
import { startBrapiMock } from '@divportal/brapi-mock';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { MOCK_TOKEN, useBrapiClient } from './test/harness.ts';

const harness = useBrapiClient();

const collect = async <T>(iterator: AsyncIterable<T>) => {
  const out: T[] = [];
  for await (const item of iterator) out.push(item);
  return out;
};

describe('who may call what', () => {
  it('refuses a call the module did not declare, without a request', async () => {
    const { reader, mock } = await harness.start();
    await expect(
      collect(reader.list({ service: 'programs', method: 'GET' })),
    ).rejects.toMatchObject({ kind: 'not-declared', call: 'GET programs' });
    expect(mock.requests).toEqual([]);
  });

  it('refuses a declared call the server does not offer, and before /serverinfo was read', async () => {
    const started = await harness.start();
    started.mock.switches.calls['GET locations'] = false;
    await started.offer(
      started.mock.fixtures.serverinfo.calls.filter((call) => call.service !== 'locations'),
    );
    await expect(
      collect(started.reader.list({ service: 'locations', method: 'GET' })),
    ).rejects.toMatchObject({ kind: 'not-offered' });
    // Before the source has answered, nothing is offered.
    const fresh = await harness.start({ token: '' });
    await fresh.configure();
    await fresh.setToken(MOCK_TOKEN);
    await expect(
      collect(fresh.reader.list({ service: 'studies', method: 'GET' })),
    ).rejects.toMatchObject({ kind: 'not-offered' });
    expect(started.mock.requests).toEqual([]);
  });

  it('refuses a write even when the module declared it and the server offers it', async () => {
    const started = await harness.start();
    await started.offer([
      ...started.mock.fixtures.serverinfo.calls,
      { service: 'observations', methods: ['GET', 'POST'] },
    ]);
    expect(await started.reader.may({ service: 'observations', method: 'POST' })).toBe(false);
    await expect(
      started.reader.get({ service: 'observations', method: 'POST' }),
    ).rejects.toMatchObject({ kind: 'write-refused' });
    expect(started.mock.requests).toEqual([]);
  });
});

describe('the base URL and the token', () => {
  it('answers 422 for a base URL that is not a BrAPI root, or not allowed by the deployment', async () => {
    const started = await harness.start({ token: '' });
    const refused = async (baseUrl: string) => {
      const error = await started.configure({ baseUrl }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Invalid);
      return JSON.stringify({
        detail: (error as Invalid).message,
        errors: (error as Invalid).errors,
      });
    };
    expect(await refused('not a url')).toContain('baseUrl');
    expect(await refused('https://brapi.example.org/api')).toContain('/brapi/v2');
    expect(await refused('https://user:pw@brapi.example.org/brapi/v2')).toContain('baseUrl');
    // Private and loopback addresses need BRAPI_PRIVATE_HOSTS; metadata addresses are refused even when listed.
    expect(await refused('https://10.1.2.3/brapi/v2')).toContain('BRAPI_PRIVATE_HOSTS');
    expect(await refused('http://169.254.169.254/brapi/v2')).toContain('BRAPI_PRIVATE_HOSTS');
    // The harness lists 127.0.0.1, so the mock's plain-http address is accepted.
    await started.configure();
  });

  it('refuses the connection itself when the deployment does not list the private host', async () => {
    const started = await harness.start({ module: { env: {} }, token: '' });
    // Saved before the deployment changed (the check on save would refuse it now): the transport checks again.
    await started.kernel.pool.query(
      `insert into settings_setting (module_id, value, version) values ('brapi.client', $1, 1)
       on conflict (module_id) do update set value = excluded.value`,
      [JSON.stringify({ baseUrl: started.mock.url })],
    );
    await started.setToken(MOCK_TOKEN);
    // An answer read before the change (reading it now would be refused too).
    await started.offer(started.mock.fixtures.serverinfo.calls);
    await new Promise((resolve) => setTimeout(resolve, 5_100)); // the settings cache
    await expect(
      collect(started.reader.list({ service: 'studies', method: 'GET' })),
    ).rejects.toMatchObject({ kind: 'address-refused' });
    expect(started.mock.requests).toEqual([]);
  }, 15_000);

  it('never puts the token in a log line, an error or a stored answer (its jobs take no data)', async () => {
    const started = await harness.start();
    await collect(started.reader.list({ service: 'studies', method: 'GET' }));
    started.mock.switches.refuse = { status: 500, count: 1 };
    const error = await collect(started.reader.list({ service: 'germplasm', method: 'GET' })).catch(
      (e: unknown) => e as Error,
    );
    expect(error).toMatchObject({ kind: 'http', status: 500 });
    expect(`${String(error)} ${JSON.stringify(error)} ${(error as Error).stack}`).not.toContain(
      MOCK_TOKEN,
    );
    const dump = await started.kernel.db.execute<{ text: string }>(sql`
      select coalesce(string_agg(t::text, ' '), '') as text from (
        select row_to_json(c)::text as t from brapi_client_cache c
        union all select row_to_json(b)::text from brapi_client_budget b
      ) rows`);
    const stored = (dump.rows[0]?.text ?? '') + started.logs.join('');
    expect(stored.length).toBeGreaterThan(0);
    expect(stored).not.toContain(MOCK_TOKEN);
    expect(started.mock.requests.every((request) => request.bearer)).toBe(true);
  });

  it('empties the cache when the token changes, and the next request carries the new token', async () => {
    const started = await harness.start();
    await collect(started.reader.list({ service: 'studies', method: 'GET' }));
    await collect(started.reader.list({ service: 'studies', method: 'GET' }));
    expect(started.mock.requests).toHaveLength(1); // the second came from the cache
    await started.setToken('another-token');
    await started.deliver();
    const { rows } = await started.kernel.pool.query<{ n: number }>(
      'select count(*)::int as n from brapi_client_cache',
    );
    expect(rows[0]!.n).toBe(0);
    // The mock only knows the old token: the new one is sent, so the server refuses it.
    await expect(
      collect(started.reader.list({ service: 'studies', method: 'GET' })),
    ).rejects.toMatchObject({ kind: 'http', status: 401 });
  });

  it('reads a public server without a token, and sends no Authorization header (ADR-0005, section 11)', async () => {
    const open = await startBrapiMock({ fixtures: 'minimal', token: undefined });
    try {
      const started = await harness.start({ token: '' });
      await started.configure({ baseUrl: open.url });
      await started.brapi.serverinfo.read();
      const studies = await collect(started.reader.list({ service: 'studies', method: 'GET' }));
      expect(studies.length).toBeGreaterThan(0);
      expect(open.requests.length).toBeGreaterThan(0);
      expect(open.requests.every((request) => !request.bearer)).toBe(true);
    } finally {
      await open.close();
    }
  });
});

describe('redirects', () => {
  it('refuses a 3xx as redirect and never follows it, so the token cannot go elsewhere', async () => {
    const started = await harness.start();
    started.mock.switches.refuse = {
      status: 302,
      location: `${started.mock.url}/programs`,
      count: 1,
    };
    await expect(
      collect(started.reader.list({ service: 'studies', method: 'GET' })),
    ).rejects.toMatchObject({ kind: 'redirect', call: 'GET studies' });
    expect(started.mock.requests.map((request) => request.path)).toEqual(['studies']);
  });
});
