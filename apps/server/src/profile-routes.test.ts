// The profile routes through the whole pipeline: the address change waits for its link.
import { describe, expect, it } from 'vitest';
import { useIdentityApp } from './testing/identity-app.ts';

const app = useIdentityApp();

async function start(options: Parameters<typeof app.start>[0] = {}) {
  const started = await app.start({ tokenCacheTtlMs: 0, ...options });
  return started;
}
const patch = (
  s: Awaited<ReturnType<typeof start>>,
  session: { cookie: string; csrf: string },
  body: unknown,
) => s.call('PATCH', '/account/profile', { ...session, body });

describe('GET and PATCH /account/profile', () => {
  it('keeps the old address and shows the new one as pending until its link is opened', async () => {
    const s = await start();
    const alice = await s.signedIn('alice', { email: 'alice@example.org' });
    const reply = await patch(s, alice, { email: 'new@example.org' });
    expect(reply.body).toMatchObject({
      email: 'alice@example.org',
      pendingEmail: 'new@example.org',
    });
    expect((await s.mail.all()).map((m) => m.to)).toEqual(['new@example.org']);

    const token = decodeURIComponent(/#token=([^\s]+)/.exec((await s.mail.all())[0]!.text)![1]!);
    expect((await s.post('/auth/verify-email', { body: { token } })).status).toBe(204);
    expect((await s.get('/account/profile', alice)).body).toMatchObject({
      email: 'new@example.org',
      emailVerified: true,
      pendingEmail: null,
    });
  });
});
