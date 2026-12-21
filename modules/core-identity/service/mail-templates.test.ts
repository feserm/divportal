// The eight identity templates: both languages with the same keys and no English fallback, a snapshot
// per template and language, hostile names and a hostile instance name in every one, and the flags
// that decide what is deleted after sending and what a preference may switch off.
import { templateProblems } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { IDENTITY_TEMPLATES } from './mail-templates.ts';

const BRANDING = {
  productName: 'DivPortal',
  instanceName: 'Test Instance',
  contactEmail: 'help@example.org',
  imprintUrl: 'https://example.org/imprint',
  logoUrl: 'https://example.org/api/internal/files/abc',
  baseUrl: 'https://example.org',
};
const LINK = 'https://example.org/reset-password#token=srt_AAAA';

/** Data for each template; `text` goes into every free-text field. */
const samples: Record<string, (text: string) => unknown> = {
  'identity.welcome': (text) => ({
    username: text,
    pendingReview: true,
    signInUrl: 'https://example.org/login',
  }),
  'identity.registration-request': (text) => ({
    applicantUsername: text,
    applicantEmail: text,
    reviewUrl: 'https://example.org/admin/users/pending',
    providerName: text,
    applicantDisplayName: text,
    applicantEmailVerified: false,
    providerClaims: [{ name: 'voperson_id', value: text }],
  }),
  'identity.approved': (text) => ({ username: text, signInUrl: 'https://example.org/login' }),
  'identity.rejected': (text) => ({ username: text }),
  'identity.password-reset': () => ({ resetUrl: LINK, validForMinutes: 60 }),
  'identity.email-verification': () => ({
    verifyUrl: 'https://example.org/verify-email#token=sev_AAAA',
    validForHours: 24,
  }),
  'identity.register-attempt': () => ({
    signInUrl: 'https://example.org/login',
    forgotPasswordUrl: 'https://example.org/forgot-password',
  }),
  'identity.oidc-link': (text) => ({
    linkUrl: 'https://example.org/link-sign-in#token=sol_AAAA',
    providerName: text,
    validForMinutes: 10,
  }),
  'identity.oidc-address-in-use': (text) => ({
    providerName: text,
    signInUrl: 'https://divportal.example.org/login',
    profileUrl: 'https://divportal.example.org/profile',
  }),
};

describe('the identity templates', () => {
  it.each(IDENTITY_TEMPLATES.map((entry) => [entry.key, entry] as const))(
    '%s keeps the rules of every template (both languages, hostile names)',
    (key, entry) => {
      expect(templateProblems(entry as never, samples[key]!, BRANDING)).toEqual([]);
    },
  );

  it('only the reset, the verification and the link mail are sensitive; those three and the two notices are mandatory', () => {
    expect(
      IDENTITY_TEMPLATES.map((e) => [e.key, e.sensitive, e.mandatory, e.category]).sort(),
    ).toEqual(
      [
        ['identity.approved', false, false, 'account'],
        ['identity.email-verification', true, true, 'security'],
        ['identity.oidc-link', true, true, 'security'],
        ['identity.oidc-address-in-use', false, true, 'security'],
        ['identity.password-reset', true, true, 'security'],
        ['identity.register-attempt', false, true, 'security'],
        ['identity.registration-request', false, false, 'administration'],
        ['identity.rejected', false, false, 'account'],
        ['identity.welcome', false, false, 'account'],
      ].sort(),
    );
  });

  it('put the link in the text and in the HTML of the three credential mails, and never in a subject', () => {
    for (const key of [
      'identity.password-reset',
      'identity.email-verification',
      'identity.oidc-link',
    ]) {
      const entry = IDENTITY_TEMPLATES.find((e) => e.key === key)!;
      const rendered = entry.render(samples[key]!('x') as never, 'en', BRANDING);
      expect(rendered.text).toContain('#token=');
      expect(rendered.html).toContain('#token=');
      expect(rendered.subject).not.toContain('token');
    }
  });
});
