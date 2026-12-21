// Contract tests of the client against brapi-mock, for every fixture set in the repository: the hand-made `minimal`
// set and the recordings of real servers (`mira-0.6.0`). For each call the set's /serverinfo lists, the client must
// read back exactly what the fixtures hold, through paging, the search POST (synchronous and with a 202) and the
// calls below an entity (CLAUDE.md, testing rules; DivPortal ADR-0004, section 11).
import type { BrapiCall } from '@divportal/contracts/brapi';
import { fixtureSetNames, loadFixtureSet } from '@divportal/brapi-mock';
import { describe, expect, it } from 'vitest';
import { useBrapiClient } from './test/harness.ts';

const SETTINGS = { pageSize: 1000, rate: { perMinute: 6000, burst: 100 } };

/** A page size that reads a list of `count` objects over about four pages (at least 3 per page). */
const pageSizeFor = (count: number) => ({ pageSize: Math.max(3, Math.ceil(count / 4)) });

const collect = async <T>(iterator: AsyncIterable<T>) => {
  const out: T[] = [];
  for await (const item of iterator) out.push(item);
  return out;
};

for (const name of fixtureSetNames()) {
  const fixtures = loadFixtureSet(name);
  const calls: BrapiCall[] = fixtures.serverinfo.calls.flatMap((call) =>
    call.methods.map((method) => ({
      service: call.service.replace(/^\/+|\/+$/g, ''),
      method: method.toUpperCase() as BrapiCall['method'],
    })),
  );

  describe(`the client against brapi-mock (${name})`, () => {
    const harness = useBrapiClient({ fixtures: name });

    async function start() {
      const started = await harness.start();
      // Each read uses a page size that spreads its list over several pages; the rate limit is the limiter test's
      // business, not this one's.
      await started.configure(SETTINGS);
      const client = started.brapi.viewFor({ id: 'test.contract', brapi: { requires: calls } });
      return { started, client };
    }

    const lists = calls.filter((c) => c.method === 'GET' && !c.service.includes('/'));
    const singles = calls.filter(
      (c) => c.method === 'GET' && /^[a-z]+\/\{[^}]+\}$/.test(c.service),
    );
    const below = calls.filter(
      (c) => c.method === 'GET' && /^[a-z]+\/\{[^}]+\}\/[a-z]+$/.test(c.service),
    );
    const searches = calls.filter((c) => c.method === 'POST' && c.service.startsWith('search/'));

    it.each(lists.filter((c) => c.service !== 'serverinfo').map((c) => [c.service]))(
      'GET %s reads every object over its pages',
      async (service) => {
        const { client } = await start();
        const options = pageSizeFor((fixtures.entities[service] ?? []).length);
        const read = await collect(client.list({ service, method: 'GET' }, options));
        expect(read).toEqual(fixtures.entities[service] ?? []);
      },
    );

    it.each(singles.map((c) => [c.service]))('GET %s reads one object', async (service) => {
      const { client } = await start();
      const [entity, parameter] = [service.split('/')[0]!, service.match(/\{(.+)\}/)![1]!];
      const first = (fixtures.entities[entity] ?? [])[0] as Record<string, string> | undefined;
      if (!first) return;
      const { result } = await client.get(
        { service, method: 'GET' },
        { path: { [parameter]: first[parameter]! } },
      );
      expect(result).toEqual(first);
    });

    it.each(below.map((c) => [c.service]))('GET %s reads the object below', async (service) => {
      const { client } = await start();
      const parameter = service.match(/\{(.+)\}/)![1]!;
      const key = service
        .split('/')
        .filter((s) => !s.startsWith('{'))
        .join('__');
      const [id, expected] = Object.entries(fixtures.details[key] ?? {})[0] ?? [];
      if (id === undefined) return;
      const { result } = await client.get(
        { service, method: 'GET' },
        { path: { [parameter]: id } },
      );
      expect(result).toEqual(expected);
    });

    it.each(searches.map((c) => [c.service.slice('search/'.length)]))(
      'POST search/%s reads every match, answered at once and after a 202',
      async (entity) => {
        const { started, client } = await start();
        const expected = fixtures.entities[entity] ?? [];
        const options = pageSizeFor(expected.length);
        expect(await collect(client.search(entity, {}, options))).toEqual(expected);
        started.mock.switches.searchAsync = true;
        await started.configure({ ...SETTINGS, cacheTtlSeconds: { default: 0 } });
        expect(await collect(client.search(entity, {}, options))).toEqual(expected);
        expect(started.mock.requests.some((r) => r.path.startsWith(`search/${entity}/`))).toBe(
          true,
        );
      },
    );

    it('sends the bearer token on every request, and only GET or a search POST', async () => {
      const { started, client } = await start();
      for (const call of lists.filter((c) => c.service !== 'serverinfo'))
        await collect(
          client.list(call, pageSizeFor((fixtures.entities[call.service] ?? []).length)),
        );
      expect(started.mock.requests.length).toBeGreaterThan(0);
      for (const request of started.mock.requests) {
        expect(request.bearer).toBe(true);
        expect(request.method === 'GET' || request.path.startsWith('search/')).toBe(true);
      }
    });
  });
}
