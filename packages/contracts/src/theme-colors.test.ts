import { describe, expect, it } from 'vitest';
import {
  THEME_MODES,
  cleanThemeColors,
  contrastFailures,
  contrastRatio,
  isHexColor,
  themeStylesheet,
} from './theme-colors.ts';

/** What an attacker or a mistake could put where a colour belongs. None may reach the stylesheet. */
const HOSTILE = [
  'red;}body{display:none',
  '</style><script>alert(1)</script>',
  'url(https://evil.example/x.png)',
  '#fff',
  '#ffffff;',
  'rgb(0,0,0)',
  'expression(alert(1))',
  '',
  null,
  ['#ffffff'],
  { toString: () => '#ffffff' },
];

describe('isHexColor', () => {
  it.each(['#000000', '#ffffff', '#FFFFFF', '#00e5Ff'])('accepts %s', (value) => {
    expect(isHexColor(value)).toBe(true);
  });
  it.each(HOSTILE)('refuses %j', (value) => {
    expect(isHexColor(value)).toBe(false);
  });
});

describe('contrastRatio', () => {
  it.each([
    ['#000000', '#ffffff', 21],
    // The classic AA boundary on white: #767676 passes 4.5, #777777 does not.
    ['#767676', '#ffffff', 4.54],
    ['#777777', '#ffffff', 4.48],
  ])('%s on %s is %f:1', (a, b, expected) => {
    expect(contrastRatio(a, b)).toBeCloseTo(expected, 2);
  });
});

describe('cleanThemeColors', () => {
  it('keeps known tokens with valid values, lower-cased', () => {
    expect(cleanThemeColors({ primary: '#AABBCC', 'base-100': '#ffffff' })).toEqual({
      primary: '#aabbcc',
      'base-100': '#ffffff',
    });
  });
  it.each(HOSTILE)('drops the value %j', (value) => {
    expect(cleanThemeColors({ primary: value })).toEqual({});
  });
  it.each(['color-primary', 'primary;}body{', '__proto__', 'constructor', 'radius-box', 'muted'])(
    'drops the unknown name %j',
    (name) => {
      expect(cleanThemeColors({ [name]: '#ffffff' })).toEqual({});
    },
  );
});

describe('the pairs', () => {
  it.each(THEME_MODES)('all pass in the built-in %s theme', (mode) => {
    expect(contrastFailures(mode, {})).toEqual([]);
  });
});

describe('themeStylesheet', () => {
  const declarations = (css: string) =>
    [...css.matchAll(/--color-([a-z0-9-]+): ([^;]*);/g)].map((m) => [m[1], m[2]]);

  it('with nothing set is a comment and no rule', () => {
    for (const input of [undefined, null, {}, { light: {}, dark: {} }, 'x']) {
      const css = themeStylesheet(input);
      expect(css).toMatch(/^\/\*[^*]*\*\/\n$/);
      expect(css).not.toContain('{');
    }
  });

  it.each(HOSTILE)('never writes the value %j (dropped, not escaped)', (value) => {
    const css = themeStylesheet({
      light: { primary: value, accent: '#00ff00' },
      dark: { primary: value },
    });
    expect(declarations(css).map(([name]) => name)).toEqual([
      'accent',
      'accent-content',
      'accent',
      'accent-content',
    ]);
    if (typeof value === 'string' && value !== '') expect(css).not.toContain(value);
    expect(css).not.toMatch(/url\(|<\/?style|<script|display:\s*none|expression/i);
  });

  it.each(['primary;}body{display:none', 'radius-box', '__proto__', 'x: red; --color-primary'])(
    'never writes the unknown name %j',
    (name) => {
      const css = themeStylesheet({ light: { [name]: '#ffffff' } });
      expect(css).not.toContain('{ --');
      expect(css).not.toContain(name);
    },
  );
});
