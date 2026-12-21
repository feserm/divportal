// A developer's `seed-dev-mail` points an instance with nothing configured at Mailpit, never in production.
import type { CommandIo } from '@divportal/kernel';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useNotifications } from '../test/harness.ts';

const harness = useNotifications();

function terminal() {
  const out: string[] = [];
  const err: string[] = [];
  const io: CommandIo = {
    out: (text) => void out.push(text),
    err: (text) => void err.push(text),
    readSecret: () => Promise.reject(new Error('no prompt expected')),
  };
  return { io, out, err };
}

const stored = async (t: Awaited<ReturnType<typeof harness.start>>) =>
  (
    await t.kernel.pool.query<{ value: unknown }>(
      "select value from settings_setting where module_id = 'core.notifications'",
    )
  ).rows[0]?.value;

describe('divportal seed-dev-mail', () => {
  const previous = process.env.NODE_ENV;
  beforeEach(() => {
    process.env.NODE_ENV = 'development';
  });
  afterEach(() => {
    process.env.NODE_ENV = previous;
  });

  it('points a fresh instance at the local Mailpit and says where to look', async () => {
    const t = await harness.start();
    const term = terminal();
    expect(await t.kernel.runCommand('seed-dev-mail', [], term.io)).toBe(0);
    expect(term.out.join('\n')).toContain('8025');
    expect(await stored(t)).toEqual({
      emailTransport: 'smtp',
      smtp: { host: 'localhost', port: 1025, tls: 'none', user: '', timeoutSeconds: 10 },
    });
    expect((await t.notifications.status(await t.actorOf('admin'))).emailTransport).toBe('smtp');
  });

  it('refuses with NODE_ENV=production and stores nothing', async () => {
    process.env.NODE_ENV = 'production';
    const t = await harness.start();
    const term = terminal();
    expect(await t.kernel.runCommand('seed-dev-mail', [], term.io)).toBe(1);
    expect(term.err.join('\n')).toContain('production');
    expect(await stored(t)).toBeUndefined();
  });
});
