// The API reference (ADR-0038) as a browser sees it: what it asks for, what its policy refuses, what it
// keeps in the browser. Shared by the journey, the header test and the accessibility test.
import { expect, type Page } from '@playwright/test';

/**
 * The policy reports (`securitypolicyviolation`) the reference makes today: none. Up to `@scalar/api-reference` 1.82.1
 * the bundle's Zod tested `try { Function('') } catch {}` and the browser reported `script-src eval` (ADR-0038); 1.85.0
 * no longer does. A new report after an upgrade of Scalar fails the test that uses this list, which is the point.
 */
export const KNOWN_REPORTS: string[] = [];

export interface Watch {
  /** Every address the page asked for, with the method. */
  requests: string[];
  /** The policy reports of the current document, as `<directive> <blocked>`. */
  reports: () => Promise<string[]>;
  /** The console messages that are about a policy. */
  policyMessages: string[];
}

/** Starts to record requests and policy reports; call before the first `goto`. */
export async function watch(page: Page): Promise<Watch> {
  const requests: string[] = [];
  const policyMessages: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('console', (message) => {
    if (/content security policy|refused to/i.test(message.text())) {
      policyMessages.push(message.text());
    }
  });
  await page.addInitScript(() => {
    const reports: string[] = [];
    (window as unknown as { __reports: string[] }).__reports = reports;
    document.addEventListener('securitypolicyviolation', (event) => {
      reports.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  return {
    requests,
    policyMessages,
    reports: () => page.evaluate(() => (window as unknown as { __reports: string[] }).__reports),
  };
}

/** Every request of `requests` goes to `origin`. */
export function expectNoForeignRequest(requests: string[], origin: string): void {
  expect(requests.filter((address) => !address.startsWith(`${origin}/`))).toEqual([]);
}

/** Opens the reference and waits until Scalar has drawn the document (its title; there is no v1 route yet). */
export async function openReference(page: Page, at: (path: string) => string): Promise<void> {
  await page.goto(at('/docs/reference'));
  await expect(page.getByRole('heading', { name: 'Public API' }).first()).toBeVisible();
}
