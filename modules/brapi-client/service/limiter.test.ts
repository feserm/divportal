// The acceptance criterion of M2: the limiter keeps to the configured concurrency and honours `Retry-After`, in every
// process that shares the token (DivPortal ADR-0004, section 6). Two kernels over one database stand for the web
// process and `divportal worker`.
import type { BrapiCall } from '@divportal/contracts/brapi';
import { describe, expect, it } from 'vitest';
import { useBrapiClient } from '../test/harness.ts';

const harness = useBrapiClient();
const STUDIES: BrapiCall = { service: 'studies', method: 'GET' };

describe('the limiter', () => {
  it('keeps to the configured concurrency of a process', async () => {
    const started = await harness.start();
    await started.configure({ concurrency: 2, rate: { perMinute: 6000, burst: 100 } });
    started.mock.switches.delayMs = 150;
    // Six different requests (different pages), so neither the cache nor the single flight joins them.
    await Promise.all(
      Array.from({ length: 6 }, (_, page) =>
        started.brapi.requests.request(STUDIES, { query: { page, pageSize: 1 }, noCache: true }),
      ),
    );
    expect(started.mock.requests).toHaveLength(6);
    expect(started.mock.inFlight.max).toBe(2);
  });

  it('honours Retry-After in every process: nothing reaches the server before the wait is over', async () => {
    const web = await harness.start();
    await web.configure({ rate: { perMinute: 6000, burst: 100 } });
    const worker = await harness.start({ databaseUrl: web.kernel.config.DATABASE_URL, token: '' });
    await worker.offerMock();
    const mock = web.mock;
    mock.switches.refuse = { status: 429, retryAfterSeconds: 2, count: 1 };

    const first = web.brapi.requests.request(STUDIES, { query: { page: 0 }, noCache: true });
    // Once the 429 has come back, the other process asks too.
    while (mock.requests.length < 1) await new Promise((resolve) => setTimeout(resolve, 10));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const refusedAt = mock.requests[0]!.at;
    const second = worker.reader.get({ service: 'studies', method: 'GET' }, { query: { page: 1 } });

    await Promise.all([first, second]);
    const later = mock.requests.slice(1);
    expect(later).toHaveLength(2);
    for (const request of later) expect(request.at - refusedAt).toBeGreaterThanOrEqual(1900);
  });

  it('gives up with "busy" when the server asks for a longer wait than a page may take', async () => {
    const started = await harness.start();
    await started.configure({ maxWaitSeconds: 1 });
    started.mock.switches.refuse = { status: 503, retryAfterSeconds: 30, count: 1 };
    await expect(started.brapi.requests.request(STUDIES, { noCache: true })).rejects.toMatchObject({
      kind: 'busy',
      status: 503,
      retryAfterSeconds: 30,
    });
    expect(started.mock.requests).toHaveLength(1);
  });
});
