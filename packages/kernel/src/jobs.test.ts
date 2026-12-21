import { sql } from 'drizzle-orm';
import pg from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { useKernels } from '../test/helpers.ts';
import { KernelStartupError } from './errors.ts';
import { JobError } from './jobs.ts';
import type { Kernel } from './kernel.ts';
import { defineModule, type JobDef } from './manifest.ts';
import { listJobRuns } from './queries.ts';

const kernels = useKernels();
const quick = { jobs: { pollingIntervalSeconds: 0.5, cronIntervalSeconds: 1 } };

interface A {
  notes(): Promise<{ id: string; thingId: string; body: string }[]>;
  ping(message: string): Promise<string>;
}
const a = (kernel: Kernel) => kernel.services.get('fixture.a') as A;

/** One inline module `worker` with the given jobs. */
function jobModule(jobs: Partial<JobDef>[], id = 'worker') {
  return defineModule<{ enqueue(name: string, data?: unknown): Promise<string> }>({
    id,
    version: '1.0.0',
    jobs: jobs.map((job) => ({
      retry: { limit: 0, delaySeconds: 0 },
      timeoutSeconds: 30,
      handler: () => Promise.resolve(),
      ...job,
      name: `${id}.${job.name}`,
    })),
    services: (ctx) => ({ enqueue: (name, data) => ctx.jobs.enqueue(`${id}.${name}`, data) }),
  });
}
const enqueue =
  (kernel: Kernel, id = 'worker') =>
  (name: string, data?: unknown): Promise<string> =>
    (kernel.services.get(id) as { enqueue(name: string, data?: unknown): Promise<string> }).enqueue(
      name,
      data,
    );

describe('scheduled jobs', () => {
  it('runs on its cron schedule and leaves a history entry', async () => {
    const kernel = await kernels.fixture('ab', quick);
    await kernel.start();
    await kernel.startWorkers();

    await vi.waitFor(
      async () => {
        const runs = await listJobRuns(kernel.db, { jobName: 'fixture.a.tick' });
        expect(runs.map((run) => `${run.status} ${run.error ?? ''}`)).toContain('succeeded ');
      },
      { timeout: 20_000, interval: 250 },
    );

    const [run] = await listJobRuns(kernel.db, { jobName: 'fixture.a.tick', status: 'succeeded' });
    expect(run).toMatchObject({
      module: 'fixture.a',
      attempt: 1,
      status: 'succeeded',
      error: null,
    });
    expect(run!.startedAt).toBeInstanceOf(Date);
    expect(run!.finishedAt!.getTime()).toBeGreaterThanOrEqual(run!.startedAt.getTime());
    expect(run!.durationMs).toBeGreaterThanOrEqual(0);
    expect((await a(kernel).notes()).some((note) => note.body === 'tick')).toBe(true);
  }, 30_000);

  it('rejects a schedule that is not a cron expression, naming the job', async () => {
    const kernel = await kernels.inline([
      jobModule([{ name: 'bad', schedule: 'every now and then' }]),
    ]);
    await kernel.start();
    const error = await kernel.startWorkers().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(KernelStartupError);
    expect((error as Error).message).toContain('Cannot schedule job "worker.bad"');
  });
});

describe('a module that is not on (DivPortal ADR-0003)', () => {
  it('records its job as skipped and does not call the handler', async () => {
    let called = false;
    const manifest = {
      ...jobModule([
        {
          name: 'sync',
          handler: () => {
            called = true;
            return Promise.resolve();
          },
        },
      ]),
      // No capability source in this profile: a module that requires a call is unavailable (fail closed).
      brapi: { requires: [{ service: 'studies', method: 'GET' as const }] },
    };
    const kernel = await kernels.inline([manifest], {}, quick);
    await kernel.start();
    await kernel.startWorkers();
    await enqueue(kernel)('sync');

    await vi.waitFor(
      async () => {
        const [run] = await listJobRuns(kernel.db, { jobName: 'worker.sync' });
        expect(run).toMatchObject({ status: 'succeeded', result: { skipped: 'unavailable' } });
      },
      { timeout: 20_000, interval: 250 },
    );
    expect(called).toBe(false);
  }, 30_000);
});

describe('ctx.jobs.enqueue', () => {
  it('runs a job with validated data and records the run', async () => {
    const kernel = await kernels.fixture('ab', quick);
    await kernel.start();
    await kernel.startWorkers();

    const jobId = await a(kernel).ping('hello from a test');

    await vi.waitFor(
      async () =>
        expect((await a(kernel).notes()).map((n) => n.body)).toContain('hello from a test'),
      {
        timeout: 15_000,
        interval: 250,
      },
    );
    await vi.waitFor(async () => {
      const [run] = await listJobRuns(kernel.db, { jobName: 'fixture.a.ping' });
      expect(run).toMatchObject({ jobId, status: 'succeeded', attempt: 1 });
    });
  }, 30_000);

  const invalid: [string, string, unknown, RegExp][] = [
    [
      'data that does not match the schema',
      'ping',
      { message: '' },
      /data for job "worker\.ping" is invalid \(message: /,
    ],
    ['an unknown job', 'nothing', undefined, /unknown job "worker\.nothing"/],
  ];

  it.each(invalid)('rejects %s', async (_name, job, data, expected) => {
    const kernel = await kernels.inline([
      jobModule([
        { name: 'ping', data: z.strictObject({ message: z.string().min(1) }) },
        { name: 'plain' },
      ]),
    ]);
    await kernel.start();
    const error = await enqueue(kernel)(job, data).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(JobError);
    expect((error as Error).message).toMatch(expected);
    // Nothing was queued.
    const queued = await kernel.db
      .execute<{ n: string }>(sql`select count(*) as n from pgboss.job`)
      .catch(() => ({ rows: [{ n: '0' }] }));
    expect(Number(queued.rows[0]!.n)).toBe(0);
  });

  it('only accepts jobs of the module itself and of its dependencies', async () => {
    let enqueueOther: (name: string) => Promise<string> = () => Promise.resolve('');
    const kernel = await kernels.inline([
      jobModule([{ name: 'secret' }], 'owner'),
      defineModule({
        id: 'nosy',
        version: '1.0.0',
        services: (ctx) => {
          enqueueOther = (name) => ctx.jobs.enqueue(name);
          return {};
        },
      }),
    ]);
    await kernel.start();
    await expect(enqueueOther('owner.secret')).rejects.toThrowError(
      /belongs to owner, which is not a dependency/,
    );
  });
});

describe('failures and retries', () => {
  it('stops retrying after the limit, and the error is masked in the history', async () => {
    const kernel = await kernels.inline(
      [
        jobModule([
          {
            name: 'broken',
            retry: { limit: 1, delaySeconds: 0 },
            handler: () => {
              throw new Error('cannot connect to postgres://svc:pw-secret@db/x');
            },
          },
        ]),
      ],
      {},
      quick,
    );
    await kernel.start();
    await kernel.startWorkers();
    await enqueue(kernel)('broken');

    await vi.waitFor(
      async () => expect(await listJobRuns(kernel.db, { status: 'failed' })).toHaveLength(2),
      {
        timeout: 20_000,
        interval: 250,
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const runs = await listJobRuns(kernel.db);
    expect(runs).toHaveLength(2);
    expect(
      runs.every(
        (run) => run.error?.includes('cannot connect') && !run.error.includes('pw-secret'),
      ),
    ).toBe(true);
  }, 30_000);

  it('fails a job that runs past its timeout and aborts its signal', async () => {
    let aborted = false;
    const kernel = await kernels.inline(
      [
        jobModule([
          {
            name: 'slow',
            timeoutSeconds: 1,
            handler: (job) =>
              new Promise(() => {
                job.signal.addEventListener('abort', () => {
                  aborted = true;
                });
              }),
          },
        ]),
      ],
      {},
      quick,
    );
    await kernel.start();
    await kernel.startWorkers();
    await enqueue(kernel)('slow');

    await vi.waitFor(
      async () => expect(await listJobRuns(kernel.db, { status: 'failed' })).toHaveLength(1),
      {
        timeout: 15_000,
        interval: 250,
      },
    );
    expect((await listJobRuns(kernel.db))[0]!.error).toMatch(/timed out after 1 s/);
    expect(aborted).toBe(true);
  }, 30_000);

  it('marks a run left `running` by a dead process as failed when workers start', async () => {
    const url = await kernels.newDatabase();
    const kernel = await kernels.inline(
      [jobModule([{ name: 'ok' }])],
      {},
      { databaseUrl: url, ...quick },
    );
    await kernel.start();
    await kernel.db.execute(sql`
      insert into kernel_job_run (id, job_name, module, job_id, attempt, timeout_seconds, started_at)
      values ('0190a000-0000-7000-8000-000000000001', 'worker.ok', 'worker', 'gone', 1, 10, now() - interval '1 hour'),
             ('0190a000-0000-7000-8000-000000000002', 'worker.ok', 'worker', 'live', 1, 3600, now())`);

    await kernel.startWorkers();

    const runs = await listJobRuns(kernel.db);
    expect(runs.find((run) => run.jobId === 'gone')).toMatchObject({ status: 'failed' });
    expect(runs.find((run) => run.jobId === 'gone')!.error).toMatch(/interrupted/);
    expect(runs.find((run) => run.jobId === 'live')).toMatchObject({ status: 'running' });
  });
});

describe('graceful shutdown', () => {
  it('lets a running job finish, then closes the pools', async () => {
    let started!: () => void;
    const running = new Promise<void>((resolve) => (started = resolve));
    const url = await kernels.newDatabase();
    const kernel = await kernels.inline(
      [
        jobModule([
          {
            name: 'long',
            handler: async () => {
              started();
              await new Promise((resolve) => setTimeout(resolve, 1500));
            },
          },
        ]),
      ],
      {},
      { databaseUrl: url, ...quick },
    );
    await kernel.start();
    await kernel.startWorkers();
    await enqueue(kernel)('long');
    await running;

    const begun = Date.now();
    await kernel.stop(10_000);
    expect(Date.now() - begun).toBeGreaterThanOrEqual(1000); // it waited for the handler

    const client = new pg.Client({ connectionString: url });
    await client.connect();
    const { rows } = await client.query<{ status: string }>(
      `select status from kernel_job_run where job_name = 'worker.long'`,
    );
    await client.end();
    expect(rows).toEqual([{ status: 'succeeded' }]);
  }, 30_000);
});
