// The claim mapping of a provider (ADR 0059): the username and display name sources, and when an
// address counts as verified. No database.
import { describe, expect, it } from 'vitest';
import { mapClaims } from './oidc-claims.ts';
import type { IdentityClaims } from './oidc-token.ts';
import type { OidcProvider } from './settings.ts';

const provider: OidcProvider = {
  id: 'corp',
  displayName: 'Corp',
  issuer: 'https://idp.example.org',
  clientId: 'divportal',
  scopes: ['openid'],
};
const claims = (
  raw: IdentityClaims['raw'],
  over: Partial<IdentityClaims> = {},
): IdentityClaims => ({
  subject: 's-1',
  email: typeof raw.email === 'string' ? raw.email : undefined,
  emailVerified: false,
  preferredUsername: undefined,
  authTime: undefined,
  raw,
  received: Object.keys(raw),
  ...over,
});

describe('mapClaims', () => {
  it.each([
    ['a plain claim', 'name', { name: 'Ada Lovelace' }, 'Ada Lovelace'],
    ['the part before @', 'voperson_id', { voperson_id: 'ab12@community.example' }, 'ab12'],
  ])('takes the username from %s', (_name, usernameClaim, raw, expected) => {
    expect(mapClaims({ ...provider, usernameClaim }, claims(raw)).usernameSource).toBe(expected);
  });

  it.each([
    [
      'two claims joined',
      ['given_name family_name'],
      { given_name: 'Ada', family_name: 'Lovelace' },
      'Ada Lovelace',
    ],
    ['control characters removed', ['name'], { name: 'Ada\u0000\nLovelace' }, 'Ada Lovelace'],
  ])('takes the display name from %s', (_name, displayNameClaims, raw, expected) => {
    expect(mapClaims({ ...provider, displayNameClaims }, claims(raw)).displayName).toBe(expected);
  });

  it.each([
    ['not verified, trust off', false, false, 'a@x.org', false],
    ['not verified, trusted', false, true, 'a@x.org', true],
    ['trusted, but no address', false, true, undefined, false],
  ])('counts an address %s', (_name, emailVerified, trustEmail, email, expected) => {
    const mapped = mapClaims(
      { ...provider, ...(trustEmail === undefined ? {} : { trustEmail }) },
      claims(email ? { email } : {}, { emailVerified, email }),
    );
    expect(mapped.emailVerified).toBe(expected);
  });
});
