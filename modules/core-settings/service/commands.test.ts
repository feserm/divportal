import type { CommandIo } from '@divportal/kernel';
import { makeSecret, makeSecretsKey } from '@divportal/testing';
import { describe, expect, it } from 'vitest';
import { useSettings } from '../test/harness.ts';
import { parseKey } from './crypto.ts';

const harness = useSettings();
const VALUE = 'cli-secret-VALUE-77ab';

function terminal(answer = VALUE) {
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  const io: CommandIo = {
    out: (text) => void out.push(text),
    err: (text) => void err.push(text),
    readSecret: (prompt) => {
      asked.push(prompt);
      return Promise.resolve(answer);
    },
  };
  return { io, out, err, asked, all: () => [...out, ...err, ...asked].join('\n') };
}

describe('divportal set-secret', () => {
  it('asks for the value, stores it encrypted and prints only the name', async () => {
    const { kernel, settings } = await harness.start();
    const t = terminal();
    expect(await kernel.runCommand('set-secret', ['oidc.keycloak.client-secret'], t.io)).toBe(0);
    expect(t.asked).toEqual(['Value: ']);
    expect(t.out).toEqual(['Stored the secret "oidc.keycloak.client-secret".']);
    expect(t.all()).not.toContain(VALUE);
    expect(await settings.secrets.getSecret('oidc.keycloak.client-secret')).toBe(VALUE);
  });

  it.each([
    ['no name', []],
    ['a value on the command line', ['--value=hunter2']],
  ])('refuses %s with the usage and never takes a value from argv', async (_n, args) => {
    const { kernel } = await harness.start();
    const t = terminal();
    expect(await kernel.runCommand('set-secret', args, t.io)).toBe(2);
    expect(t.err.join('\n')).toMatch(/Usage: divportal set-secret <name>/);
    expect(t.asked).toEqual([]);
    expect(t.all()).not.toContain('hunter2');
  });
});

describe('divportal rotate-secrets', () => {
  it('re-encrypts everything, prints counts and the steps that follow, and never a value', async () => {
    const oldKey = makeSecretsKey();
    const newKey = makeSecretsKey();
    const first = await harness.start({ secretsKey: oldKey });
    const made = [];
    for (let i = 0; i < 3; i += 1) {
      made.push(await makeSecret(first.kernel.pool, { name: `s.n${i}`, key: oldKey }));
    }
    const { kernel, settings } = await harness.start({
      databaseUrl: first.databaseUrl,
      secretsKey: oldKey,
      secretsKeyNext: newKey,
    });
    const t = terminal();
    expect(await kernel.runCommand('rotate-secrets', ['--batch-size', '2'], t.io)).toBe(0);
    expect(t.out[0]).toBe('Re-encrypted 3 secret(s); 0 remain on another key.');
    expect(t.out.join('\n')).toMatch(/set SECRETS_KEY to the value of SECRETS_KEY_NEXT/);
    for (const m of made) {
      expect(t.all()).not.toContain(m.value);
      expect(await settings.secrets.getSecret(m.name)).toBe(m.value);
    }
    const rows = (await kernel.pool.query('select distinct key_id from settings_secret')).rows;
    expect(rows).toEqual([{ key_id: parseKey(newKey)!.id }]);
    // A second run has nothing to do.
    const again = terminal();
    expect(await kernel.runCommand('rotate-secrets', [], again.io)).toBe(0);
    expect(again.out[0]).toMatch(/Nothing to rotate/);
  });

  it('reports a failure without a value and says nothing was lost', async () => {
    const oldKey = makeSecretsKey();
    const first = await harness.start({ secretsKey: oldKey });
    await makeSecret(first.kernel.pool, {
      name: 's.lost',
      value: 'unreadable-value',
      key: makeSecretsKey(),
    });
    const { kernel } = await harness.start({
      databaseUrl: first.databaseUrl,
      secretsKey: oldKey,
      secretsKeyNext: makeSecretsKey(),
    });
    const t = terminal();
    expect(await kernel.runCommand('rotate-secrets', [], t.io)).toBe(1);
    expect(t.err.join('\n')).toMatch(/Rotation stopped:.*"s\.lost"/);
    expect(t.err.join('\n')).toMatch(/Nothing was lost/);
    expect(t.all()).not.toContain('unreadable-value');
  });
});
