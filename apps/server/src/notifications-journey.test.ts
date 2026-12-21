// Mail through the real pipeline, real workers and a real relay (Mailpit): registering puts the welcome
// and the administrator mails in Mailpit; with the relay stopped the mails stay queued, are retried and
// arrive when it returns.
import { startMailpit, startSmtpServer, type StartedMailpit } from '@divportal/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, useIdentityApp } from './testing/identity-app.ts';

const app = useIdentityApp();
let mailpit: StartedMailpit;
beforeAll(async () => {
  mailpit = await startMailpit();
}, 120_000);
afterAll(async () => {
  await mailpit?.stop();
});

const BRANDING = {
  instanceName: 'Atlas Registry',
  mailFrom: 'registry@atlas.example',
  contactEmail: 'help@atlas.example',
};
const FAST = { pollingIntervalSeconds: 1 };

/** An instance whose mail goes to Mailpit, with workers and the wake-up listener running. */
async function startWithMailpit(extra: Parameters<typeof app.start>[0] = {}) {
  await mailpit.clear();
  return app.start({
    tokenCacheTtlMs: 0,
    startWorkers: true,
    jobs: FAST,
    notifications: { listen: true },
    branding: BRANDING,
    notificationSettings: {
      emailTransport: 'smtp',
      smtp: { host: mailpit.smtpHost, port: mailpit.smtpPort, tls: 'none', timeoutSeconds: 5 },
    },
    ...extra,
  });
}

describe('registering, through the real pipeline', () => {
  it('puts the welcome mail and the administrator mail in Mailpit, from the sender and with the instance name of the branding', async () => {
    const { post, signedIn, mail } = await startWithMailpit();
    await signedIn('admin', { email: 'admin@example.org', roles: ['admin'] });

    const reply = await post('/auth/register', {
      body: { username: 'alice', email: 'alice@example.org', password: PASSWORD },
    });
    expect(reply.status).toBe(202);

    const received = await mailpit.waitForMessages(3);
    expect(received.map((m) => m.to[0]).sort()).toEqual([
      'admin@example.org',
      'alice@example.org',
      'alice@example.org',
    ]);
    for (const message of received) {
      expect(message.from.address).toBe('registry@atlas.example');
      expect(message.text).toContain('Atlas Registry');
      expect(message.html).toContain('Atlas Registry');
      expect(message.text).toContain('help@atlas.example');
    }
    const welcome = received.find((m) => m.subject.startsWith('Welcome'))!;
    expect(welcome.subject).toBe('Welcome to Atlas Registry');
    expect(welcome.text).toContain('1 to 2 business days');
    expect(received.find((m) => m.to[0] === 'admin@example.org')!.subject).toBe(
      'Registration request from alice',
    );
    // Delivered: every row is sent through the smtp transport.
    await expect
      .poll(async () => (await mail.all()).map((m) => m.status), { timeout: 10_000 })
      .toEqual(['sent', 'sent', 'sent']);
  });
});

describe('when the relay is down', () => {
  it('keeps the mails queued, retries them, and delivers them when the relay returns', async () => {
    const relay = await startSmtpServer();
    try {
      const { post, signedIn, mail, kernel, notifications } = await app.start({
        tokenCacheTtlMs: 0,
        branding: BRANDING,
        notificationSettings: {
          emailTransport: 'smtp',
          smtp: { host: '127.0.0.1', port: relay.port, tls: 'none', timeoutSeconds: 2 },
        },
      });
      await signedIn('admin', { email: 'admin@example.org', roles: ['admin'] });
      await relay.stop();

      const reply = await post('/auth/register', {
        body: { username: 'alice', email: 'alice@example.org', password: PASSWORD },
      });
      expect(reply.status).toBe(202); // the request never waited for the relay
      expect(await mail.all()).toHaveLength(3);

      // A pass while the relay is down: every mail stays queued with a growing attempt count and a code.
      expect(await notifications.deliverDue()).toMatchObject({ claimed: 3, retried: 3, sent: 0 });
      expect(await mail.all()).toMatchObject([
        { status: 'queued' },
        { status: 'queued' },
        { status: 'queued' },
      ]);
      const due = async () =>
        void (await kernel.pool.query(
          "update notify_delivery set next_attempt_at = now() where status = 'queued'",
        ));
      await due();
      expect(await notifications.deliverDue()).toMatchObject({ claimed: 3, retried: 3 });
      expect(
        (await kernel.pool.query('select attempts, last_error from notify_delivery')).rows,
      ).toEqual([
        { attempts: 2, last_error: 'ESOCKET' },
        { attempts: 2, last_error: 'ESOCKET' },
        { attempts: 2, last_error: 'ESOCKET' },
      ]);

      // The relay returns; the next pass delivers all three.
      await relay.restart();
      await due();
      expect(await notifications.deliverDue()).toMatchObject({ claimed: 3, sent: 3, retried: 0 });
      expect(relay.received.map((m) => m.to[0]).sort()).toEqual([
        'admin@example.org',
        'alice@example.org',
        'alice@example.org',
      ]);
      expect((await mail.all()).map((m) => m.status)).toEqual(['sent', 'sent', 'sent']);
    } finally {
      await relay.stop().catch(() => undefined);
    }
  });
});
