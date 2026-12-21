// A change of a notification secret: the process that hears the event rebuilds its transport at once
// (ADR 0017, 0020).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startSmtpServer, type TestSmtpServer } from '@divportal/testing';
import { mail, useNotifications } from '../test/harness.ts';

const harness = useNotifications();
const TTL = 5_000;

const relays: TestSmtpServer[] = [];
afterEach(async () => {
  for (const relay of relays.splice(0)) await relay.stop().catch(() => undefined);
});
const relay = async () => {
  const server = await startSmtpServer();
  relays.push(server);
  return server;
};
const smtpSettings = (server: TestSmtpServer, user = '') => ({
  emailTransport: 'smtp',
  smtp: { host: '127.0.0.1', port: server.port, tls: 'none', user, timeoutSeconds: 2 },
});

describe('a transport change in another process', () => {
  it('is rebuilt at once in the process that hears settings.secret.changed@1', async () => {
    const server = await relay();
    const clock = { now: 1_000_000 }; // frozen: only the event can explain a change
    const t = await harness.start({
      settingsModule: { cacheTtlMs: TTL, now: () => clock.now },
      notifications: { transportTtlMs: TTL, now: () => clock.now },
      settings: smtpSettings(server, 'mailer'),
      secrets: { 'notifications.smtp.password': 'first' },
      startWorkers: true, // the event dispatcher delivers the event to the handler
    });
    await t.mail.send(mail());
    await t.notifications.deliverDue();
    await vi.waitFor(() => expect(server.credentials.at(-1)?.password).toBe('first'), {
      timeout: 10_000,
    });

    const settings = t.kernel.services.get('core.settings') as {
      secrets: { setAsSystem(name: string, value: string): Promise<unknown> };
    };
    await settings.secrets.setAsSystem('notifications.smtp.password', 'second');
    await vi.waitFor(
      async () => {
        await t.mail.send(mail());
        await t.notifications.deliverDue();
        expect(server.credentials.at(-1)?.password).toBe('second');
      },
      { timeout: 20_000, interval: 500 },
    );
  }, 40_000);
});
