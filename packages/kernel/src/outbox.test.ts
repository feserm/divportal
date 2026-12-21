import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { useKernels } from '../test/helpers.ts';
import { EventError } from './outbox.ts';
import { defineModule, type DomainEvent } from './manifest.ts';
import type { Kernel } from './kernel.ts';
import { listDeadDeliveries, outboxStats } from './queries.ts';

const kernels = useKernels();
const fast = { backoffMs: () => 0, pollIntervalMs: 50 };

async function count(kernel: Kernel, table: string): Promise<number> {
  const { rows } = await kernel.db.execute<{ n: string }>(
    sql.raw(`select count(*) as n from ${table}`),
  );
  return Number(rows[0]!.n);
}

/** An emitter `em` and two subscribers. `behaviour` decides what each subscriber does per call. */
function pair(behaviour: {
  s1?: (event: DomainEvent, call: number) => void | Promise<void>;
  s2?: () => void;
}) {
  const calls = { s1: [] as DomainEvent[], s2: [] as DomainEvent[] };
  const emitter = defineModule<{
    fire(payload: { n: number }): Promise<void>;
    fireAndFail(): Promise<void>;
  }>({
    id: 'em',
    version: '1.0.0',
    events: { emits: { 'em.done@1': z.strictObject({ n: z.number() }) } },
    services: (ctx) => ({
      fire: (payload) => ctx.db.tx(() => ctx.events.emit('em.done@1', payload)),
      fireAndFail: () =>
        ctx.db.tx(async () => {
          await ctx.events.emit('em.done@1', { n: 1 });
          throw new Error('rolled back on purpose');
        }),
    }),
  });
  const subscriber = (id: 's1' | 's2') =>
    defineModule({
      id,
      version: '1.0.0',
      events: {
        on: {
          'em.done@1': async (event) => {
            calls[id].push(event);
            if (id === 's1') await behaviour.s1?.(event, calls.s1.length);
            else behaviour.s2?.();
          },
        },
      },
    });
  return {
    calls,
    modules: [emitter, subscriber('s1'), subscriber('s2')],
    requires: { s1: ['em'], s2: ['em'] },
  };
}

const service = <T>(kernel: Kernel, id: string) => kernel.services.get(id) as T;

describe('ctx.events.emit', () => {
  it('must run inside ctx.db.tx()', async () => {
    let emitBare: (name: string, payload: unknown) => Promise<void> = () => Promise.resolve();
    const kernel = await kernels.inline([
      defineModule({
        id: 'em',
        version: '1.0.0',
        events: { emits: { 'em.done@1': z.strictObject({ n: z.number() }) } },
        services: (ctx) => {
          emitBare = (name, payload) => ctx.events.emit(name, payload); // no ctx.db.tx around it
          return {};
        },
      }),
    ]);
    await kernel.start();

    const error = await emitBare('em.done@1', { n: 1 }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(EventError);
    expect((error as Error).message).toMatch(/must be called inside ctx\.db\.tx\(\)/);
    expect(await count(kernel, 'kernel_outbox')).toBe(0);
  });

  it('rejects an event the module did not declare and a payload that does not match', async () => {
    let emitted: (name: string, payload: unknown) => Promise<void> = () => Promise.resolve();
    const kernel = await kernels.inline([
      defineModule({
        id: 'em',
        version: '1.0.0',
        events: { emits: { 'em.done@1': z.strictObject({ n: z.number() }) } },
        services: (ctx) => {
          emitted = (name, payload) => ctx.db.tx(() => ctx.events.emit(name, payload));
          return {};
        },
      }),
    ]);
    await kernel.start();

    await expect(emitted('em.other@1', {})).rejects.toThrowError(
      /"em.other@1" is not declared in events.emits/,
    );
    await expect(emitted('em.done@1', { n: 'one' })).rejects.toThrowError(
      /payload of "em.done@1" is invalid \(n: /,
    );
    await expect(emitted('em.done@1', { n: 1, extra: true })).rejects.toBeInstanceOf(EventError);
    expect(await count(kernel, 'kernel_outbox')).toBe(0);
  });

  it('writes the event and one delivery per subscriber when the transaction commits', async () => {
    const { modules, requires } = pair({});
    const kernel = await kernels.inline(modules, requires);
    await kernel.start();

    await service<{ fire(p: { n: number }): Promise<void> }>(kernel, 'em').fire({ n: 7 });

    expect(await count(kernel, 'kernel_outbox')).toBe(1);
    const { rows } = await kernel.db.execute<{ subscriber: string; status: string }>(
      sql`select subscriber, status from kernel_outbox_delivery order by subscriber`,
    );
    expect(rows).toEqual([
      { subscriber: 's1', status: 'pending' },
      { subscriber: 's2', status: 'pending' },
    ]);
  });

  it('produces no event when the transaction rolls back', async () => {
    const { calls, modules, requires } = pair({});
    const kernel = await kernels.inline(modules, requires);
    await kernel.start();

    await expect(
      service<{ fireAndFail(): Promise<void> }>(kernel, 'em').fireAndFail(),
    ).rejects.toThrowError('rolled back on purpose');

    expect(await count(kernel, 'kernel_outbox')).toBe(0);
    expect(await count(kernel, 'kernel_outbox_delivery')).toBe(0);
    expect(await kernel.dispatcher.dispatchOnce()).toBe(0);
    expect(calls.s1).toHaveLength(0);
  });
});

describe('delivery', () => {
  it('passes the event to the subscribers and marks the deliveries delivered', async () => {
    const { calls, modules, requires } = pair({});
    const kernel = await kernels.inline(modules, requires, { dispatcher: fast });
    await kernel.start();
    await service<{ fire(p: { n: number }): Promise<void> }>(kernel, 'em').fire({ n: 42 });

    expect(await kernel.dispatcher.dispatchOnce()).toBe(2);

    for (const received of [calls.s1, calls.s2]) {
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({ name: 'em.done@1', payload: { n: 42 } });
      expect(received[0]!.occurredAt).toBeInstanceOf(Date);
    }
    expect(await kernel.dispatcher.dispatchOnce()).toBe(0);
    expect(await outboxStats(kernel.db)).toEqual({ pending: 0, dead: 0, lagSeconds: 0 });
  });

  it('retries a failing subscriber without delivering again to the others', async () => {
    const { calls, modules, requires } = pair({
      s1: (_event, call) => {
        if (call <= 2) throw new Error(`s1 fails on call ${call}`);
      },
    });
    const kernel = await kernels.inline(modules, requires, { dispatcher: fast });
    await kernel.start();
    await service<{ fire(p: { n: number }): Promise<void> }>(kernel, 'em').fire({ n: 1 });

    for (let round = 0; round < 6; round++) await kernel.dispatcher.dispatchOnce();

    expect(calls.s1).toHaveLength(3); // two failures, then success
    expect(calls.s2).toHaveLength(1); // delivered once, never again
    const { rows } = await kernel.db.execute<{
      subscriber: string;
      status: string;
      attempts: number;
      last_error: string | null;
    }>(
      sql`select subscriber, status, attempts, last_error from kernel_outbox_delivery order by subscriber`,
    );
    expect(rows).toEqual([
      { subscriber: 's1', status: 'delivered', attempts: 3, last_error: null },
      { subscriber: 's2', status: 'delivered', attempts: 1, last_error: null },
    ]);
  });

  it('marks a delivery dead after the last attempt and shows it through a query function', async () => {
    const { calls, modules, requires } = pair({
      s1: () => {
        throw new Error('cannot process, password=hunter2 at postgres://u:pw-secret@db/x');
      },
    });
    const kernel = await kernels.inline(modules, requires, {
      dispatcher: { ...fast, maxAttempts: 3 },
    });
    await kernel.start();
    await service<{ fire(p: { n: number }): Promise<void> }>(kernel, 'em').fire({ n: 5 });

    for (let round = 0; round < 6; round++) await kernel.dispatcher.dispatchOnce();

    expect(calls.s1).toHaveLength(3);
    expect(calls.s2).toHaveLength(1);
    const dead = await listDeadDeliveries(kernel.db);
    expect(dead).toHaveLength(1);
    expect(dead[0]).toMatchObject({ eventName: 'em.done@1', subscriber: 's1', attempts: 3 });
    expect(dead[0]!.lastError).toContain('cannot process');
    expect(dead[0]!.lastError).not.toContain('pw-secret');
    expect(dead[0]!.occurredAt).toBeInstanceOf(Date);
    expect((await outboxStats(kernel.db)).dead).toBe(1);
    expect(await kernel.dispatcher.dispatchOnce()).toBe(0);
  });

  it('does not lose a delivery claimed by a dispatcher that crashed: it comes back when the lease ends', async () => {
    const { calls, modules, requires } = pair({});
    const kernel = await kernels.inline(modules, requires, { dispatcher: fast });
    await kernel.start();
    await service<{ fire(p: { n: number }): Promise<void> }>(kernel, 'em').fire({ n: 1 });
    // A dispatcher claimed both deliveries and died before it recorded anything.
    await kernel.db.execute(
      sql`update kernel_outbox_delivery set attempts = 1, locked_until = now() + interval '5 minutes'`,
    );

    expect(await kernel.dispatcher.dispatchOnce()).toBe(0); // still reserved
    await kernel.db.execute(
      sql`update kernel_outbox_delivery set locked_until = now() - interval '1 second'`,
    );
    expect(await kernel.dispatcher.dispatchOnce()).toBe(2); // the lease ran out

    expect(calls.s1).toHaveLength(1);
    expect(calls.s2).toHaveLength(1);
    const { rows } = await kernel.db.execute<{ attempts: number }>(
      sql`select attempts from kernel_outbox_delivery`,
    );
    expect(rows.every((row) => row.attempts === 2)).toBe(true);
  });
});

describe('wake-up', () => {
  it('delivers through LISTEN/NOTIFY long before the next poll', async () => {
    const { calls, modules, requires } = pair({});
    const kernel = await kernels.inline(modules, requires, {
      dispatcher: { pollIntervalMs: 60_000 },
    });
    await kernel.start();
    await kernel.startWorkers();
    await new Promise((resolve) => setTimeout(resolve, 300)); // the first poll finds nothing and sleeps

    await service<{ fire(p: { n: number }): Promise<void> }>(kernel, 'em').fire({ n: 1 });

    await vi.waitFor(() => expect(calls.s1).toHaveLength(1), { timeout: 5_000 });
    expect(calls.s2).toHaveLength(1);
  });
});

describe('system.ready', () => {
  it('reaches the handlers once, after the services are built', async () => {
    const seen: string[] = [];
    const kernel = await kernels.inline([
      defineModule({
        id: 'watcher',
        version: '1.0.0',
        services: () => {
          seen.push('services');
          return {};
        },
        events: {
          on: {
            'system.ready': (event) => {
              seen.push(event.name);
              return Promise.resolve();
            },
          },
        },
      }),
    ]);
    await kernel.start();
    expect(seen).toEqual(['services', 'system.ready']);
  });
});
