// The name and sender in mails come from the branding settings of core.settings (ADR-0018), not
// from identity's own settings or from the code. Delivered through a real (test) relay, because the
// sender is chosen at send time: it is not stored on the delivery row.
import {
  makeAuthMethod,
  makeSetting,
  startSmtpServer,
  type TestSmtpServer,
} from '@divportal/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { makeMember, useIdentity } from '../test/harness.ts';
import { hashPassword } from './password.ts';

const identity = useIdentity();

const relays: TestSmtpServer[] = [];
afterEach(async () => {
  for (const relay of relays.splice(0)) await relay.stop().catch(() => undefined);
});

async function start(branding?: Record<string, unknown>) {
  const smtp = await startSmtpServer();
  relays.push(smtp);
  const started = await identity.start({
    notificationSettings: {
      emailTransport: 'smtp',
      smtp: { host: '127.0.0.1', port: smtp.port, tls: 'none', timeoutSeconds: 2 },
    },
  });
  if (branding) {
    await makeSetting(started.kernel.pool, 'core.settings', { branding });
  }
  const user = await makeMember(started.kernel.pool, {
    username: 'alice',
    email: 'alice@example.org',
    emailVerified: false,
  });
  await makeAuthMethod(started.kernel.pool, user, {
    passwordHash: await hashPassword('correct horse battery'),
  });
  return { ...started, smtp };
}

/** Asks for a reset, sends it through the relay and returns what the relay received. */
async function resetMailFor(
  started: Awaited<ReturnType<typeof start>>,
  email = 'alice@example.org',
) {
  await started.identity.recovery.requestReset({ email });
  await started.notifications.deliverDue();
  expect(started.smtp.received).toHaveLength(1);
  const received = started.smtp.received[0]!;
  return { from: received.from, to: received.to, data: received.data };
}

describe('mails and branding', () => {
  it('use the instance name and sender of the branding settings', async () => {
    const started = await start({ instanceName: 'Registry X', mailFrom: 'registry@example.org' });
    const mail = await resetMailFor(started);
    expect(mail.from).toBe('registry@example.org');
    expect(mail.data).toContain('Subject: Reset your Registry X password');
    expect(mail.data).toContain('Registry X');
    expect(mail.data).not.toContain('DivPortal');
  });

  it('keep working for a database that stored the name under core.identity before 0.4.0 (migration 0002 of core.settings moved it)', async () => {
    // The migration itself is tested in core-settings; here the result is what a mail shows.
    const started = await start({ instanceName: 'Moved Name', mailFrom: 'moved@example.org' });
    const mail = await resetMailFor(started);
    expect(mail.from).toBe('moved@example.org');
    expect(mail.data).toContain('Moved Name');
  });
});
