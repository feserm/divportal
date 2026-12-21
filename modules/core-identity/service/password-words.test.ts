import { describe, expect, it } from 'vitest';
import { contextTerms, findContextWord } from './password-words.ts';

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
    // a project word, whole or as a word inside the password
    ['DIVPORTAL', true],
    ['correct-horse-brapi-battery', true],
    // the instance written together, the username and the local part of the address
    ['plantexplorer-2024', true],
    ['hopper-is-here', true],
    ['grace.hopper', true],
    // not whole words, and parts shorter than 4 characters
    ['divportals', false],
    ['correct horse battery staple', false],
    ['org-horse-battery', false],
  ])('%j → refused: %s', (password, refused) => {
    expect(findContextWord(password, terms) !== undefined).toBe(refused);
  });
});
