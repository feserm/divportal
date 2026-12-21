// `enqueueTemplate` on real Postgres: the mail is rendered inside the caller's transaction from a
// registered template, in the right language, with the branding of the instance, and stored like
// any other message.
import { Invalid } from '@divportal/contracts';
import { describe, expect, it } from 'vitest';
import { startSmtpServer } from '@divportal/testing';
import { useNotifications } from '../test/harness.ts';

const harness = useNotifications();
const recipient = { address: 'ada@example.org' };

describe('enqueueTemplate', () => {
  it('renders the template and stores the mail, queued, in English by default', async () => {
    const t = await harness.start();
    const id = await t.mail.sendTemplate({
      template: 'fix.hello',
      data: { name: 'Ada' },
      recipient: { ...recipient, userId: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b' },
    });
    const row = await t.delivery(id);
    expect(row).toMatchObject({
      template: 'fix.hello',
      channel: 'email',
      recipient_address: 'ada@example.org',
      recipient_user_id: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
      locale: 'en',
      subject: 'Hello Ada',
      sensitive: false,
      status: 'queued',
    });
    expect(row.text_body).toContain('Welcome, Ada.');
    expect(row.html_body).toContain('<p style=');
    expect(row.html_body).toContain('Welcome, Ada.');
  });

  it('stores nothing when the caller’s transaction rolls back, and the mail when it commits', async () => {
    const t = await harness.start();
    await expect(
      t.mail.sendTemplate(
        { template: 'fix.hello', data: { name: 'Ada' }, recipient },
        { failAfter: true },
      ),
    ).rejects.toThrow('the work failed');
    expect(await t.deliveries()).toEqual([]);
    await t.mail.sendTemplate({ template: 'fix.hello', data: { name: 'Ada' }, recipient });
    expect(await t.deliveries()).toHaveLength(1);
  });

  it('refuses data the schema rejects (422) naming fields and never repeating a value', async () => {
    const t = await harness.start();
    const secret = 'S3CRET-VALUE-IN-AN-UNKNOWN-FIELD';
    const error = await t.mail
      .sendTemplate({ template: 'fix.hello', data: { name: 42, extra: secret }, recipient })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Invalid);
    expect(JSON.stringify((error as Invalid).errors)).toContain('data.name');
    expect(JSON.stringify(error)).not.toContain(secret);
    expect(await t.deliveries()).toEqual([]);
  });

  it('keeps a hostile name out of the headers: one subject, no injected header, escaped HTML', async () => {
    const smtp = await startSmtpServer();
    try {
      const t = await harness.start({
        settings: {
          emailTransport: 'smtp',
          smtp: { host: '127.0.0.1', port: smtp.port, tls: 'none', timeoutSeconds: 2 },
        },
      });
      const name = 'Eve\r\nBcc: attacker@example.org\r\n\r\n<script>alert(1)</script>\u202E';
      const id = await t.mail.sendTemplate({ template: 'fix.hello', data: { name }, recipient });
      const row = await t.delivery(id);
      expect(row.subject).toBe('Hello Eve Bcc: attacker@example.org <script>alert(1)</script>');
      expect(row.html_body).not.toContain('<script');
      expect(row.html_body).toContain('&lt;script&gt;');
      await t.notifications.deliverDue();
      expect(smtp.received).toHaveLength(1);
      const [headers] = smtp.received[0]!.data.split('\r\n\r\n');
      expect(smtp.received[0]!.to).toEqual(['ada@example.org']);
      expect(headers).not.toMatch(/^Bcc:/im);
      expect(headers!.match(/^Subject:/gim)).toHaveLength(1);
    } finally {
      await smtp.stop();
    }
  });
});
