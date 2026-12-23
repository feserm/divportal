// Which values from the BrAPI server become links: only `http(s)` and DOIs in a known form.
import { describe, expect, it } from 'vitest';
import { linkOf } from './links.ts';

describe('linkOf', () => {
  it.each([
    ['https://doi.org/10.25642/IPK/GBIS/33799', 'https://doi.org/10.25642/IPK/GBIS/33799'],
    ['http://example.org/germplasm/1', 'http://example.org/germplasm/1'],
    ['doi:10.12345/A0000001', 'https://doi.org/10.12345/A0000001'],
    ['10.25642/IPK/GBIS/1', 'https://doi.org/10.25642/IPK/GBIS/1'],
    ['javascript:alert(1)', null],
    ['data:text/html,<b>x</b>', null],
    ['urn:example:HOR 1026/ä?x#1', null],
    ['doi:2', null],
    ['0000000001', null],
    ['TO:0000207', null],
    ['https://bioregistry.io/TO:0000207', 'https://bioregistry.io/TO:0000207'],
    [null, null],
  ])('%s → %s', (value, link) => {
    expect(linkOf(value)).toBe(link);
  });
});
