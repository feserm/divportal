import { Forbidden, Invalid, NotFound, Unauthorized } from '@divportal/contracts';
import { describe, expect, it } from 'vitest';
import { breakOutbox, termsInUse, useSettings } from '../test/harness.ts';

const harness = useSettings();
const ANONYMOUS = { kind: 'anonymous' } as const;

async function setup(options: Parameters<typeof harness.start>[0] = {}) {
  const started = await harness.start(options);
  return {
    ...started,
    admin: await started.actorOf('admin'),
    member: await started.actorOf('user'),
    nobody: await started.actorOf(),
    service: started.settings.vocabularies,
  };
}

const keys = (terms: { key: string }[]) => terms.map((term) => term.key);
const changes = async (pool: { query: (text: string) => Promise<{ rows: unknown[] }> }) =>
  (
    (await pool.query(
      "select payload from kernel_outbox where name = 'settings.vocabulary.changed@1' order by id",
    )) as { rows: { payload: Record<string, string> }[] }
  ).rows.map((row) => row.payload);

describe('the seeded vocabularies', () => {
  it('seeds the terms a module declares, in their order', async () => {
    const { settings } = await setup();
    expect(keys(await settings.listTerms('stage'))).toEqual(['DEV', 'DEMO', 'PROD', 'TERM']);
  });

  it("is idempotent: a second start changes nothing, and keeps an administrator's edit", async () => {
    const first = await setup();
    await first.service.updateTerm(first.admin, 'stage', 'PROD', {
      labels: { en: 'Operational' },
      sortOrder: 99,
    });
    const before = await first.kernel.pool.query(
      'select * from settings_vocabulary_term order by vocabulary_id, key',
    );
    const second = await harness.start({ databaseUrl: first.databaseUrl });
    const after = await second.kernel.pool.query(
      'select * from settings_vocabulary_term order by vocabulary_id, key',
    );
    expect(after.rows).toEqual(before.rows);
    expect(await second.settings.listTerms('stage', { locale: 'en' })).toContainEqual(
      expect.objectContaining({ key: 'PROD', label: 'Operational', sortOrder: 99 }),
    );
  });
});

describe('reading', () => {
  it('lists the vocabularies with their counts, and the terms in order (a User may)', async () => {
    const { service, member } = await setup();
    const all = await service.list(member);
    expect(all.map((v) => v.id)).toEqual(['fix.widgets.size', 'stage']);
    expect(all.find((v) => v.id === 'stage')).toMatchObject({ terms: 4, activeTerms: 4 });
    expect(keys(await service.listTerms(member, 'stage'))).toEqual(['DEV', 'DEMO', 'PROD', 'TERM']);
  });

  it('answers NotFound for a vocabulary nobody declares', async () => {
    const { service, member, settings } = await setup();
    await expect(service.listTerms(member, 'nope')).rejects.toBeInstanceOf(NotFound);
    await expect(settings.listTerms('nope')).rejects.toBeInstanceOf(NotFound);
  });

  it('denies a user without roles and an anonymous caller', async () => {
    const { service, nobody } = await setup();
    await expect(service.list(nobody)).rejects.toBeInstanceOf(Forbidden);
    await expect(service.listTerms(nobody, 'stage')).rejects.toBeInstanceOf(Forbidden);
    await expect(service.list(ANONYMOUS)).rejects.toBeInstanceOf(Unauthorized);
  });
});

describe('validateTerm', () => {
  it('accepts an active term, refuses an unknown one and one that is deactivated', async () => {
    const { settings, service, admin } = await setup();
    await expect(settings.validateTerm('stage', 'PROD')).resolves.toBeUndefined();
    await expect(settings.validateTerm('stage', 'LIVE', { path: 'stage' })).rejects.toMatchObject({
      status: 422,
      errors: [{ path: 'stage', message: expect.stringContaining('not a term') as unknown }],
    });
    await service.updateTerm(admin, 'stage', 'PROD', { active: false });
    await expect(settings.validateTerm('stage', 'PROD')).rejects.toBeInstanceOf(Invalid);
    await expect(
      settings.validateTerm('stage', 'PROD', { allowInactive: true }),
    ).resolves.toBeUndefined();
  });
});

describe('creating a term', () => {
  it('adds it after the last one, active, not seeded, and says so in an event without labels', async () => {
    const { service, admin, kernel } = await setup();
    const term = await service.createTerm(admin, 'stage', {
      key: 'BETA',
      labels: { en: 'Beta', de: 'Beta-Phase' },
    });
    expect(term).toMatchObject({ key: 'BETA', sortOrder: 50, active: true, seeded: false });
    expect(keys(await service.listTerms(admin, 'stage'))).toEqual([
      'DEV',
      'DEMO',
      'PROD',
      'TERM',
      'BETA',
    ]);
    const [event] = await changes(kernel.pool);
    expect(event).toEqual({
      vocabulary: 'stage',
      key: 'BETA',
      change: 'created',
      actorId: admin.kind === 'user' ? admin.userId : null,
    });
    expect(JSON.stringify(event)).not.toContain('Beta-Phase');
  });

  it('is denied to a User, a user without roles and an anonymous caller, and writes nothing', async () => {
    const { service, member, nobody, kernel } = await setup();
    const input = { key: 'EVIL', labels: { en: 'x' } };
    await expect(service.createTerm(member, 'stage', input)).rejects.toBeInstanceOf(Forbidden);
    await expect(service.createTerm(nobody, 'stage', input)).rejects.toBeInstanceOf(Forbidden);
    await expect(service.createTerm(ANONYMOUS, 'stage', input)).rejects.toBeInstanceOf(
      Unauthorized,
    );
    expect(
      (await kernel.pool.query("select 1 from settings_vocabulary_term where key = 'EVIL'")).rows,
    ).toEqual([]);
    expect(await changes(kernel.pool)).toEqual([]);
  });

  it('rolls the term back when its event cannot be written', async () => {
    const { service, admin, kernel } = await setup();
    const restore = await breakOutbox(kernel.pool);
    await expect(
      service.createTerm(admin, 'stage', { key: 'X', labels: { en: 'x' } }),
    ).rejects.toThrow();
    await restore();
    expect((await service.listTerms(admin, 'stage')).length).toBe(4);
  });
});

describe('updating a term', () => {
  it('changes labels and order, not the key, and reports what happened', async () => {
    const { service, admin, kernel } = await setup();
    await service.updateTerm(admin, 'stage', 'DEV', { labels: { en: 'Dev', de: 'Entwicklung' } });
    await service.updateTerm(admin, 'stage', 'TERM', { sortOrder: 1 });
    await service.updateTerm(admin, 'stage', 'DEMO', { active: false });
    await service.updateTerm(admin, 'stage', 'DEMO', { active: true });
    expect(keys(await service.listTerms(admin, 'stage'))).toEqual(['TERM', 'DEV', 'DEMO', 'PROD']);
    expect((await changes(kernel.pool)).map((c) => c.change)).toEqual([
      'updated',
      'updated',
      'deactivated',
      'activated',
    ]);
  });

  it('is denied without the write permission', async () => {
    const { service, member, nobody, kernel } = await setup();
    await expect(
      service.updateTerm(member, 'stage', 'DEV', { active: false }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      service.updateTerm(nobody, 'stage', 'DEV', { active: false }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      service.updateTerm(ANONYMOUS, 'stage', 'DEV', { active: false }),
    ).rejects.toBeInstanceOf(Unauthorized);
    expect(
      (await kernel.pool.query("select active from settings_vocabulary_term where key = 'DEV'"))
        .rows,
    ).toEqual([{ active: true }]);
  });
});

describe('removing a term', () => {
  it("deletes a term of the administrator's own that nothing uses", async () => {
    const { service, admin, kernel } = await setup();
    await service.createTerm(admin, 'stage', { key: 'BETA', labels: { en: 'Beta' } });
    const result = await service.removeTerm(admin, 'stage', 'BETA');
    expect(result).toEqual({ outcome: 'deleted', term: null });
    expect(keys(await service.listTerms(admin, 'stage', { includeInactive: true }))).not.toContain(
      'BETA',
    );
    expect((await changes(kernel.pool)).map((c) => c.change)).toEqual(['created', 'deleted']);
  });

  it('deactivates instead when a module says the term is in use', async () => {
    const { service, admin, member } = await setup();
    await service.createTerm(admin, 'stage', { key: 'BETA', labels: { en: 'Beta' } });
    termsInUse.add('stage:BETA');
    const result = await service.removeTerm(admin, 'stage', 'BETA');
    expect(result).toMatchObject({ outcome: 'deactivated', term: { key: 'BETA', active: false } });
    expect(keys(await service.listTerms(member, 'stage'))).not.toContain('BETA');
    expect(keys(await service.listTerms(admin, 'stage', { includeInactive: true }))).toContain(
      'BETA',
    );
    // Asking again is the same answer, and writes no second event.
    expect((await service.removeTerm(admin, 'stage', 'BETA')).outcome).toBe('deactivated');
  });

  it('answers NotFound, and is denied without the write permission', async () => {
    const { service, admin, member, nobody, kernel } = await setup();
    await expect(service.removeTerm(admin, 'stage', 'NOPE')).rejects.toBeInstanceOf(NotFound);
    await expect(service.removeTerm(member, 'stage', 'DEV')).rejects.toBeInstanceOf(Forbidden);
    await expect(service.removeTerm(nobody, 'stage', 'DEV')).rejects.toBeInstanceOf(Forbidden);
    await expect(service.removeTerm(ANONYMOUS, 'stage', 'DEV')).rejects.toBeInstanceOf(
      Unauthorized,
    );
    expect(
      (await kernel.pool.query("select active from settings_vocabulary_term where key = 'DEV'"))
        .rows,
    ).toEqual([{ active: true }]);
  });
});
