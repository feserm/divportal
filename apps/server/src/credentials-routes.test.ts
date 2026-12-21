// The password rules and the login throttle through the whole pipeline (ADR 0026): the status, the
// problem body, `Retry-After`, the address the throttle keys on, and what the log may not hold.
import { createStubPwnedPasswords } from '@divportal/integrations';
import { describe, expect, it } from 'vitest';
import { PASSWORD, settingsWith, useIdentityApp } from './testing/identity-app.ts';

const app = useIdentityApp();
const LEAKED = 'hunter2-leaked-long';
const WRONG = 'wrong horse battery';
const pwned = () => createStubPwnedPasswords({ breached: [LEAKED] });

describe('a breached password', () => {
  it('is a 422 problem+json on register, naming the field and not the password', async () => {
    const { post, logText } = await app.start({ pwned: pwned() });
    const reply = await post('/auth/register', {
      body: { username: 'carol', email: 'carol@example.org', password: LEAKED },
    });
    expect(reply.status).toBe(422);
    expect(reply.res.headers.get('content-type')).toContain('application/problem+json');
    expect(JSON.stringify(reply.body)).toContain('password');
    expect(JSON.stringify(reply.body)).not.toContain(LEAKED);
    expect(logText()).not.toContain(LEAKED);
  });
});

describe('failed logins through the pipeline', () => {
  const settings = settingsWith({
    loginThrottle: {
      freeAttempts: 2,
      freeAttemptsPerAccount: 10,
      baseDelaySeconds: 30,
      maxDelaySeconds: 120,
    },
  });
  const login = (
    post: Awaited<ReturnType<typeof app.start>>['post'],
    username: string,
    password: string,
    peer?: string,
  ) => post('/auth/login', { body: { username, password }, peer });

  it('answer 429 problem+json with Retry-After after the free attempts, for a known and an unknown name alike [ASVS-6.3.1]', async () => {
    const { post, signedIn } = await app.start({ settings });
    await signedIn('alice');

    const run = async (name: string) => {
      const seen = [];
      for (let n = 0; n < 4; n += 1) {
        const reply = await login(post, name, WRONG);
        seen.push({
          status: reply.status,
          retryAfter: reply.res.headers.get('retry-after'),
          type: reply.res.headers.get('content-type'),
          detail: (reply.body as { detail?: string }).detail?.replace(/\d+ seconds/, 'N seconds'),
        });
      }
      return seen;
    };
    const known = await run('alice');
    const unknown = await run('nobody-here');

    expect(known.map((r) => r.status)).toEqual([401, 401, 401, 429]);
    expect(known[3]!.retryAfter).toMatch(/^(29|30)$/);
    expect(known[3]!.type).toContain('application/problem+json');
    expect(unknown).toEqual(known);
  });

  it('are keyed on the address the pipeline resolved: another network is not slowed, and the person still gets in', async () => {
    const { post, signedIn } = await app.start({ settings });
    await signedIn('alice');
    for (let n = 0; n < 3; n += 1) await login(post, 'alice', WRONG, '198.51.100.1');

    expect((await login(post, 'alice', PASSWORD, '198.51.100.1')).status).toBe(429);
    const other = await login(post, 'alice', PASSWORD, '198.51.100.2');
    expect(other.status).toBe(200);
    expect(other.cookie).toBeTruthy();
  });
});
