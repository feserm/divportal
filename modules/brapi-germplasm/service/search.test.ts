// The search form as BrAPI filters (DivPortal ADR-0006, section 2), the choice of `POST search/germplasm` or `GET`, and
// the scientific name from servers that write the species either way. Known answers, table-driven.
import { describe, expect, it } from 'vitest';
import { scientificName } from './rows.ts';
import { createSearchService, looksLikePui, needsSeveralValues, planSearch } from './search.ts';

describe('planSearch', () => {
  it.each([
    ['nothing: browse everything', {}, { mode: 'browse', filter: {} }],
    [
      'genus, species and crop: browse, narrowed',
      { genus: 'Zea', species: 'mays', crop: 'Maize' },
      {
        mode: 'browse',
        filter: { genus: ['Zea'], species: ['mays'], commonCropNames: ['Maize'] },
      },
    ],
    [
      'a name: by name and by accession number',
      { q: 'ZEA 324' },
      {
        mode: 'lookup',
        searches: [{ germplasmNames: ['ZEA 324'] }, { accessionNumbers: ['ZEA 324'] }],
      },
    ],
    [
      'a PUI: by PUI only, narrowed by the genus',
      { q: 'https://doi.org/10.25642/IPK/GBIS/33799', genus: 'Zea' },
      {
        mode: 'lookup',
        searches: [{ germplasmPUIs: ['https://doi.org/10.25642/IPK/GBIS/33799'], genus: ['Zea'] }],
      },
    ],
    [
      'a list: PUIs apart, names deduplicated',
      { list: ['B73', 'doi:10.1/x', 'B73', 'N22'] },
      {
        mode: 'lookup',
        searches: [
          { germplasmPUIs: ['doi:10.1/x'] },
          { germplasmNames: ['B73', 'N22'] },
          { accessionNumbers: ['B73', 'N22'] },
        ],
      },
    ],
  ])('%s', (_name, form, plan) => {
    expect(planSearch(form)).toEqual(plan);
  });

  it.each([
    ['https://doi.org/10.25642/IPK/GBIS/1', true],
    ['http://example.org/g/1', true],
    ['doi:10.12345/x', true],
    ['urn:example:HOR 1030', true],
    ['10.25642/IPK/GBIS/1', true],
    ['HOR 1000', false],
    ['IPK:HOR 1000', false],
    ['0000000001', false],
  ])('looksLikePui(%s) is %s', (value, pui) => {
    expect(looksLikePui(value)).toBe(pui);
  });

  it('needs several values in one field only for a list of more than one', () => {
    expect(needsSeveralValues(planSearch({ q: 'B73', genus: 'Zea' }))).toBe(false);
    expect(needsSeveralValues(planSearch({ list: ['B73'] }))).toBe(false);
    expect(needsSeveralValues(planSearch({ list: ['B73', 'N22'] }))).toBe(true);
  });
});

describe('the search, without POST search/germplasm', () => {
  const service = (multiValue: boolean, asked: unknown[] = []) =>
    createSearchService({
      authz: { require: () => Promise.resolve() } as never,
      client: () =>
        ({
          may: () => Promise.resolve(multiValue),
          searchPage: (_entity: string, filter: unknown) => {
            asked.push(filter);
            return Promise.resolve({ data: [], pagination: { totalCount: 0 }, cached: false });
          },
        }) as never,
    });
  const actor = { kind: 'user' } as never;

  it('refuses a list of several values before asking the server', async () => {
    const asked: unknown[] = [];
    await expect(
      service(false, asked).search(actor, { list: ['B73', 'N22'], page: 0, pageSize: 25 }),
    ).rejects.toMatchObject({ status: 422, type: 'search-not-supported' });
    expect(asked).toEqual([]);
  });

  it('still searches one value, and says lists are not possible', async () => {
    const answer = await service(false).search(actor, { q: 'B73', page: 0, pageSize: 25 });
    expect(answer.multiValue).toBe(false);
    expect(answer.total).toBe(0);
  });
});

describe('scientificName', () => {
  it.each([
    // BrAPI 2.1: the epithet in `species`.
    ['Hordeum', 'vulgare', null, 'Hordeum vulgare'],
    ['Hordeum', 'vulgare', 'subsp. spontaneum', 'Hordeum vulgare subsp. spontaneum'],
    // MIRA 0.6.0: the binomial in `species`, the whole name in `subtaxa`.
    ['Zea', 'Zea mays', 'Zea mays subsp. mays', 'Zea mays subsp. mays'],
    ['Zea', 'Zea mays', null, 'Zea mays'],
    [null, 'mays', null, 'mays'],
    ['Zea', null, null, 'Zea'],
    [null, null, null, null],
    // Only a whole word counts: "Zeamays" is not "Zea" + something.
    ['Zea', 'Zeamays', null, 'Zea Zeamays'],
  ])('%s + %s + %s is %s', (genus, species, subtaxa, name) => {
    expect(scientificName(genus, species, subtaxa)).toBe(name);
  });
});
