import { describe, expect, it } from 'vitest';
import { escapeHtml, oneLine, safeUrl } from './text.ts';

describe('oneLine', () => {
  it.each([
    ['plain text', 'Reset your password', 'Reset your password'],
    ['CR LF (header injection)', 'Hello\r\nBcc: x@example.org', 'Hello Bcc: x@example.org'],
    ['a NUL and other controls', 'a\u0000b\u001Fc\u007Fd', 'a b c d'],
    ['a right-to-left override', 'evil\u202Egnp.exe', 'evilgnp.exe'],
  ])('%s', (_name, input, expected) => {
    expect(oneLine(input)).toBe(expected);
  });
});

describe('escapeHtml', () => {
  it.each([
    ['<script>alert(1)</script>', '&lt;script&gt;alert(1)&lt;/script&gt;'],
    ['"quoted" & \'single\'', '&quot;quoted&quot; &amp; &#39;single&#39;'],
  ])('%s', (input, expected) => {
    expect(escapeHtml(input)).toBe(expected);
  });
});

describe('safeUrl', () => {
  it.each([
    ['https://example.org/a?b=1#c', 'https://example.org/a?b=1#c'],
    ['mailto:help@example.org', 'mailto:help@example.org'],
    ['javascript:alert(1)', undefined],
    ['data:text/html,<script>', undefined],
    ['https://example.org/' + 'a'.repeat(3000), undefined],
  ])('%s', (input, expected) => {
    expect(safeUrl(input)).toBe(expected);
  });
});
