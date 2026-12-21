// The file routes through the whole pipeline: the administrator's upload and the headers that make a
// stored file safe to serve. The denied cases of the non-public routes are in
// defect-01.privilege-escalation.test.ts.
import { createHash } from 'node:crypto';
import { makePng } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { useIdentityApp, type Reply } from './testing/identity-app.ts';

const app = useIdentityApp();
const start = () => app.start({ tokenCacheTtlMs: 0 });
type Started = Awaited<ReturnType<typeof start>>;
const as = (who: { cookie: string; csrf: string }) => ({ cookie: who.cookie, csrf: who.csrf });
const MiB = 1024 * 1024;
const text = (value: string) => new TextEncoder().encode(value);
const hashOf = (reply: Reply) => (reply.body as { hash: string }).hash;
const upload = (
  s: Started,
  who: { cookie: string; csrf: string },
  body: Uint8Array,
  headers = {},
) => s.call('POST', '/files', { ...as(who), body, headers });

describe('POST /files', () => {
  it('stores an image for an administrator and says where to find it', async () => {
    const s = await start();
    const admin = await s.signedIn('adminy', { roles: ['admin'] });
    const png = makePng(16);
    const reply = await upload(s, admin, png);
    expect(reply.status).toBe(201);
    expect(reply.body).toMatchObject({ mime: 'image/png', url: `/files/${hashOf(reply)}` });
    expect(hashOf(reply)).toMatch(/^[0-9a-f]{64}$/);
    expect(reply.res.headers.get('cache-control')).toBe('no-store');
  });

  it('ignores the Content-Type the client sends: the type comes from the content', async () => {
    const s = await start();
    const admin = await s.signedIn('adminy', { roles: ['admin'] });
    const png = await upload(s, admin, makePng(16), { 'content-type': 'text/html' });
    expect(png.body).toMatchObject({ mime: 'image/png' });
    const html = await upload(s, admin, text('<script>alert(1)</script>'), {
      'content-type': 'image/png',
    });
    expect(html.status).toBe(422);
    expect(html.res.headers.get('content-type')).toContain('application/problem+json');
    expect(JSON.stringify(html.body)).not.toContain('alert(1)');
  });

  it('takes a body above the 1 MiB of other routes, and refuses one above the upload ceiling (413)', async () => {
    const s = await start();
    const admin = await s.signedIn('adminy', { roles: ['admin'] });
    // 1.5 MiB of text is no image: 422 proves the body was read, which the server-wide limit forbids.
    expect((await upload(s, admin, new Uint8Array(1.5 * MiB))).status).toBe(422);
    expect((await upload(s, admin, new Uint8Array(8 * MiB + 1))).status).toBe(413);
    // A route without the override keeps the 1 MiB limit.
    const other = await s.call('PATCH', '/account/profile', {
      ...as(admin),
      body: JSON.stringify({ bio: 'x'.repeat(1.2 * MiB) }),
    });
    expect(other.status).toBe(413);
  });
});

describe('GET /files/{hash}', () => {
  async function stored(s: Started, body: Uint8Array) {
    const admin = await s.signedIn('adminy', { roles: ['admin'] });
    return hashOf(await upload(s, admin, body));
  }

  it('serves a stored file to anyone, without a session, with the headers that make it safe', async () => {
    const s = await start();
    const png = makePng(16);
    const hash = await stored(s, png);
    const reply = await s.get(`/files/${hash}`);
    expect(reply.status).toBe(200);
    const h = reply.res.headers;
    expect(h.get('content-type')).toBe('image/png');
    expect(h.get('x-content-type-options')).toBe('nosniff');
    expect(h.get('content-security-policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    expect(h.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(h.get('etag')).toBe(`"${hash}"`);
    expect(h.get('content-disposition')).toBe('inline');
    expect(h.get('cross-origin-resource-policy')).toBe('cross-origin');
    expect(h.get('content-length')).toBe(String(reply.bytes.length));
    expect(createHash('sha256').update(reply.bytes).digest('hex')).toBe(hash);
  });

  it('serves an SVG as an image with a policy that lets nothing in it run, and without its script', async () => {
    const s = await start();
    const hash = await stored(
      s,
      text(
        '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><rect width="4" height="4"/></svg>',
      ),
    );
    const reply = await s.get(`/files/${hash}`);
    expect(reply.res.headers.get('content-type')).toBe('image/svg+xml');
    expect(reply.res.headers.get('content-security-policy')).toContain('sandbox');
    expect(reply.bytes.toString()).not.toMatch(/script|alert|onload/);
  });
});
