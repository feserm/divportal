// The public branding and legal routes, through the whole pipeline.
import { describe, expect, it } from 'vitest';
import { useIdentityApp } from './testing/identity-app.ts';

const app = useIdentityApp();
const start = () => app.start();
type Started = Awaited<ReturnType<typeof start>>;
const as = (who: { cookie: string; csrf: string }) => ({ cookie: who.cookie, csrf: who.csrf });
const admin = (s: Started) => s.signedIn('adminy', { roles: ['admin'] });

describe('GET /branding and GET /legal/{page}', () => {
  const save = async (s: Started, branding: Record<string, unknown>) => {
    const root = await admin(s);
    const current = await s.get('/settings/core.settings', as(root));
    const { version, values } = current.body as {
      version: number;
      values: Record<string, unknown>;
    };
    const reply = await s.call('PUT', '/settings/core.settings', {
      ...as(root),
      body: { version, values: { ...values, branding } },
    });
    expect(reply.status).toBe(200);
  };

  it('shows what an administrator saved, and never the sender address', async () => {
    const s = await start();
    await save(s, {
      instanceName: 'Barley Explorer',
      mailFrom: 'registry@example.org',
      contactEmail: 'help@example.org',
      logos: { light: 'a'.repeat(64) },
      legal: { privacy: 'We keep little.' },
    });
    const reply = await s.get('/branding');
    expect(reply.body).toMatchObject({
      instanceName: 'Barley Explorer',
      contactEmail: 'help@example.org',
      logos: { light: 'a'.repeat(64), dark: null },
      legalPages: ['privacy'],
    });
    expect(JSON.stringify(reply.body)).not.toContain('registry@example.org');
  });

  it('serves a legal page to anyone, rendered and sanitised, and 404 for one without a text', async () => {
    const s = await start();
    expect((await s.get('/legal/terms')).status).toBe(404);
    await save(s, {
      legal: {
        terms:
          '# Terms\n\nBe **kind**. [Home](/)\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(2)>\n\n[bad](javascript:alert(3))',
      },
    });
    const reply = await s.get('/legal/terms'); // no session
    expect(reply.status).toBe(200);
    const { html, title } = reply.body as { html: string; title: string };
    expect(title).toBe('Terms of use');
    expect(html).toContain('<h1>Terms</h1>');
    expect(html).toContain('<strong>kind</strong>');
    // Raw HTML shows as inert text (`&lt;img …&gt;`); what must not exist is a tag or a script link.
    expect(html).not.toMatch(/<(script|img)\b|<[^>]*\son\w+=|href="javascript/i);
    expect(html).toContain('&lt;script&gt;');
    expect((await s.get('/legal/privacy')).status).toBe(404);
    expect((await s.get('/legal/cookies')).status).toBe(422);
  });
});
