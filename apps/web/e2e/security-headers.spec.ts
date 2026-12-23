import { expect, test } from './support/fixtures.ts';

// The headers and the Content-Security-Policy of the web app (M5 plan §2): no 'unsafe-inline', nonces
// for the inline scripts SvelteKit and the theme script need, framing denied, no sniffing.
test.describe('the security headers of a page', () => {
  // One smoke check through the real proxy; every page and header is a unit test (front.test.ts, page.test.ts).
  for (const path of ['/']) {
    test(`on ${path}`, async ({ request, at }) => {
      const response = await request.get(at(path));
      const headers = response.headers();
      const csp = headers['content-security-policy'] ?? '';
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("base-uri 'none'");
      expect(csp).not.toContain('unsafe-inline');
      expect(csp).not.toContain('unsafe-eval');
      // Images from the page's origin, data: URLs, and OpenStreetMap's tiles for the maps (ADR-0007): nothing else.
      expect(csp).toContain("img-src 'self' data: https://tile.openstreetmap.org;");
      expect(csp).toMatch(/script-src [^;]*'nonce-[A-Za-z0-9+/=_-]+'/);
      // The same nonce for the <style> elements dnd-kit writes while a dashboard tile is dragged.
      const nonce = /script-src [^;]*('nonce-[^']+')/.exec(csp)?.[1];
      const styleSrc = csp.split(';').find((part) => part.trim().startsWith('style-src '));
      expect(styleSrc).toContain(nonce!);
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['x-frame-options']).toBe('DENY');
      expect(headers['referrer-policy']).toBe('no-referrer');
      expect(headers['cross-origin-opener-policy']).toBe('same-origin');
      expect(headers['permissions-policy']).toContain('camera=()');
      // A page can carry the caller's session: no shared cache may keep it.
      expect(headers['cache-control']).toBe('no-store');
    });
  }

  test('a page runs without a single policy violation, in the browser', async ({ page, at }) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (/content security policy|refused to/i.test(message.text())) problems.push(message.text());
    });
    page.on('pageerror', (error) => problems.push(error.message));
    for (const path of ['/', '/docs']) {
      await page.goto(at(path));
      await page.getByRole('button', { name: 'Dark' }).click();
      await page.getByRole('button', { name: 'System' }).click();
    }
    expect(problems).toEqual([]);
  });
});
