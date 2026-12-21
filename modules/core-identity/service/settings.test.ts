import { describe, expect, it } from 'vitest';
import { isSecureUrl, oidcProviderSchema, settingsSchema } from './settings.ts';

const provider = {
  id: 'keycloak',
  displayName: 'Keycloak',
  issuer: 'https://idp.example.org/realms/main',
  clientId: 'divportal',
};

describe('oidcProviders', () => {
  it('are empty by default, so OIDC is off', () => {
    expect(settingsSchema.parse({}).oidcProviders).toEqual([]);
  });

  it.each([['an http issuer on localhost', { issuer: 'http://localhost:8080/realms/x' }]])(
    'accept %s',
    (_name, over) => {
      expect(oidcProviderSchema.safeParse({ ...provider, ...over }).success).toBe(true);
    },
  );

  it.each([
    ['an http issuer on another host', { issuer: 'http://idp.example.org' }],
    ['a javascript: issuer', { issuer: 'javascript:alert(1)' }],
    ['the reserved id local', { id: 'local' }],
    ['scopes without openid', { scopes: ['email'] }],
    ['an unknown field (a secret does not belong here)', { clientSecret: 'x' }],
  ])('refuse %s', (_name, over) => {
    expect(oidcProviderSchema.safeParse({ ...provider, ...over }).success).toBe(false);
  });

  it.each([
    ['a protocol claim as the username', { usernameClaim: 'sub' }],
    ['a protocol claim to review', { reviewClaims: ['nonce'] }],
  ])('refuse %s', (_name, over) => {
    expect(oidcProviderSchema.safeParse({ ...provider, ...over }).success).toBe(false);
  });

  it('refuse two providers with one id, and more than 20', () => {
    expect(settingsSchema.safeParse({ oidcProviders: [provider, provider] }).success).toBe(false);
    const many = Array.from({ length: 21 }, (_, i) => ({ ...provider, id: `p${i}` }));
    expect(settingsSchema.safeParse({ oidcProviders: many }).success).toBe(false);
  });
});

describe('isSecureUrl', () => {
  it.each([
    ['https://a.example', true],
    ['http://localhost:3000', true],
    ['http://localhost.evil.example', false],
    ['http://example.org', false],
  ])('%s → %s', (value, expected) => {
    expect(isSecureUrl(value)).toBe(expected);
  });
});
