// When a call counts as offered (DivPortal ADR-0003, section 2), and how the registry behaves before and
// after a source has answered.
import { describe, expect, it } from 'vitest';
import {
  createCapabilityRegistry,
  createStaticCapabilitySource,
  offeredCalls,
  snapshotOffers,
  type ServerCall,
} from './capabilities.ts';
import { createLogger } from './logger.ts';

const log = createLogger({ level: 'silent' });
const offers = (server: ServerCall[], service: string, method = 'GET') =>
  snapshotOffers({ offered: offeredCalls(server) }, { service, method } as never);

describe('offeredCalls', () => {
  it.each<[string, ServerCall, string, string, boolean]>([
    ['the same spelling', { service: 'studies', methods: ['get'] }, 'studies', 'GET', true],
    [
      'slashes and a version prefix',
      { service: '/brapi/v2/studies/', methods: ['GET'] },
      'studies',
      'GET',
      true,
    ],
    ['another path', { service: 'search/studies', methods: ['POST'] }, 'studies', 'POST', false],
    [
      'a parameter of another name',
      { service: 'studies/{id}', methods: ['GET'] },
      'studies/{studyDbId}',
      'GET',
      true,
    ],
    [
      'a 1.3-only call',
      { service: 'studies', methods: ['GET'], versions: ['1.3'] },
      'studies',
      'GET',
      false,
    ],
  ])('%s', (_name, server, service, method, expected) => {
    expect(offers([server], service, method)).toBe(expected);
  });

  it('merges entries of the same service', () => {
    const server = [
      { service: 'studies', methods: ['GET'], versions: ['2.0'] },
      { service: 'studies', methods: ['POST'], versions: ['2.1'] },
    ];
    expect(offers(server, 'studies', 'GET') && offers(server, 'studies', 'POST')).toBe(true);
  });
});

describe('createCapabilityRegistry', () => {
  const studies = { service: 'studies', method: 'GET' } as const;

  it('offers nothing without a source, or before the source has answered (fail closed)', async () => {
    expect(await createCapabilityRegistry({ source: () => undefined, log }).offers(studies)).toBe(
      false,
    );
    const source = createStaticCapabilitySource();
    const registry = createCapabilityRegistry({ source: () => source, log });
    expect(await registry.snapshot()).toBeUndefined();
    source.set([studies]);
    registry.refresh();
    expect(await registry.offers(studies)).toBe(true);
  });

  it('keeps the last answer while the source fails', async () => {
    let fail = false;
    const source = createStaticCapabilitySource([studies]);
    const registry = createCapabilityRegistry({
      source: () => ({ read: () => (fail ? Promise.reject(new Error('down')) : source.read()) }),
      log,
    });
    expect(await registry.offers(studies)).toBe(true);
    fail = true;
    registry.refresh();
    expect(await registry.offers(studies)).toBe(true);
    // An answer of `undefined` (the source knows nothing now) fails closed again.
    fail = false;
    source.set(undefined);
    registry.refresh();
    expect(await registry.snapshot()).toBeUndefined();
  });
});
