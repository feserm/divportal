import { describe, expect, it } from 'vitest';
import { contextTerms, findContextWord, PROJECT_WORDS, wordsOf } from './password-words.ts';

describe('wordsOf', () => {
  it.each([
    ['DivPortal', ['divportal']],
    ['DivPortal2024!', ['divportal', '2024']],
    ['Div.Portal', ['div', 'portal']],
    ['my-IPK_password', ['my', 'ipk', 'password']],
    ['  spaced   out  ', ['spaced', 'out']],
    ['ÄÖÜ-straße', ['äöü', 'straße']],
    ['', []],
    ['!!!', []],
  ])('splits %j into %j', (text, expected) => {
    expect(wordsOf(text)).toEqual(expected);
  });
});

const sources = {
  instanceName: 'Plant Explorer',
  productName: 'DivPortal',
  host: 'explorer.example.org',
  username: 'hopper_g',
  email: 'grace.hopper@example.org',
};
const terms = contextTerms(sources);

describe('findContextWord', () => {
  it.each([
    // the whole password
    ['divportal', true],
    ['DIVPORTAL', true],
    ['BrAPI', true],
    ['brapi', true],
    ['IPK', true],
    // as a whole word inside it
    ['my divportal password', true],
    ['DivPortal-2024-xyz', true],
    ['divportal2024', true],
    ['correct-horse-brapi-battery', true],
    // the instance and its parts, written apart or together, the host, the username and the local part
    ['plant explorer', true],
    ['x.Plant.Explorer.y', true],
    ['plantexplorer-2024', true],
    ['explorer-horse', true],
    ['horse-plant-battery', true],
    ['explorer.example.org', true],
    ['example horse', true], // a label of the host
    ['hopper_g', true],
    ['hopper-is-here', true],
    ['grace.hopper', true],
    ['grace is great', true],
    // not whole words
    ['divportals', false],
    ['undivportaled', false],
    ['ipkx', false],
    ['brapiplus', false],
    ['correct horse battery staple', false],
    // a part shorter than 4 characters of a longer term is not a term of its own
    ['org', false],
    ['org-horse-battery', false],
    ['div', false],
    ['', false],
  ])('%j → refused: %s', (password, refused) => {
    expect(findContextWord(password, terms) !== undefined).toBe(refused);
  });

  it('refuses nothing for a name that is too short to be a term', () => {
    expect(findContextWord('ab', contextTerms({ username: 'ab' }))).toBeUndefined();
  });
});

describe('contextTerms', () => {
  it('always holds the documented project words', () => {
    const own = contextTerms({});
    for (const word of PROJECT_WORDS) {
      expect(own).toContainEqual(wordsOf(word));
    }
  });

  it('skips missing sources and does not repeat a term', () => {
    const list = contextTerms({ instanceName: 'DivPortal', productName: 'divportal', email: null });
    expect(list.filter((term) => term.join(' ') === 'divportal')).toHaveLength(1);
  });

  it('uses the part of the address before the @ only', () => {
    expect(
      findContextWord('example', contextTerms({ email: 'jo.doe@example.org' })),
    ).toBeUndefined();
    expect(findContextWord('jo.doe', contextTerms({ email: 'jo.doe@example.org' }))).toBeDefined();
  });
});
