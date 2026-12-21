// The module in packages/kernel/README.md is real: this test starts it and uses every part of it.
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { useKernels } from '../test/helpers.ts';
import { listJobRuns } from './queries.ts';

const kernels = useKernels();

interface Notes {
  add(text: string): Promise<string>;
  list(
    page: number,
    pageSize: number,
  ): Promise<{ notes: { id: string; text: string }[]; total: number }>;
  formats(): string[];
  purgeNow(): Promise<string>;
}

async function started() {
  const kernel = await kernels.fixture('example-notes', {
    dispatcher: { backoffMs: () => 0, pollIntervalMs: 50 },
    jobs: { pollingIntervalSeconds: 0.5, cronIntervalSeconds: 1 },
  });
  await kernel.start();
  return { kernel, notes: kernel.services.get('example.notes') as Notes };
}

describe('the example module of the README', () => {
  it('emits note.created@1 in the same transaction, and its own handler receives it', async () => {
    const { kernel, notes } = await started();
    const id = await notes.add('with an event');

    const { rows } = await kernel.db.execute<{ payload: { noteId: string } }>(
      sql`select payload from kernel_outbox where name = 'note.created@1'`,
    );
    expect(rows).toEqual([{ payload: { noteId: id } }]);
    expect(await kernel.dispatcher.dispatchOnce()).toBe(1);
    const delivered = await kernel.db.execute<{ status: string; subscriber: string }>(
      sql`select status, subscriber from kernel_outbox_delivery`,
    );
    expect(delivered.rows).toEqual([{ status: 'delivered', subscriber: 'example.notes' }]);
  });

  it('runs the purge job on demand and keeps a history entry; old notes go, new ones stay', async () => {
    const { kernel, notes } = await started();
    await notes.add('recent');
    await kernel.db.execute(
      sql`insert into example_notes_note (id, text, created_at) values ('0190a000-0000-7000-8000-000000000001', 'ancient', now() - interval '100 days')`,
    );
    await kernel.startWorkers();

    const jobId = await notes.purgeNow();

    await vi.waitFor(
      async () => {
        const runs = await listJobRuns(kernel.db, {
          jobName: 'example.notes.purge',
          status: 'succeeded',
        });
        expect(runs.map((run) => run.jobId)).toContain(jobId);
      },
      { timeout: 20_000, interval: 250 },
    );
    expect((await notes.list(0, 10)).notes.map((n) => n.text)).toEqual(['recent']);
    const schedules = await kernel.db.execute<{ name: string; cron: string }>(
      sql`select name, cron from pgboss.schedule`,
    );
    expect(schedules.rows).toEqual([{ name: 'example.notes.purge', cron: '0 3 * * *' }]);
  }, 40_000);
});
