import { describe, expect, it } from 'vitest';
import { pathData } from './icons-generate.ts';

// `pnpm generated:check` compares the generated table with the script's output; this only covers the parser.
describe('pathData', () => {
  const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
  const BOX = '<path stroke="none" d="M0 0h24v24H0z" fill="none" />';

  it('joins the paths and leaves the box out', () => {
    expect(pathData(svg(`${BOX}<path d="M1 1" /><path fill="none" d="M2 2"/>`), 'x')).toBe(
      'M1 1 M2 2',
    );
  });

  it('refuses an icon with a shape that is not a path, so nothing is dropped silently', () => {
    expect(() => pathData(svg('<circle cx="1" cy="1" r="1" />'), 'round')).toThrow(/circle/);
  });
});
