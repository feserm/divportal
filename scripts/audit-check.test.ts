import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  evaluate,
  parseAudit,
  validateAllowlist,
  type Advisory,
  type AllowEntry,
} from './audit-check.ts';

const advisory = (id: string, severity: string): Advisory => ({
  id,
  package: 'left-pad',
  severity,
  title: 'x',
  url: 'https://github.com/advisories/' + id,
});
const entry = (id: string, expires: string): AllowEntry => ({
  id,
  package: 'left-pad',
  reason: 'Not reachable: we never call the vulnerable parser.',
  expires,
});
const A = 'GHSA-aaaa-bbbb-cccc';
const B = 'GHSA-cccc-dddd-fffc';

describe('the allow-list file of the repository', () => {
  it('is valid', () => {
    const doc: unknown = JSON.parse(readFileSync('.github/audit-allowlist.json', 'utf8'));
    expect(validateAllowlist(doc)).toEqual([]);
  });
});

describe('validateAllowlist', () => {
  it('accepts entries with a reason and an expiry', () => {
    expect(validateAllowlist({ entries: [entry(A, '2026-12-31')] })).toEqual([]);
    expect(validateAllowlist({ entries: [] })).toEqual([]);
  });

  it.each([
    ['no entries array', {}, 'entries'],
    ['no reason', { entries: [{ ...entry(A, '2026-12-31'), reason: '' }] }, 'reason'],
    ['no expiry', { entries: [{ ...entry(A, '2026-12-31'), expires: undefined }] }, 'expires'],
  ])('rejects %s', (_name, doc, message) => {
    expect(validateAllowlist(doc).join('\n')).toContain(message);
  });
});

describe('evaluate', () => {
  const today = '2026-10-05';

  it('blocks high and critical advisories that are not allowed', () => {
    const r = evaluate([advisory(A, 'high'), advisory(B, 'critical')], [], today);
    expect(r.blocking.map((a) => a.id)).toEqual([A, B]);
  });

  it('lets a valid entry through, also on its last day', () => {
    for (const expires of ['2026-10-05', '2027-01-01']) {
      const r = evaluate([advisory(A, 'high')], [entry(A, expires)], today);
      expect(r.blocking).toEqual([]);
      expect(r.allowed.map((a) => a.id)).toEqual([A]);
    }
  });

  it('blocks an advisory whose entry has expired, and lists the entry', () => {
    const r = evaluate([advisory(A, 'high')], [entry(A, '2026-10-04')], today);
    expect(r.blocking.map((a) => a.id)).toEqual([A]);
    expect(r.expired.map((e) => e.id)).toEqual([A]);
  });
});

describe('parseAudit', () => {
  it('reads advisories from pnpm audit output', () => {
    const json = JSON.stringify({
      advisories: {
        '1': {
          id: 1,
          github_advisory_id: A,
          module_name: 'x',
          severity: 'high',
          title: 't',
          url: 'u',
        },
      },
    });
    expect(parseAudit(json)).toEqual([
      { id: A, package: 'x', severity: 'high', title: 't', url: 'u' },
    ]);
  });

  it.each(['not json', '{"error":{"code":"ENOTFOUND"}}'])(
    'throws on %j, so a broken audit never passes',
    (text) => {
      expect(() => parseAudit(text)).toThrow();
    },
  );
});
