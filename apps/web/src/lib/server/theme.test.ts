import { describe, expect, it } from 'vitest';
import { themeSheet } from './theme.ts';

// `GET /theme.css` (ADR-0051): the stylesheet of the theme colours writes only validated values.
describe('themeSheet', () => {
  it('writes only what passed validation, whatever the branding read carries', () => {
    const hostile = {
      colors: { light: { primary: 'red;}body{display:none', 'x;}a{': '#ffffff' }, dark: {} },
      themeVersion: 'v',
    };
    const text = themeSheet(hostile, 'v').css;
    expect(text).not.toContain('display');
    expect(text).not.toContain('{ --');
  });
});
