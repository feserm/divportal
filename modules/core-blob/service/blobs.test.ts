// References and cleanup (ADR-0018): a stored file lives as long as something refers to it, plus a
// grace period, and the logos of the branding settings are kept in step through an event.
import { randomUUID } from 'node:crypto';
import { Invalid } from '@divportal/contracts';
import { describe, expect, it } from 'vitest';
import { image, useBlob } from '../test/harness.ts';

const harness = useBlob();

async function setup() {
  const started = await harness.start();
  const member = await started.actorOf('user');
  let n = 20;
  const upload = async () => started.blob.put(member, await image('png', n++, 20));
  const row = async (id: string) =>
    (
      await started.kernel.pool.query<{ unreferenced_since: Date | null }>(
        'select unreferenced_since from blob_blob where id = $1',
        [id],
      )
    ).rows[0];
  const exists = async (id: string) => (await row(id)) !== undefined;
  const refs = async () =>
    (
      await started.kernel.pool.query<{ ref: string; blob_id: string }>(
        'select ref, blob_id from blob_reference order by ref',
      )
    ).rows;
  return { ...started, member, upload, row, exists, refs };
}

const AVATAR = (id: string = randomUUID()) => `core.identity:avatar:${id}`;

describe('uploads and references', () => {
  it('an upload is unreferenced until something refers to it', async () => {
    const { upload, row, blob } = await setup();
    const info = await upload();
    expect((await row(info.id))!.unreferenced_since).toBeInstanceOf(Date);
    await blob.setReference(AVATAR(), info.id);
    expect((await row(info.id))!.unreferenced_since).toBeNull();
  });

  it('replacing a reference releases the old file and keeps the new one', async () => {
    const { upload, row, blob, refs } = await setup();
    const [a, b] = [await upload(), await upload()];
    const ref = AVATAR();
    await blob.setReference(ref, a.id);
    await blob.setReference(ref, b.id);
    expect((await row(a.id))!.unreferenced_since).toBeInstanceOf(Date);
    expect((await row(b.id))!.unreferenced_since).toBeNull();
    expect(await refs()).toEqual([{ ref, blob_id: b.id }]);
  });

  it('a file two owners hold stays while one of them lets go', async () => {
    const { upload, row, blob } = await setup();
    const a = await upload();
    await blob.setReference(AVATAR('one'), a.id);
    await blob.setReference(AVATAR('two'), a.id);
    await blob.setReference(AVATAR('one'), null);
    expect((await row(a.id))!.unreferenced_since).toBeNull();
    await blob.setReference(AVATAR('two'), null);
    expect((await row(a.id))!.unreferenced_since).toBeInstanceOf(Date);
  });

  it('refuses a reference to a file that does not exist, and leaves the old one', async () => {
    const { upload, row, blob, refs } = await setup();
    const a = await upload();
    const ref = AVATAR();
    await blob.setReference(ref, a.id);
    await expect(blob.setReference(ref, randomUUID())).rejects.toBeInstanceOf(Invalid);
    expect(await refs()).toEqual([{ ref, blob_id: a.id }]);
    expect((await row(a.id))!.unreferenced_since).toBeNull();
  });

  it("rolls back with the caller's transaction: the reference and the release together", async () => {
    const { upload, row, blob, refs, kernel } = await setup();
    const [a, b] = [await upload(), await upload()];
    const ref = AVATAR();
    await blob.setReference(ref, a.id);
    await expect(
      kernel.db.tx(async () => {
        await blob.setReference(ref, b.id);
        throw new Error('the caller failed after storing the reference');
      }),
    ).rejects.toThrow('the caller failed');
    expect(await refs()).toEqual([{ ref, blob_id: a.id }]);
    expect((await row(a.id))!.unreferenced_since).toBeNull();
    expect((await row(b.id))!.unreferenced_since).toBeInstanceOf(Date);
  });
});

describe('cleanup', () => {
  const age = (
    pool: { query: (text: string, values: unknown[]) => Promise<unknown> },
    id: string,
    hours: number,
  ) =>
    pool.query(
      'update blob_blob set unreferenced_since = now() - make_interval(hours => $2) where id = $1',
      [id, hours],
    );

  it('removes a file nothing refers to once the grace period has passed, and only that', async () => {
    const { upload, exists, blob, kernel, refs } = await setup();
    const [held, young, old, orphan] = [
      await upload(),
      await upload(),
      await upload(),
      await upload(),
    ];
    await blob.setReference(AVATAR(), held.id);
    await age(kernel.pool, young.id, 23);
    await age(kernel.pool, old.id, 25);
    // `orphan` was uploaded and never referenced; it is as young as the upload
    expect(await blob.blobs.cleanup()).toEqual({ removed: 1 });
    expect(await exists(held.id)).toBe(true);
    expect(await exists(young.id)).toBe(true);
    expect(await exists(old.id)).toBe(false);
    expect(await exists(orphan.id)).toBe(true);
    expect(await refs()).toHaveLength(1);
  });

  it('never removes a file that is referenced, however old its mark says it is', async () => {
    const { upload, exists, blob, kernel } = await setup();
    const a = await upload();
    await blob.setReference(AVATAR(), a.id);
    await age(kernel.pool, a.id, 1000); // a stale mark must not matter: the reference does
    expect(await blob.blobs.cleanup()).toEqual({ removed: 0 });
    expect(await exists(a.id)).toBe(true);
  });

  it('skips a file another connection has locked (a reference being set), instead of waiting or removing it', async () => {
    const { upload, exists, blob, kernel } = await setup();
    const a = await upload();
    await age(kernel.pool, a.id, 48);
    const other = await kernel.pool.connect();
    try {
      await other.query('begin');
      await other.query('select 1 from blob_blob where id = $1 for update', [a.id]);
      expect(await blob.blobs.cleanup()).toEqual({ removed: 0 });
      await other.query('rollback');
    } finally {
      other.release();
    }
    expect(await exists(a.id)).toBe(true);
    expect(await blob.blobs.cleanup()).toEqual({ removed: 1 });
  });
});

describe('the logos of the branding settings', () => {
  const HASH_OF = async (started: Awaited<ReturnType<typeof setup>>, width: number) => {
    const info = await started.blob.put(started.member, await image('png', width, width));
    return info;
  };
  const save = async (
    started: Awaited<ReturnType<typeof setup>>,
    logos: Record<string, string>,
  ) => {
    const admin = await started.actorOf('admin');
    const current = await started.settings.settings.get(admin, 'core.settings');
    await started.settings.settings.update(admin, 'core.settings', {
      version: current.version,
      values: { ...(current.values as object), branding: { logos } },
    });
    await started.deliver();
  };

  it('keeps a logo that the settings name, and lets it go when they stop naming it', async () => {
    const started = await setup();
    const [light, dark] = [await HASH_OF(started, 31), await HASH_OF(started, 32)];
    await save(started, { light: light.hash, dark: dark.hash });
    expect(await started.refs()).toEqual([
      { ref: 'core.settings:branding:logo-dark', blob_id: dark.id },
      { ref: 'core.settings:branding:logo-light', blob_id: light.id },
    ]);
    expect((await started.row(light.id))!.unreferenced_since).toBeNull();
    await save(started, { light: dark.hash });
    expect(await started.refs()).toEqual([
      { ref: 'core.settings:branding:logo-light', blob_id: dark.id },
    ]);
    expect((await started.row(light.id))!.unreferenced_since).toBeInstanceOf(Date);
    await save(started, {});
    expect(await started.refs()).toEqual([]);
  });
});
