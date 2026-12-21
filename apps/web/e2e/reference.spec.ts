import { expect, test } from './support/fixtures.ts';
import {
  expectNoForeignRequest,
  KNOWN_REPORTS,
  openReference,
  watch,
} from './support/reference.ts';

// The API reference (ADR-0038), under both base paths. The reference carries a policy of its own (the one document that
// may write styles); the checks here are what keeps that exception small: nothing leaves the origin and no policy report
// is new. DivPortal has no public (v1) route yet, so the journey that calls the API from the reference and the documented
// CORS flow come back with the first one (docs/backlog.md); pipeline/cors.test.ts covers CORS on the server.

test.describe('the API reference', () => {
  test('the reference is served with the policy of ADR-0038, a new nonce each time, and no cache', async ({
    request,
    at,
  }) => {
    const first = await request.get(at('/docs/reference'));
    const second = await request.get(at('/docs/reference'));
    expect(first.status()).toBe(200);
    const policy = first.headers()['content-security-policy'] ?? '';
    const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(policy)?.[1];
    expect(nonce).toBeTruthy();
    expect(policy).toBe(
      [
        "default-src 'none'",
        `script-src 'self' 'nonce-${nonce}'`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self'",
        "manifest-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
        "object-src 'none'",
      ].join('; '),
    );
    expect(first.headers()['cache-control']).toBe('no-cache');
    expect(first.headers()['content-type']).toContain('text/html');
    expect(first.headers()['x-frame-options']).toBe('DENY');
    expect(first.headers()['x-content-type-options']).toBe('nosniff');
    const nonceOf = (headers: Record<string, string>) =>
      /'nonce-([A-Za-z0-9+/=]+)'/.exec(headers['content-security-policy'] ?? '')?.[1];
    expect(nonceOf(second.headers())).not.toBe(nonce);

    // The nonce of the response is the one on every inline tag; the script is ours, hashed and immutable.
    const html = await first.text();
    const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)([^>]*)>/g)];
    expect(inline.length).toBeGreaterThan(0);
    for (const [, attributes] of inline) expect(attributes).toContain(`nonce="${nonce}"`);
    expect(html).not.toContain('http://');
    expect(html).not.toContain('https://');
    const asset = /<script src="([^"]+)"/.exec(html)?.[1];
    expect(asset).toContain(at('/_app/immutable/scalar/api-reference.'));
    const script = await request.get(asset!);
    expect(script.status()).toBe(200);
    expect(script.headers()['cache-control']).toContain('immutable');
  });

  test('the reference is public, and a method other than GET is refused', async ({
    playwright,
    baseURL,
    at,
  }) => {
    const anonymous = await playwright.request.newContext({ baseURL });
    expect((await anonymous.get(at('/docs/reference'))).status()).toBe(200);
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH'] as const) {
      // 405 from the route, or 403 from SvelteKit's own check of a cross-site form post that comes first.
      expect([403, 405], method).toContain(
        (await anonymous.fetch(at('/docs/reference'), { method })).status(),
      );
    }
    await anonymous.dispose();
  });

  test('the landing page and the reference ask for nothing from another origin', async ({
    page,
    baseURL,
    at,
  }) => {
    const seen = await watch(page);
    await page.goto(at('/docs'));
    await expect(page.getByRole('heading', { level: 1, name: 'API documentation' })).toBeVisible();
    expectNoForeignRequest(seen.requests, new URL(baseURL!).origin);
    // The landing page keeps the strict policy: no report at all.
    expect(await seen.reports()).toEqual([]);
    await openReference(page, at);
    expectNoForeignRequest(seen.requests, new URL(baseURL!).origin);
    expect(await seen.reports()).toEqual(KNOWN_REPORTS);
  });

  test('the reference follows the theme of the shell, chosen by hand or by the system', async ({
    page,
    at,
  }) => {
    const modeClass = { light: /\blight-mode\b/, dark: /\bdark-mode\b/ };
    for (const choice of ['light', 'dark'] as const) {
      await page.addInitScript((value) => localStorage.setItem('divportal.theme', value), choice);
      await openReference(page, at);
      await expect(page.locator('body')).toHaveClass(modeClass[choice]);
    }
    await page.addInitScript(() => localStorage.removeItem('divportal.theme'));
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await openReference(page, at);
      await expect(page.locator('body')).toHaveClass(modeClass[scheme]);
    }
  });
});
